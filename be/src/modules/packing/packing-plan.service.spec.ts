import { PackagingStockAlertService } from '../packaging-materials/packaging-stock-alert.service';
import { Types } from 'mongoose';
import { UserRole } from '../../common/enums/user-role.enum';
import { GroupFulfillmentStatus } from '../order-groups/enums/group-fulfillment-status.enum';
import { item, jean, sampleBoxes, shoebox, tee } from '../packaging/engine/scenarios/order-scenarios';
import type { PackableItem } from '../../common/interfaces/packaging.interface';
import { PackingPlanService, type CpSatTask } from './packing-plan.service';
import { PackingJobService } from './packing-job.service';
import { PackingSessionService } from './packing-session.service';
import { DEFAULT_PACKING_SETTINGS, type ActivePackingSettings } from './packing-settings.service';
import { sunglasses } from '../packaging/engine/scenarios/order-scenarios';
import { PACKING_ERROR_CODES } from './packing.errors';
import { firstOrderViolation } from './utils/placement-order.util';
import type { PackingPlanDocument } from './schemas/packing-plan.schema';
import { toPlanResponse } from './packing-plan.controller';
import { isFillNote, solveOrder } from './solver';
import { prefixUnits } from './utils/shared-parcel.util';
import { expandToUnits } from '../packaging/engine/units';

jest.setTimeout(60_000);

// Bộ giải vẫn là bản THẬT, nhưng gần như test nào cũng giải lại cùng một đơn (~0,4 s/lần). Bộ giải tất
// định theo đầu vào → nhớ kết quả theo đầu vào, trả bản sao để test này sửa không lọt sang test khác.
jest.mock('./solver', () => {
  const { serialize, deserialize } = jest.requireActual<typeof import('node:v8')>('node:v8');
  const actual = jest.requireActual<typeof import('./solver')>('./solver');
  const remember = <A extends unknown[], R>(solve: (...args: A) => R): ((...args: A) => R) => {
    const results = new Map<string, Buffer>();
    return (...args) => {
      const key = serialize(args).toString('latin1');
      const known = results.get(key) ?? serialize(solve(...args));
      results.set(key, known);
      return deserialize(known) as R;
    };
  };
  return {
    ...actual,
    solveOrder: remember(actual.solveOrder),
    solveWithMailers: remember(actual.solveWithMailers),
    compareBoxes: remember(actual.compareBoxes),
  };
});

/**
 * ===================================================================
 * PackingPlanService — kế hoạch 1/nhóm (04/10/2026, đợt 3)
 * ===================================================================
 * Dùng BỘ GIẢI THẬT (BRKGA + validator) và kho dữ liệu giả trong bộ nhớ,
 * để kiểm luồng nghiệp vụ: tính → duyệt/chỉnh/từ chối → đóng gói, khóa
 * lạc quan theo `version`, và chuyển trạng thái nhóm trong transaction.
 * ===================================================================
 */

type Doc = Record<string, unknown> & { _id: Types.ObjectId };

/** Model giả tối giản: lưu 1 tập document, hỗ trợ đúng các truy vấn service dùng. */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- kiểu suy ra từ object literal là đủ cho test
function fakePlanModel() {
  const docs: Doc[] = [];
  const matches = (d: Doc, f: Record<string, unknown>): boolean =>
    Object.entries(f).every(([k, v]) => {
      const actual = d[k];
      if (k === '_id') return String(actual) === String(v);
      if (v && typeof v === 'object' && '$in' in v) return (v.$in as unknown[]).map(String).includes(String(actual));
      if (v && typeof v === 'object' && '$ne' in v) return actual !== v.$ne;
      if (actual instanceof Types.ObjectId) return String(actual) === String(v);
      return actual === v;
    });
  const copyParcel = (p: Doc): Doc => ({
    ...p,
    scans: [...((p.scans as unknown[] | undefined) ?? [])],
    weighings: [...((p.weighings as unknown[] | undefined) ?? [])],
    reviews: [...((p.reviews as unknown[] | undefined) ?? [])],
  });
  const hydrate = (d: Doc): Doc => {
    const plain = (): Doc => ({
      ...d,
      orders: (d.orders as Doc[] | undefined)?.map((o) => ({ ...o })) ?? [],
      parcels: (d.parcels as Doc[] | undefined)?.map(copyParcel) ?? [],
      issues: [...((d.issues as unknown[] | undefined) ?? [])],
      activity: [...((d.activity as unknown[] | undefined) ?? [])],
    });
    return Object.assign(plain(), { toObject: plain });
  };
  const applyUpdate = (d: Doc, update: Record<string, unknown>): void => {
    const set = (update.$set ?? (update.$inc || update.$push ? {} : update)) as Record<string, unknown>;
    for (const [k, v] of Object.entries(set)) {
      if (k.includes('.')) {
        // Đường dẫn bất kỳ: `parcels.0.guide`, `parcels.0.guide.rating`, `solver.inputs`.
        const path = k.split('.');
        const last = path[path.length - 1] ?? k;
        let target: Record<string, unknown> | undefined = d;
        for (const key of path.slice(0, -1)) target = target?.[key] as Record<string, unknown> | undefined;
        if (target) target[last] = v;
      } else d[k] = v;
    }
    for (const [k, v] of Object.entries((update.$inc ?? {}) as Record<string, number>))
      d[k] = (d[k] as number) + v;
    for (const [k, v] of Object.entries((update.$push ?? {}) as Record<string, unknown>))
      d[k] = [...((d[k] as unknown[] | undefined) ?? []), v];
  };
  const createOne = (data: Record<string, unknown>): Promise<Doc> => {
    if (data.is_active && docs.some((d) => d.is_active && String(d.order_group_id) === String(data.order_group_id)))
      return Promise.reject(Object.assign(new Error('dup'), { code: 11000 }));
    const doc = {
      _id: new Types.ObjectId(),
      orders: [],
      parcels: [],
      adjustments: [],
      issues: [],
      activity: [],
      assigned_packer_id: null,
      ...data,
    } as Doc;
    docs.push(doc);
    return Promise.resolve(hydrate(doc));
  };
  const model = {
    docs,
    distinct: jest.fn((field: string, f: Record<string, unknown>) =>
      Promise.resolve([...new Map(docs.filter((d) => matches(d, f)).map((d) => [String(d[field]), d[field]])).values()]),
    ),
    create: jest.fn((input: Record<string, unknown> | Record<string, unknown>[]) =>
      Array.isArray(input) ? Promise.all(input.map(createOne)) : createOne(input),
    ),
    findOne: jest.fn((f: Record<string, unknown>) => {
      const found = docs.filter((d) => matches(d, f)).sort((a, b) => (b.revision as number) - (a.revision as number))[0];
      const result = found ? hydrate(found) : null;
      const chain = {
        sort: () => chain,
        select: () => chain,
        lean: () => Promise.resolve(result),
        session: jest.fn(() => Promise.resolve(result)),
        then: (r: (v: unknown) => unknown, e?: (x: unknown) => unknown) => Promise.resolve(result).then(r, e),
      };
      return chain;
    }),
    findOneAndUpdate: jest.fn((f: Record<string, unknown>, update: Record<string, unknown>) => {
      const found = docs.find((d) => matches(d, f));
      if (!found) return Promise.resolve(null);
      applyUpdate(found, update);
      return Promise.resolve(hydrate(found));
    }),
    updateOne: jest.fn((f: Record<string, unknown>, update: Record<string, unknown>) => {
      const found = docs.find((d) => matches(d, f));
      if (found) applyUpdate(found, update);
      return Promise.resolve({ matchedCount: found ? 1 : 0 });
    }),
    find: jest.fn((f: Record<string, unknown>) => {
      const ids = ((f.order_group_id as { $in?: unknown[] } | undefined)?.$in ?? []).map(String);
      const res = docs.filter((d) => d.is_active === f.is_active && ids.includes(String(d.order_group_id)));
      return { select: () => ({ lean: () => Promise.resolve(res) }) };
    }),
  };
  return model;
}

describe('PackingPlanService', () => {
  const userId = new Types.ObjectId().toString();
  let groupId: string;
  let group: { _id: Types.ObjectId; fulfillment_status: GroupFulfillmentStatus; __v: number };
  let allocations: {
    order_id: string;
    platform_order_id: string;
    recipient_name?: string | null;
    recipient_phone?: string | null;
    consolidation_key?: string | null;
    items: PackableItem[];
  }[];
  let planModel: ReturnType<typeof fakePlanModel>;
  let orderGroupsService: {
    findOrderGroupById: jest.Mock;
    allocatePickedItemsToOrders: jest.Mock;
    getGroupCodes: jest.Mock;
    assertHasActiveOrders: jest.Mock;
    transitionFulfillmentStatus: jest.Mock;
    adjustPickedUnits: jest.Mock;
    takeReplacementUnit: jest.Mock;
    reconcileReservation: jest.Mock;
    clearPackingBlocked: jest.Mock;
  };
  let boxService: {
    listActiveSpecs: jest.Mock;
    listActiveMailerSpecs: jest.Mock;
    findActiveSpecByCode: jest.Mock;
    listAvailability: jest.Mock;
    consumeForPack: jest.Mock;
    recordWaste: jest.Mock;
  };
  let materialService: { planningData: jest.Mock; consumeForPack: jest.Mock; getActiveRules: jest.Mock };
  let notificationsService: {
    notify: jest.Mock;
    buildPendingPackagingPlanMessage: jest.Mock;
    buildPackagingRejectedMessage: jest.Mock;
    buildAbnormalPackageMessage: jest.Mock;
  };
  let guideAi: { writeGuide: jest.Mock };
  let guideMemory: {
    recordLog: jest.Mock;
    latestLog: jest.Mock;
    pickExamples: jest.Mock;
    saveExample: jest.Mock;
    removeExample: jest.Mock;
    boxPreferenceFor: jest.Mock;
    pickGuideNotes: jest.Mock;
    addFeedback: jest.Mock;
    orderRuleFor: jest.Mock;
    addStepProposal: jest.Mock;
    similarFeedback: jest.Mock;
  };
  let learning: { record: jest.Mock; boxRuleFor: jest.Mock; orderRuleFor: jest.Mock };
  let service: PackingPlanService;
  let session: PackingSessionService;
  let settings: ActivePackingSettings;
  let materialsService: { recoverFromUnpack: jest.Mock; listForGroup: jest.Mock };
  let bagService: { consumeForParcels: jest.Mock };
  let stock: Map<string, number>;
  let transactionSession: { withTransaction: jest.Mock; endSession: jest.Mock };
  /** AOFP-474 — test viết trước bước in phiếu: true = coi như đã in phiếu mọi kiện ngay trước khi niêm phong. */
  let autoSlip: boolean;

  beforeEach(() => {
    group = { _id: new Types.ObjectId(), fulfillment_status: GroupFulfillmentStatus.PICKED, __v: 3 };
    groupId = group._id.toString();
    allocations = [
      { order_id: new Types.ObjectId().toString(), platform_order_id: 'DEMO-1', items: [tee(2), jean(1)] },
      { order_id: new Types.ObjectId().toString(), platform_order_id: 'DEMO-2', items: [shoebox(2)] },
    ];
    stock = new Map([
      ['BOX-S', 50],
      ['BOX-M', 50],
      ['BOX-L', 50],
    ]);
    planModel = fakePlanModel();
    orderGroupsService = {
      findOrderGroupById: jest.fn(() => Promise.resolve({ ...group })),
      allocatePickedItemsToOrders: jest.fn(() => Promise.resolve(allocations)),
      getGroupCodes: jest.fn(() => Promise.resolve(new Map<string, string>())),
      assertHasActiveOrders: jest.fn(() => Promise.resolve()),
      transitionFulfillmentStatus: jest.fn((_id: string, target: GroupFulfillmentStatus, expected: number) => {
        if (expected !== group.__v) return Promise.reject(new Error('conflict'));
        group = { ...group, fulfillment_status: target, __v: group.__v + 1 };
        return Promise.resolve(group);
      }),
      adjustPickedUnits: jest.fn(() => Promise.resolve({ restocked: 1, withoutLocation: 0 })),
      takeReplacementUnit: jest.fn(() => Promise.resolve({ binLocationId: 'b', remainingStock: 4 })),
      reconcileReservation: jest.fn(() => Promise.resolve()),
      clearPackingBlocked: jest.fn(() => Promise.resolve()),
    };
    settings = { ...DEFAULT_PACKING_SETTINGS };
    bagService = { consumeForParcels: jest.fn(() => Promise.resolve({ consumed: [], shortfalls: [], costs: [] })) };
    materialsService = {
      recoverFromUnpack: jest.fn((lines: { code: string; quantity: number }[]) =>
        Promise.resolve(lines.map((l) => ({ code: l.code, quantity: l.quantity, outcome: 'reused' }))),
      ),
      // (21/10/2026) nguồn thùng: mỗi mã thùng mẫu có 5 mới + 2 tái sử dụng (AOFP-373: tồn tại kho của nhóm).
      listForGroup: jest.fn(() =>
        Promise.resolve(
          ['BOX-S', 'BOX-M', 'BOX-L'].map((code) => ({ code, name: code, qty_new: 5, qty_reused: 2, reusable: true })),
        ),
      ),
    };
    boxService = {
      listActiveSpecs: jest.fn(() => Promise.resolve(sampleBoxes())),
      listActiveMailerSpecs: jest.fn(() => Promise.resolve([])),
      findActiveSpecByCode: jest.fn((code: string) =>
        Promise.resolve(sampleBoxes().find((b) => b.code === code)),
      ),
      listAvailability: jest.fn(() =>
        Promise.resolve(
          new Map(
            [...stock].map(([code, n]) => [code, { onHand: n, reserved: 0, available: n, reorderLevel: 2 }]),
          ),
        ),
      ),
      consumeForPack: jest.fn(() => Promise.resolve([])),
      recordWaste: jest.fn(() => Promise.resolve({ taken: 1, unitCostVnd: 3000 })),
    };
    materialService = {
      planningData: jest.fn(() => Promise.resolve({ catalog: [], rules: [] })),
      getActiveRules: jest.fn(() => Promise.resolve({ version: 3, rules: [], isDefault: false })),
      consumeForPack: jest.fn(() => Promise.resolve({ consumed: [], shortfalls: [] })),
    };
    notificationsService = {
      notify: jest.fn(() => Promise.resolve()),
      buildPendingPackagingPlanMessage: jest.fn(() => ({ title: 't', message: 'm' })),
      buildPackagingRejectedMessage: jest.fn(() => ({ title: 't', message: 'm' })),
      buildAbnormalPackageMessage: jest.fn(() => ({ title: 't', message: 'm' })),
    };
    guideAi = {
      writeGuide: jest.fn(() =>
        Promise.resolve({
          source: 'ai',
          model: 'groq/test',
          fallback_reason: null,
          summary: 's',
          steps: [{ step: 1, instruction: 'Đặt món.', tip: null }],
          trace: { system_prompt: 'SYS', user_payload: '{"steps":[]}', raw_response: '{}', examples_used: 1, latency_ms: 5 },
        }),
      ),
    };
    guideMemory = {
      recordLog: jest.fn(() => Promise.resolve()),
      latestLog: jest.fn(() => Promise.resolve({ user_payload: '{"steps":[]}', source: 'ai' })),
      pickExamples: jest.fn(() =>
        Promise.resolve([{ ref: 'p:1', example: { user_payload: '{}', guide: { summary: 'x', steps: [] } } }]),
      ),
      saveExample: jest.fn(() => Promise.resolve(true)),
      removeExample: jest.fn(() => Promise.resolve()),
      boxPreferenceFor: jest.fn(() => Promise.resolve(null)),
      pickGuideNotes: jest.fn(() => Promise.resolve([])),
      addFeedback: jest.fn(() => Promise.resolve()),
      orderRuleFor: jest.fn(() => Promise.resolve(null)),
      addStepProposal: jest.fn(() => Promise.resolve()),
      similarFeedback: jest.fn(() => Promise.resolve([])),
    };
    learning = {
      record: jest.fn(() => Promise.resolve([])),
      boxRuleFor: jest.fn(() => Promise.resolve(null)),
      orderRuleFor: jest.fn(() => Promise.resolve(null)),
    };
    transactionSession = {
      withTransaction: jest.fn((fn: () => Promise<unknown>) => fn()),
      endSession: jest.fn(() => Promise.resolve()),
    };
    const connection = { startSession: () => Promise.resolve(transactionSession) };
    service = new PackingPlanService(
      planModel as never,
      connection as never,
      orderGroupsService as never,
      boxService as never,
      materialService as never,
      { namesByCode: jest.fn(() => Promise.resolve(new Map())), list: jest.fn(() => Promise.resolve([])) } as never,
      guideAi as never,
      notificationsService as never,
      { get: () => null } as never, // không có CP-SAT
      { get: () => Promise.resolve(settings) } as never,
      { assignOnReady: jest.fn(() => Promise.resolve(null)), packerName: jest.fn(() => Promise.resolve('Nhân viên A')) } as never,
      undefined,
      undefined,
      undefined,
      guideMemory as never,
      undefined,
      undefined,
      undefined,
      learning as never,
    );
    session = new PackingSessionService(
      planModel as never,
      { find: () => ({ select: () => ({ lean: () => Promise.resolve([]) }) }) } as never, // chưa nối SKU nội bộ
      connection as never,
      service,
      orderGroupsService as never,
      boxService as never,
      materialService as never,
      materialsService as never,
      { get: () => Promise.resolve(settings) } as never,
      notificationsService as never,
      bagService as never,
      new PackagingStockAlertService(notificationsService as never),
    );
    // AOFP-474 — đánh dấu thẳng trong kho giả (không tăng version) để test cũ giữ nguyên số version;
    // luật chặn niêm phong khi chưa in có test riêng (autoSlip = false).
    autoSlip = true;
    const printAll = (): void => {
      if (!autoSlip) return;
      for (const d of planModel.docs) for (const p of (d.parcels as Doc[] | undefined) ?? []) p.slip_printed_at ??= new Date();
    };
    const seal = session.seal.bind(session);
    const quickPack = session.quickPack.bind(session);
    session.seal = (...args) => {
      printAll();
      return seal(...args);
    };
    session.quickPack = (...args) => {
      printAll();
      return quickPack(...args);
    };
  });

  async function computed(): Promise<PackingPlanDocument> {
    const { plan } = await service.compute(groupId);
    return plan;
  }

  describe('compute', () => {
    it('ghi kế hoạch ready cho MỌI đơn, kiện đánh số 1..N, nhóm → pending_approval, báo Packaging Staff', async () => {
      const plan = await computed();
      expect(plan.status).toBe('ready');
      expect(plan.revision).toBe(1);
      expect(plan.orders).toHaveLength(2);
      expect(plan.parcels.map((p) => p.parcel_no)).toEqual(
        Array.from({ length: plan.parcels.length }, (_, i) => i + 1),
      );
      expect(plan.orders.every((o) => o.status === 'ok')).toBe(true);
      expect(group.fulfillment_status).toBe(GroupFulfillmentStatus.PENDING_APPROVAL);
      expect(notificationsService.notify).toHaveBeenCalledTimes(1);
      // 10/11/2026 — tính được kế hoạch thì gỡ cờ "kẹt đóng gói" của nhóm.
      expect(orderGroupsService.clearPackingBlocked).toHaveBeenCalledWith(groupId);
    });

    it('không có CP-SAT: đơn cần chứng minh thêm ghi cp_sat = unavailable, còn lại skipped; không tạo việc nền', async () => {
      const { plan, tasks } = await service.compute(groupId);
      expect(tasks).toEqual([]);
      expect(plan.orders.every((o) => ['skipped', 'unavailable'].includes(o.cp_sat))).toBe(true);
    });

    it('05/11/2026 — mỗi kiện có bảng so sánh thùng: thùng của kiện là dòng được chọn, đủ mọi thùng trong danh mục, API trả camelCase', async () => {
      const plan = await computed();
      for (const parcel of plan.parcels) {
        const comparison = parcel.box_comparison;
        expect(comparison).not.toBeNull();
        const chosen = comparison?.rows.find((r) => r.is_chosen);
        expect(chosen?.box_code).toBe(parcel.box.code);
        expect(comparison?.rows.map((r) => r.box_code).sort()).toEqual(sampleBoxes().map((b) => b.code).sort());
        expect(comparison?.summary).not.toBe('');
      }
      const response = toPlanResponse(plan);
      const first = response.parcels[0]?.boxComparison;
      const chosenRow = first?.rows.find((r) => r.isChosen);
      expect(chosenRow?.boxCode).toBe(plan.parcels[0]?.box.code);
      expect(chosenRow?.score).toBe(plan.parcels[0]?.box_comparison?.rows.find((r) => r.is_chosen)?.score);
      expect(first?.weights.billable).toBe(0.5);
    });

    it('so sánh đã lưu giữ lý do xếp hạng và ẩn số tiền cũ', async () => {
      const plan = await computed();
      const comparison = plan.parcels[0]?.box_comparison;
      if (!comparison) throw new Error('expected box_comparison');
      const reason = 'Xếp sau BOX-S: giá thùng + vật tư';
      const saved = reason + ' 5.500đ so với 3.000đ.';
      comparison.prefer = 'cheapest';
      comparison.summary = saved;
      const firstRow = comparison.rows[0];
      if (!firstRow) throw new Error('expected first comparison row');
      firstRow.rank_reason = saved;
      firstRow.verdict = saved;
      const shown = toPlanResponse(plan).parcels[0]?.boxComparison;
      expect(shown).toMatchObject({ prefer: 'cheapest', summary: reason + '.' });
      expect(shown?.rows[0]).toMatchObject({ rankReason: reason + '.', verdict: reason + '.' });
    });

    it('nhóm chưa lấy hàng xong → PACKING_WRONG_PLAN_STATUS', async () => {
      group.fulfillment_status = GroupFulfillmentStatus.PICKING;
      await expect(service.compute(groupId)).rejects.toMatchObject({
        errorCode: PACKING_ERROR_CODES.WRONG_PLAN_STATUS,
      });
    });

    it('đang có kế hoạch hoạt động → PACKING_PLAN_COMPUTING (khóa chống tính trùng)', async () => {
      await computed();
      group.fulfillment_status = GroupFulfillmentStatus.PICKED;
      await expect(service.compute(groupId)).rejects.toMatchObject({
        errorCode: PACKING_ERROR_CODES.PLAN_COMPUTING,
      });
    });

    it('lỗi dữ liệu (vd hồ sơ SKU chưa sẵn sàng) → kế hoạch failed kèm lý do, nhóm giữ nguyên', async () => {
      orderGroupsService.allocatePickedItemsToOrders.mockRejectedValue(new Error('Hồ sơ SKU X chưa sẵn sàng'));
      await expect(service.compute(groupId)).rejects.toThrow('Hồ sơ SKU X');
      const failed = planModel.docs[0];
      expect(failed?.status).toBe('failed');
      expect(failed?.failure_reason).toMatch(/Hồ sơ SKU X/);
      expect(group.fulfillment_status).toBe(GroupFulfillmentStatus.PICKED);
    });

    it('kho dư thùng → không có gợi ý kho thùng', async () => {
      const plan = await computed();
      expect(plan.orders.every((o) => o.stock_suggestion === null)).toBe(true);
    });

    it('kho hết thùng vừa hơn → gợi ý đúng thùng thiếu, lấp đầy và tiền rẻ hơn', async () => {
      allocations = [{ order_id: new Types.ObjectId().toString(), platform_order_id: 'DEMO-1', items: [tee(2), jean(1)] }];
      stock = new Map([
        ['BOX-S', 0],
        ['BOX-M', 0],
        ['BOX-L', 50],
      ]);
      const { plan } = await service.compute(groupId, { prefer: 'cheapest' } as unknown as Parameters<typeof service.compute>[1]);
      const order = plan.orders[0];
      expect(plan.parcels.map((p) => p.box.code)).toEqual(['BOX-L']);
      expect(order?.stock_suggestion).toMatchObject({
        parcels: 1,
        current_parcels: 1,
        saving_vnd: 3500,
        missing: [{ box_code: 'BOX-M', needed: 1, available: 0 }],
      });
      // Gợi ý dựa trên tiền, không trên lấp đầy.
      expect(order?.stock_suggestion?.avg_fill).toBeGreaterThan(0);
      expect(order?.explanation.some((l) => l.startsWith('Nếu kho có đủ thùng BOX-M (thiếu 1)'))).toBe(true);
    });

    it('đơn lớn hơn giới hạn CP-SAT mà chưa chứng minh được → ghi rõ vì sao chỉ là phương án tốt nhất tìm được', async () => {
      allocations = [
        {
          order_id: new Types.ObjectId().toString(),
          platform_order_id: 'DEMO-SI',
          items: [
            item('DEMO-TEE', [36, 24, 4], 0.22, { qty: 40, category: 't_shirt', stackKg: 2, fold: true }),
            item('DEMO-JEAN', [38, 30, 6], 0.65, { qty: 12, category: 'trousers', stackKg: 3, fold: true }),
          ],
        },
      ];
      const plan = await computed();
      const order = plan.orders[0];
      expect(order?.proof).toBe('heuristic');
      expect(order?.explanation.some((l) => l.includes('vượt giới hạn 12 món'))).toBe(true);
    });

    it('AOFP-224: 2 đơn AURELLE cùng người nhận → chung 1 kiện, mã món có tiền tố đơn, món ghi đúng chủ', async () => {
      const [a, b] = [new Types.ObjectId(), new Types.ObjectId()];
      orderGroupsService.findOrderGroupById.mockImplementation(() => Promise.resolve({ ...group, platform: 'aurelle' }));
      allocations = [
        { order_id: a.toString(), platform_order_id: 'AUR-A', consolidation_key: 'k1', recipient_name: 'Lan', recipient_phone: '0901234567', items: [tee(1)] },
        { order_id: b.toString(), platform_order_id: 'AUR-B', consolidation_key: 'k1', recipient_name: 'Lan', recipient_phone: '0901234567', items: [tee(1)] },
      ];
      const plan = await computed();
      expect(plan.parcels).toHaveLength(1);
      const [p] = plan.parcels;
      expect(p?.order_id.toString()).toBe(a.toString());
      expect(p?.order_ids?.map(String)).toEqual([a.toString(), b.toString()]);
      expect(p?.share_group).toBe(a.toString());
      expect(p?.placements.map((q) => q.item_key).sort()).toEqual(['AUR-A/TEE#1', 'AUR-B/TEE#1']);
      const ownerOf = new Map(p?.placements.map((q) => [q.item_key, q.order_id?.toString()]));
      expect(ownerOf.get('AUR-B/TEE#1')).toBe(b.toString());
      expect(plan.orders.map((o) => o.status)).toEqual(['ok', 'ok']);
      expect(plan.orders[0]?.explanation.some((l) => l.includes('§8'))).toBe(true);
    });

    it('nhóm 2 người nhận, mỗi người 1 áo → 2 kiện, mỗi kiện chỉ chứa đơn của một người', async () => {
      const [a, b] = [new Types.ObjectId(), new Types.ObjectId()];
      orderGroupsService.findOrderGroupById.mockImplementation(() => Promise.resolve({ ...group, platform: 'aurelle' }));
      const one = { consolidation_key: 'k1', recipient_phone: '0901234567', items: [tee(1)] };
      allocations = [
        { ...one, order_id: a.toString(), platform_order_id: 'AUR-A', recipient_name: 'Nguyễn Lan' },
        { ...one, order_id: b.toString(), platform_order_id: 'AUR-B', recipient_name: 'Nguyễn Mai' },
      ];
      const plan = await computed();
      expect(plan.parcels.map((p) => p.order_ids?.map(String))).toEqual([[a.toString()], [b.toString()]]);
      expect(plan.parcels.every((p) => p.share_group === null)).toBe(true);
    });

    it('kiện gộp: CP-SAT đổi kiện → cả 2 đơn nhận nhãn mới, kiện mới giữ đơn chủ + chủ từng món', async () => {
      const [a, b] = [new Types.ObjectId(), new Types.ObjectId()];
      orderGroupsService.findOrderGroupById.mockImplementation(() => Promise.resolve({ ...group, platform: 'aurelle' }));
      allocations = [
        { order_id: a.toString(), platform_order_id: 'AUR-A', consolidation_key: 'k1', recipient_name: 'Lan', recipient_phone: '0901234567', items: [tee(1)] },
        { order_id: b.toString(), platform_order_id: 'AUR-B', consolidation_key: 'k1', recipient_name: 'Lan', recipient_phone: '0901234567', items: [tee(1)] },
      ];
      const plan = await computed();
      for (const o of planModel.docs[0]?.orders as Record<string, unknown>[]) o.cp_sat = 'pending';
      const units = [...prefixUnits(expandToUnits([tee(1)]), 'AUR-A'), ...prefixUnits(expandToUnits([tee(1)]), 'AUR-B')];
      const result = solveOrder(units, sampleBoxes(), {});
      const task = {
        planId: plan._id,
        revision: plan.revision,
        orderId: a.toString(),
        units,
        result,
        availability: new Map(),
        owners: new Map(units.map((u) => [u.item_key, u.item_key.startsWith('AUR-A') ? a.toString() : b.toString()])),
      } as CpSatTask;
      const upgraded = { ...result, parcels: [...result.parcels], proof: 'optimal_in_model' as const };
      await (service as unknown as { applyCpSat: (t: CpSatTask, u: unknown, c: unknown) => Promise<void> }).applyCpSat(task, upgraded, {
        boxes: sampleBoxes(),
        materials: { catalog: [], rules: [] },
      });
      const doc = planModel.docs[0] as unknown as PackingPlanDocument;
      expect(doc.orders.map((o) => [o.cp_sat, o.proof])).toEqual([['done', 'optimal_in_model'], ['done', 'optimal_in_model']]);
      expect(doc.orders[1]?.explanation.some((l) => l.startsWith('Đóng chung kiện'))).toBe(true);
      const [p] = doc.parcels;
      expect(p?.order_id.toString()).toBe(a.toString());
      expect(p?.share_group).toBe(a.toString());
      expect(p?.order_ids?.map(String)).toEqual([a.toString(), b.toString()]);
      expect(p?.placements.find((q) => q.item_key.startsWith('AUR-B'))?.order_id?.toString()).toBe(b.toString());
    });

    it('AOFP-224: Lazada cùng khóa gộp vẫn mỗi đơn kiện riêng', async () => {
      orderGroupsService.findOrderGroupById.mockImplementation(() => Promise.resolve({ ...group, platform: 'lazada' }));
      allocations = [
        { order_id: new Types.ObjectId().toString(), platform_order_id: 'LZ-A', consolidation_key: 'k1', recipient_name: 'Lan', recipient_phone: '0901234567', items: [tee(1)] },
        { order_id: new Types.ObjectId().toString(), platform_order_id: 'LZ-B', consolidation_key: 'k1', recipient_name: 'Lan', recipient_phone: '0901234567', items: [tee(1)] },
      ];
      const plan = await computed();
      expect(plan.parcels).toHaveLength(2);
      expect(plan.parcels.every((p) => (p.order_ids ?? []).length === 1 && p.share_group === null)).toBe(true);
    });

    it('AOFP-490: có luật ưu tiên thùng từ góp ý đã duyệt → dùng thùng đó và ghi lý do', async () => {
      guideMemory.boxPreferenceFor.mockResolvedValue({ feedbackId: 'f1', boxCode: 'BOX-L', productTypes: [] });
      const { plan } = await service.compute(groupId);
      expect(plan.parcels.every((p) => p.box.code === 'BOX-L')).toBe(true);
      expect(plan.orders.every((o) => o.explanation.some((l) => l.includes('Góp ý đã duyệt') && l.includes('BOX-L')))).toBe(true);
    });

    it('AOFP-490: luật trỏ tới thùng không còn trong danh mục → giữ phương án bộ giải, ghi chưa áp dụng', async () => {
      guideMemory.boxPreferenceFor.mockResolvedValue({ feedbackId: 'f1', boxCode: 'BOX-GONE', productTypes: [] });
      const { plan } = await service.compute(groupId);
      expect(plan.parcels.some((p) => p.box.code === 'BOX-GONE')).toBe(false);
      expect(plan.orders[0]?.explanation.some((l) => l.includes('chưa áp dụng'))).toBe(true);
    });

    it('tôn trọng loại trừ thùng khi tính lại có điều kiện', async () => {
      const { plan } = await service.compute(groupId, { exclude_box_codes: ['BOX-M', 'BOX-S'] });
      expect(plan.parcels.every((p) => p.box.code === 'BOX-L')).toBe(true);
      expect(plan.solver.options.exclude_box_codes).toEqual(['BOX-M', 'BOX-S']);
    });
  });

  describe('hoàn tác chấp nhận', () => {
    async function approved(): Promise<PackingPlanDocument> {
      const plan = await computed();
      return service.approve(groupId, plan.version, userId);
    }

    it('giữ kế hoạch, phân công và hao hụt; xóa phiên hiện tại rồi chấp nhận lại được', async () => {
      const packerId = new Types.ObjectId();
      const assignedAt = new Date('2026-10-18T01:00:00Z');
      let plan = await approved();
      await planModel.updateOne({ _id: plan._id }, {
        $set: { assigned_packer_id: packerId, assigned_packer_at: assignedAt, approve_override_reason: 'Đã duyệt vượt số kiện' },
      });
      const parcel = plan.parcels[0];
      if (!parcel) throw new Error('thiếu kiện');
      plan = await service.changeBoxInSession(groupId, parcel.parcel_no, {
        expected_version: plan.version, box_code: parcel.box.code, old_box_outcome: 'damaged', reason: 'BOX_SPEC_WRONG',
      }, userId);
      const groupVersion = group.__v;
      const undone = await service.undoApprove(groupId, plan.version, userId);
      expect(undone).toMatchObject({
        _id: plan._id, revision: plan.revision, is_active: true, status: 'ready', version: plan.version + 1,
        assigned_packer_id: packerId, assigned_packer_at: assignedAt,
        approved_by: null, approved_at: null, packing_started_by: null, packing_started_at: null,
        approve_override_reason: null, pack_mode: null,
      });
      expect(undone.parcels).toEqual(plan.parcels);
      expect(undone.orders).toEqual(plan.orders);
      expect(undone.adjustments).toEqual(plan.adjustments);
      expect(undone.issues).toEqual(plan.issues);
      expect(undone.activity).toEqual([...plan.activity, expect.objectContaining({
        kind: 'undo_approve', by: new Types.ObjectId(userId), at: expect.any(Date) as unknown,
      })]);
      expect(group).toMatchObject({ fulfillment_status: GroupFulfillmentStatus.PENDING_APPROVAL, __v: groupVersion + 1 });
      expect(boxService.recordWaste).toHaveBeenCalledTimes(1);
      const reaccepted = await service.approve(groupId, undone.version, packerId.toString());
      expect(reaccepted.status).toBe('packing');
      expect(reaccepted.version).toBe(undone.version + 1);
      expect(reaccepted.packing_started_by).toEqual(packerId);
      expect(reaccepted.packing_started_at).toEqual(reaccepted.approved_at);
      expect(group.fulfillment_status).toBe(GroupFulfillmentStatus.APPROVED_FOR_PACKING);
      expect(boxService.consumeForPack).not.toHaveBeenCalled();
      expect(materialService.consumeForPack).not.toHaveBeenCalled();
    });

    it('AOFP-338 F-45: kiện khác cùng mã đã niêm phong (đã trừ tồn) không bị đếm lại khi đổi thùng', async () => {
      const plan = await approved();
      const doc = planModel.docs[0];
      const [sealed, target] = (doc?.parcels ?? []) as Record<string, unknown>[];
      if (!doc || !sealed || !target) throw new Error('cần 2 kiện');
      const code = (target.box as { code: string }).code;
      Object.assign(sealed, { box: { ...(sealed.box as Record<string, unknown>), code }, status: 'sealed', box_consumed: true });
      stock.set(code, 2); // thùng hỏng thay cùng loại cần thêm 1; kiện đã niêm phong không được đếm
      const next = await service.changeBoxInSession(groupId, target.parcel_no as number, {
        expected_version: plan.version, box_code: code, old_box_outcome: 'damaged', reason: 'BOX_SPEC_WRONG',
      }, userId);
      expect(next.version).toBe(plan.version + 1);
    });

    it('xóa lượt quét ở mọi kiện, chặn quét tới khi chấp nhận lại', async () => {
      let plan = await approved();
      for (const p of plan.parcels) {
        const placement = p.placements[0];
        if (!placement) throw new Error('thiếu món');
        plan = (await session.scan(groupId, p.parcel_no, {
          code: placement.sku, scan_method: 'barcode', client_event_id: `scan-${String(p.parcel_no)}`,
        }, userId)).plan;
      }
      const count = plan.parcels.reduce((n, p) => n + p.scans.length, 0);
      const undone = await service.undoApprove(groupId, plan.version, userId);
      expect(undone.parcels.every((p) => p.scans.length === 0)).toBe(true);
      expect(undone.activity.at(-1)?.detail).toContain(`xóa ${String(count)} lượt quét`);
      const placement = plan.parcels[0]?.placements[0];
      if (!placement) throw new Error('thiếu món');
      const dto = { code: placement.sku, scan_method: 'barcode' as const, client_event_id: 'scan-1' };
      await expect(session.scan(groupId, 1, dto, userId)).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.WRONG_PLAN_STATUS });
      await service.approve(groupId, undone.version, userId);
      const rescan = await session.scan(groupId, 1, dto, userId);
      expect(rescan.scan.duplicate).toBe(false);
      expect(rescan.plan.parcels[0]?.scans).toHaveLength(1);
    });

    it('hỗ trợ kế hoạch approved cũ', async () => {
      const plan = await approved();
      await planModel.updateOne({ _id: plan._id }, { $set: { status: 'approved', packing_started_by: null, packing_started_at: null } });
      const undone = await service.undoApprove(groupId, plan.version, userId);
      expect(undone.status).toBe('ready');
      expect(undone.approved_at).toBeNull();
    });

    it.each(['sealed', 'held', 'to_unpack', 'voided'] as const)('chặn khi có kiện %s', async (status) => {
      const plan = await approved();
      await planModel.updateOne({ _id: plan._id }, { $set: { 'parcels.0.status': status } });
      await expect(service.undoApprove(groupId, plan.version, userId)).rejects.toMatchObject({
        errorCode: PACKING_ERROR_CODES.UNDO_APPROVE_NOT_ALLOWED,
      });
      expect((await service.requireActivePlan(groupId)).version).toBe(plan.version);
      expect(group.fulfillment_status).toBe(GroupFulfillmentStatus.APPROVED_FOR_PACKING);
    });

    it('chặn sau niêm phong rồi mở lại bằng thùng hỏng dù box_consumed và sealed_at đã xóa', async () => {
      let plan = await approved();
      const parcel = plan.parcels[0];
      if (!parcel) throw new Error('thiếu kiện');
      for (const q of parcel.placements) {
        plan = (await session.scan(groupId, parcel.parcel_no, { code: q.sku, scan_method: 'barcode' }, userId)).plan;
      }
      plan = (await session.seal(groupId, parcel.parcel_no, {
        expected_version: plan.version, weight_kg: parcel.estimated_weight_g / 1000,
      }, userId)).plan;
      plan = (await session.unseal(groupId, parcel.parcel_no, {
        expected_version: plan.version, reason: 'OTHER', note: 'Thùng rách', box_condition: 'damaged', rescan: true,
      }, userId, UserRole.ADMIN)).plan;
      expect(plan.parcels[0]).toMatchObject({ status: 'pending', box_consumed: false, sealed_at: null });
      await expect(service.undoApprove(groupId, plan.version, userId)).rejects.toMatchObject({
        errorCode: PACKING_ERROR_CODES.UNDO_APPROVE_NOT_ALLOWED,
      });
    });

    it('chặn phiên bản cũ và gửi lặp, không ghi thêm lịch sử', async () => {
      const plan = await approved();
      await expect(service.undoApprove(groupId, plan.version - 1, userId)).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.VERSION_CONFLICT });
      const undone = await service.undoApprove(groupId, plan.version, userId);
      await expect(service.undoApprove(groupId, plan.version, userId)).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.VERSION_CONFLICT });
      await expect(service.undoApprove(groupId, undone.version, userId)).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.WRONG_PLAN_STATUS });
      expect((await service.requireActivePlan(groupId)).activity).toEqual(undone.activity);
    });

    it.each(['packed', 'rejected'] as const)('chặn kế hoạch %s', async (status) => {
      const plan = await approved();
      await planModel.updateOne({ _id: plan._id }, { $set: { status } });
      await expect(service.undoApprove(groupId, plan.version, userId)).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.WRONG_PLAN_STATUS });
    });

    it('chặn nhóm sai trạng thái hoặc không còn đơn hoạt động', async () => {
      const plan = await approved();
      group.fulfillment_status = GroupFulfillmentStatus.CANCELED;
      await expect(service.undoApprove(groupId, plan.version, userId)).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.WRONG_PLAN_STATUS });
      group.fulfillment_status = GroupFulfillmentStatus.APPROVED_FOR_PACKING;
      orderGroupsService.assertHasActiveOrders.mockRejectedValueOnce(new Error('Đã hủy hết đơn'));
      await expect(service.undoApprove(groupId, plan.version, userId)).rejects.toThrow('Đã hủy hết đơn');
      expect((await service.requireActivePlan(groupId)).version).toBe(plan.version);
    });

    it('đọc và cập nhật kế hoạch/nhóm bằng cùng session', async () => {
      const plan = await approved();
      await service.undoApprove(groupId, plan.version, userId);
      const query = planModel.findOne.mock.results.at(-1)?.value as { session: jest.Mock };
      expect(query.session).toHaveBeenCalledWith(transactionSession);
      expect(orderGroupsService.findOrderGroupById).toHaveBeenLastCalledWith(groupId, transactionSession);
      expect(planModel.findOneAndUpdate).toHaveBeenLastCalledWith(
        expect.objectContaining({ version: plan.version, status: 'packing', is_active: true }), expect.anything(),
        { session: transactionSession, returnDocument: 'after' },
      );
      expect(orderGroupsService.transitionFulfillmentStatus).toHaveBeenLastCalledWith(
        groupId, GroupFulfillmentStatus.PENDING_APPROVAL, group.__v - 1, transactionSession,
      );
    });

    it('khóa phiên bản chặn ghi khi quét/niêm phong khác vừa cập nhật kế hoạch', async () => {
      const plan = await approved();
      planModel.findOneAndUpdate.mockResolvedValueOnce(null);
      orderGroupsService.transitionFulfillmentStatus.mockClear();
      await expect(service.undoApprove(groupId, plan.version, userId)).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.VERSION_CONFLICT });
      expect(orderGroupsService.transitionFulfillmentStatus).not.toHaveBeenCalled();
    });

    it('transaction hủy thay đổi kế hoạch nếu chuyển nhóm thất bại', async () => {
      const plan = await approved();
      const before = plan.toObject();
      transactionSession.withTransaction.mockImplementationOnce(async (work: () => Promise<unknown>) => {
        const snapshot = planModel.docs.map((d) => ({ ...d }));
        try {
          return await work();
        } catch (error) {
          planModel.docs.splice(0, planModel.docs.length, ...snapshot);
          throw error;
        }
      });
      orderGroupsService.transitionFulfillmentStatus.mockRejectedValueOnce(new Error('Xung đột nhóm'));
      await expect(service.undoApprove(groupId, plan.version, userId)).rejects.toThrow('Xung đột nhóm');
      expect((await service.requireActivePlan(groupId)).toObject()).toEqual(before);
      expect(group.fulfillment_status).toBe(GroupFulfillmentStatus.APPROVED_FOR_PACKING);
      expect(transactionSession.endSession).toHaveBeenCalled();
    });
  });

  describe('duyệt / tính lại / từ chối', () => {
    it('approve bắt đầu đóng ngay, ghi người + giờ một lần, nhóm approved_for_packing', async () => {
      const plan = await computed();
      const approved = await service.approve(groupId, plan.version, userId);
      expect(approved.status).toBe('packing');
      expect(approved.version).toBe(plan.version + 1);
      expect(String(approved.approved_by)).toBe(userId);
      expect(String(approved.packing_started_by)).toBe(userId);
      expect(approved.packing_started_at).toEqual(expect.any(Date));
      expect(approved.packing_started_at).toEqual(approved.approved_at);
      expect(approved.activity).toEqual([
        expect.objectContaining({ kind: 'start', by: new Types.ObjectId(userId), at: approved.packing_started_at }),
      ]);
      expect(approved.parcels.every((p) => p.status === 'pending')).toBe(true);
      expect(boxService.consumeForPack).not.toHaveBeenCalled();
      expect(materialService.consumeForPack).not.toHaveBeenCalled();
      expect(group.fulfillment_status).toBe(GroupFulfillmentStatus.APPROVED_FOR_PACKING);
    });

    it('AOFP-338 F-47: hết thùng của kế hoạch → không chấp nhận được (BE chặn, không chỉ web ẩn nút)', async () => {
      const plan = await computed();
      const code = plan.parcels[0]?.box.code ?? '';
      stock.set(code, 0);
      await expect(service.approve(groupId, plan.version, userId)).rejects.toMatchObject({ errorCode: 'PKG_BOX_OUT_OF_STOCK' });
      expect(group.fulfillment_status).not.toBe(GroupFulfillmentStatus.APPROVED_FOR_PACKING);
    });

    it('AOFP-338 F-47: danh mục bao bì đổi sau lúc tính → PACKING_PLAN_STALE', async () => {
      const plan = await computed();
      materialService.getActiveRules.mockResolvedValue({ version: 99, rules: [], isDefault: false });
      await expect(service.approve(groupId, plan.version, userId)).rejects.toMatchObject({
        errorCode: PACKING_ERROR_CODES.PLAN_STALE,
      });
    });

    it('approve hai lần không ghi thêm hoạt động hoặc tăng version', async () => {
      const plan = await computed();
      const approved = await service.approve(groupId, plan.version, userId);
      await expect(service.approve(groupId, plan.version, userId)).rejects.toMatchObject({
        errorCode: PACKING_ERROR_CODES.WRONG_PLAN_STATUS,
      });
      const current = await service.requireActivePlan(groupId);
      expect(current.version).toBe(approved.version);
      expect(current.activity).toEqual(approved.activity);
    });

    it('approve không bắt đầu đóng khi nhóm đã hủy hết đơn', async () => {
      const plan = await computed();
      orderGroupsService.assertHasActiveOrders.mockRejectedValueOnce(new Error('Đã hủy hết đơn'));
      await expect(service.approve(groupId, plan.version, userId)).rejects.toThrow('Đã hủy hết đơn');
      const current = await service.requireActivePlan(groupId);
      expect(current.status).toBe('ready');
      expect(current.version).toBe(plan.version);
      expect(current.activity).toEqual([]);
      expect(group.fulfillment_status).toBe(GroupFulfillmentStatus.PENDING_APPROVAL);
    });

    it('approve với version cũ → PACKING_VERSION_CONFLICT', async () => {
      const plan = await computed();
      await expect(service.approve(groupId, plan.version + 5, userId)).rejects.toMatchObject({
        errorCode: PACKING_ERROR_CODES.VERSION_CONFLICT,
      });
    });

    it('approve khi còn đơn chưa xếp hết món → PACKING_HAS_UNPLACED', async () => {
      stock = new Map([
        ['BOX-S', 0],
        ['BOX-M', 0],
        ['BOX-L', 0],
      ]);
      const plan = await computed();
      expect(plan.orders.some((o) => o.status !== 'ok')).toBe(true);
      await expect(service.approve(groupId, plan.version, userId)).rejects.toMatchObject({
        errorCode: PACKING_ERROR_CODES.HAS_UNPLACED,
      });
    });

    it('recompute: kế hoạch cũ superseded, nhóm về picked rồi tính lần 2', async () => {
      const plan = await computed();
      const { plan: next } = await service.recompute(groupId, { expected_version: plan.version, prefer: 'fullest' });
      expect(next.solver.options.prefer).toBe('fullest');
      expect(next.revision).toBe(2);
      expect(planModel.docs[0]?.status).toBe('superseded');
      expect(planModel.docs[0]?.is_active).toBe(false);
      expect(group.fulfillment_status).toBe(GroupFulfillmentStatus.PENDING_APPROVAL);
    });

    /** Kế hoạch `rejected` chỉ còn ở dữ liệu cũ (AOFP-772 gỡ Từ chối): dựng bằng cách sửa thẳng bản ghi. */
    async function legacyRejected(): Promise<PackingPlanDocument> {
      const plan = await computed();
      const doc = planModel.docs.find((d) => d.is_active === true);
      if (!doc) throw new Error('thiếu kế hoạch đang hoạt động');
      doc.status = 'rejected';
      doc.rejection_reason_code = 'ITEM_DAMAGED';
      group.fulfillment_status = GroupFulfillmentStatus.PICKED;
      return service.requireActivePlan(plan.order_group_id.toString());
    }

    it('recompute từ kế hoạch bị từ chối (dữ liệu cũ): ghi cách xử lý là recompute', async () => {
      const rejected = await legacyRejected();
      await service.recompute(groupId, { expected_version: rejected.version });
      expect(planModel.docs[0]?.rejection_resolution).toBe('recompute');
      expect(planModel.docs[0]?.rejection_resolved_at).toBeInstanceOf(Date);
    });

    describe('trả về lấy hàng (AOFP-772: gọi thẳng khi kế hoạch chờ chấp nhận, không qua từ chối)', () => {
      function firstSku(): string {
        const sku = allocations[0]?.items[0]?.sku;
        if (sku === undefined) throw new Error('fixture không có món');
        return sku;
      }

      it('kế hoạch đang chờ chấp nhận: rút món hỏng + món lấy nhầm, kế hoạch superseded, nhóm pending_approval → picking', async () => {
        const plan = await computed();
        expect(group.fulfillment_status).toBe(GroupFulfillmentStatus.PENDING_APPROVAL);
        const sku = firstSku();
        const result = await service.backToPicking(
          groupId,
          { expected_version: plan.version, items: [{ sku, quantity: 1 }, { sku, quantity: 1, restock: true }], note: 'áo bẩn' },
          userId,
        );
        expect(result.status).toBe('superseded');
        expect(result.is_active).toBe(false);
        expect(result.rejection_resolution ?? null).toBeNull();
        expect(result.adjustments.at(-1)?.kind).toBe('back_to_picking');
        expect(group.fulfillment_status).toBe(GroupFulfillmentStatus.PICKING);
        expect(orderGroupsService.adjustPickedUnits).toHaveBeenCalledWith(
          groupId,
          [{ sku, quantity: 1 }],
          expect.objectContaining({ restock: false, kind: 'pack_issue' }),
        );
        expect(orderGroupsService.adjustPickedUnits).toHaveBeenCalledWith(
          groupId,
          [{ sku, quantity: 1 }],
          expect.objectContaining({ restock: true, kind: 'reject_return' }),
        );
        expect(orderGroupsService.reconcileReservation).toHaveBeenCalledWith(groupId);
      });

      it('kế hoạch bị từ chối từ trước (dữ liệu cũ) vẫn trả về lấy hàng được, ghi cách xử lý', async () => {
        const rejected = await legacyRejected();
        const result = await service.backToPicking(groupId, { expected_version: rejected.version, items: [{ sku: firstSku(), quantity: 1 }] }, userId);
        expect(result.rejection_resolution).toBe('back_to_picking');
        expect(group.fulfillment_status).toBe(GroupFulfillmentStatus.PICKING);
      });

      it('SKU không có trong hàng đã lấy → BACK_TO_PICKING_INVALID', async () => {
        const plan = await computed();
        await expect(
          service.backToPicking(groupId, { expected_version: plan.version, items: [{ sku: 'KHONG-CO', quantity: 1 }] }, userId),
        ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.BACK_TO_PICKING_INVALID });
      });

      it('khai vượt số đã lấy → BACK_TO_PICKING_INVALID', async () => {
        const plan = await computed();
        await expect(
          service.backToPicking(groupId, { expected_version: plan.version, items: [{ sku: firstSku(), quantity: 999 }] }, userId),
        ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.BACK_TO_PICKING_INVALID });
      });

      it('đã chấp nhận, đang đóng thì không trả về bằng lối này', async () => {
        const plan = await computed();
        const approved = await service.approve(groupId, plan.version, userId);
        await expect(
          service.backToPicking(groupId, { expected_version: approved.version, items: [{ sku: firstSku(), quantity: 1 }] }, userId),
        ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.WRONG_PLAN_STATUS });
      });
    });

    describe('cấu hình lại kế hoạch (AOFP-772, thay Từ chối + Đóng thủ công)', () => {
      interface Draft {
        box_code: string;
        items: { order_id: string; item_key: string }[];
      }

      /** Giữ nguyên các kiện của kế hoạch; `box` có thì mọi kiện dùng thùng đó. */
      function draftOf(plan: PackingPlanDocument, box?: string): Draft[] {
        return plan.parcels.map((p) => ({
          box_code: box ?? p.box.code,
          items: p.placements.map((q) => ({ order_id: (q.order_id ?? p.order_id).toString(), item_key: q.item_key })),
        }));
      }
      const reconfigure = (plan: PackingPlanDocument, parcels: Draft[], extra: { reason?: 'BOX_TOO_TIGHT' | 'OTHER'; note?: string } = {}): Promise<PackingPlanDocument> =>
        service.reconfigure(groupId, { expected_version: plan.version, parcels, reason: extra.reason ?? 'BOX_TOO_TIGHT', note: extra.note }, userId);

      it('đổi thùng mọi kiện: kế hoạch mới source=edited ở ready thay bản cũ, toạ độ nằm trong thùng mới, người sửa tự chấp nhận được', async () => {
        const plan = await computed();
        const created = await reconfigure(plan, draftOf(plan, 'BOX-L'));
        expect(created.source).toBe('edited');
        expect(created.status).toBe('ready');
        expect(created.revision).toBe(plan.revision + 1);
        expect(created.edited_from_plan_id?.toString()).toBe(plan._id.toString());
        expect(created.edit_reason_code).toBe('BOX_TOO_TIGHT');
        expect(created.parcels).toHaveLength(plan.parcels.length);
        for (const p of created.parcels) {
          expect(p.box.code).toBe('BOX-L');
          expect(p.manual_layout).toBe(false);
          for (const q of p.placements) {
            expect(q.x + q.dx).toBeLessThanOrEqual(p.box.inner_mm.length_mm);
            expect(q.y + q.dy).toBeLessThanOrEqual(p.box.inner_mm.width_mm);
            expect(q.z + q.dz).toBeLessThanOrEqual(p.box.inner_mm.height_mm);
          }
        }
        expect(created.adjustments[0]?.kind).toBe('reconfigure');
        expect(created.edit_changes?.every((c) => c.kind === 'box' && c.to === 'BOX-L')).toBe(true);
        expect(created.orders.every((o) => o.status === 'ok' && o.proof === 'heuristic')).toBe(true);
        expect(planModel.docs[0]?.status).toBe('superseded');
        expect(planModel.docs[0]?.is_active).toBe(false);
        expect(group.fulfillment_status).toBe(GroupFulfillmentStatus.PENDING_APPROVAL);
        // BR-05: không còn bắt người khác duyệt.
        const approved = await service.approve(groupId, created.version, userId);
        expect(approved.status).toBe('packing');
      });

      it('vật tư chênh lệch so với bản bộ giải: số kiện, tiền bao bì, cân trước và sau; response trả kèm', async () => {
        const plan = await computed();
        const created = await reconfigure(plan, draftOf(plan, 'BOX-L'));
        const delta = created.materials_delta;
        expect(delta?.before.parcels).toBe(plan.parcels.length);
        expect(delta?.after.parcels).toBe(created.parcels.length);
        expect(delta?.before.box_cost_vnd).toBe(plan.parcels.reduce((sum, p) => sum + (p.box.price_vnd ?? 0), 0));
        expect(delta?.after.box_cost_vnd).toBe(created.parcels.reduce((sum, p) => sum + (p.box.price_vnd ?? 0), 0));
        expect(delta?.after.estimated_weight_g).toBe(created.parcels.reduce((sum, p) => sum + p.estimated_weight_g, 0));
        const view = toPlanResponse(created);
        expect(view.source).toBe('edited');
        expect(view.edit?.reasonCode).toBe('BOX_TOO_TIGHT');
        expect(view.edit?.materialsDelta?.after.parcels).toBe(created.parcels.length);
      });

      it('tách thêm kiện: một món sang kiện mới cùng đơn → thêm 1 kiện, ghi thay đổi chuyển món + số kiện', async () => {
        const plan = await computed();
        const drafts = draftOf(plan);
        const source = drafts.find((d) => d.items.length > 1);
        if (!source) throw new Error('fixture không có kiện nhiều món');
        const moved = source.items.pop();
        if (!moved) throw new Error('thiếu món');
        drafts.push({ box_code: 'BOX-L', items: [moved] });
        const created = await reconfigure(plan, drafts);
        expect(created.parcels).toHaveLength(plan.parcels.length + 1);
        expect(created.edit_changes?.map((c) => c.kind)).toEqual(expect.arrayContaining(['move', 'parcel_count']));
        expect(created.parcels.flatMap((p) => p.placements.map((q) => q.item_key)).sort()).toEqual(
          plan.parcels.flatMap((p) => p.placements.map((q) => q.item_key)).sort(),
        );
      });

      it('sửa lần hai vẫn trỏ về kế hoạch gốc của bộ giải', async () => {
        const plan = await computed();
        const first = await reconfigure(plan, draftOf(plan, 'BOX-L'));
        const second = await reconfigure(first, draftOf(first));
        expect(second.edited_from_plan_id?.toString()).toBe(plan._id.toString());
        expect(second.materials_delta?.before.parcels).toBe(plan.parcels.length);
      });

      it('món không vừa thùng đã chọn → 422 nêu đúng kiện, thùng và món; không ghi gì', async () => {
        const plan = await computed();
        const drafts = draftOf(plan);
        const shoes = drafts.find((d) => d.items.some((i) => i.item_key.startsWith('SHOE')));
        if (!shoes) throw new Error('fixture không có kiện giày');
        shoes.box_code = 'BOX-S';
        const index = drafts.indexOf(shoes) + 1;
        await expect(reconfigure(plan, drafts)).rejects.toMatchObject({
          errorCode: PACKING_ERROR_CODES.BOX_DOES_NOT_FIT,
          message: expect.stringContaining(`Kiện ${String(index)} (BOX-S)`) as string,
          details: { parcelNo: index, boxCode: 'BOX-S' },
        });
        expect(planModel.docs).toHaveLength(1);
        expect(planModel.docs[0]?.status).toBe('ready');
      });

      it('thiếu món → RECONFIGURE_INVALID; món trùng ở 2 kiện → RECONFIGURE_INVALID', async () => {
        const plan = await computed();
        const missing = draftOf(plan);
        missing.find((d) => d.items.length > 1)?.items.pop();
        await expect(reconfigure(plan, missing)).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.RECONFIGURE_INVALID });
        const dup = draftOf(plan);
        const first = dup[0]?.items[0];
        if (!first) throw new Error('thiếu dữ liệu test');
        dup.push({ box_code: 'BOX-L', items: [first] });
        await expect(reconfigure(plan, dup)).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.RECONFIGURE_INVALID });
      });

      it('gộp món của hai đơn khác người nhận vào một kiện → bị chặn', async () => {
        const plan = await computed();
        const all = draftOf(plan).flatMap((d) => d.items);
        await expect(reconfigure(plan, [{ box_code: 'BOX-L', items: all }])).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.MOVE_ACROSS_ORDERS });
      });

      it('thùng hết tồn → PKG_BOX_OUT_OF_STOCK', async () => {
        const plan = await computed();
        stock.set('BOX-L', plan.parcels.length - 1);
        await expect(reconfigure(plan, draftOf(plan, 'BOX-L'))).rejects.toMatchObject({ errorCode: 'PKG_BOX_OUT_OF_STOCK' });
      });

      it('lý do Khác phải ghi chú; version cũ → xung đột; kế hoạch đang đóng không cấu hình lại được', async () => {
        const plan = await computed();
        await expect(reconfigure(plan, draftOf(plan), { reason: 'OTHER' })).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.NOTE_REQUIRED });
        await expect(
          service.reconfigure(groupId, { expected_version: plan.version - 1, parcels: draftOf(plan), reason: 'BOX_TOO_TIGHT' }, userId),
        ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.VERSION_CONFLICT });
        const approved = await service.approve(groupId, plan.version, userId);
        await expect(reconfigure(approved, draftOf(approved))).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.WRONG_PLAN_STATUS });
      });

      it('kế hoạch bị từ chối từ trước (dữ liệu cũ) vẫn cấu hình lại được, nhóm về pending_approval', async () => {
        const rejected = await legacyRejected();
        const created = await reconfigure(rejected, draftOf(rejected, 'BOX-L'), { reason: 'OTHER', note: 'Khách yêu cầu gói riêng' });
        expect(created.status).toBe('ready');
        expect(created.edit_note).toBe('Khách yêu cầu gói riêng');
        expect(planModel.docs[0]?.rejection_resolution).toBe('manual');
        expect(group.fulfillment_status).toBe(GroupFulfillmentStatus.PENDING_APPROVAL);
      });

      it('kiện gộp 2 đơn cùng người nhận: tách mỗi đơn 1 kiện được, gộp lại được; trùng món giữa 2 dạng mã bị chặn', async () => {
        const [a, b] = [new Types.ObjectId(), new Types.ObjectId()];
        orderGroupsService.findOrderGroupById.mockImplementation(() => Promise.resolve({ ...group, platform: 'aurelle' }));
        allocations = [
          { order_id: a.toString(), platform_order_id: 'AUR-A', consolidation_key: 'k1', recipient_name: 'Lan', recipient_phone: '0901234567', items: [tee(1)] },
          { order_id: b.toString(), platform_order_id: 'AUR-B', consolidation_key: 'k1', recipient_name: 'Lan', recipient_phone: '0901234567', items: [tee(1)] },
        ];
        const plan = await computed();
        expect(plan.parcels).toHaveLength(1);
        const split: Draft[] = [
          { box_code: 'BOX-L', items: [{ order_id: a.toString(), item_key: 'AUR-A/TEE#1' }] },
          { box_code: 'BOX-L', items: [{ order_id: b.toString(), item_key: 'AUR-B/TEE#1' }] },
        ];
        await expect(
          reconfigure(plan, [...split, { box_code: 'BOX-L', items: [{ order_id: a.toString(), item_key: 'TEE#1' }] }]),
        ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.RECONFIGURE_INVALID });
        const created = await reconfigure(plan, split);
        expect(created.parcels).toHaveLength(2);
        expect(created.parcels.flatMap((p) => p.placements.map((q) => q.item_key)).sort()).toEqual(['AUR-A/TEE#1', 'AUR-B/TEE#1']);
        const merged = await reconfigure(created, [{ box_code: 'BOX-L', items: split.flatMap((d) => d.items) }]);
        expect(merged.parcels).toHaveLength(1);
        expect(merged.parcels[0]?.order_ids?.map(String).sort()).toEqual([a.toString(), b.toString()].sort());
      });

      it('lưu cấu hình lại tự ghi cách sửa cho AI học theo MÃ loại hàng: đổi thùng kèm từ → sang; trả trạng thái để báo người sửa', async () => {
        const plan = await computed();
        const learnedView = [{ kind: 'box', from: 'BOX-M', to: 'BOX-L', count: 12, status: 'pending' }];
        learning.record.mockResolvedValue(learnedView);
        const { plan: created, learned } = await service.reconfigureAndLearn(
          groupId,
          { expected_version: plan.version, parcels: draftOf(plan, 'BOX-L'), reason: 'BOX_TOO_TIGHT' },
          userId,
        );
        expect(created.source).toBe('edited');
        expect(learned).toBe(learnedView);
        const [changes, ctx] = learning.record.mock.calls[0] as [{ kind: string; productTypes: string[]; from: string; to: string }[], Record<string, string>];
        expect(ctx).toEqual({ userId, groupId, reasonCode: 'BOX_TOO_TIGHT' });
        expect(changes.length).toBeGreaterThan(0);
        expect(changes.every((c) => c.kind === 'box' && c.to === 'BOX-L' && c.from !== 'BOX-L')).toBe(true);
        expect(changes.some((c) => c.productTypes.includes('t_shirt') && c.productTypes.includes('trousers'))).toBe(true);
      });

      it('ghi cho AI học bị lỗi thì kế hoạch đã cấu hình lại vẫn được trả về', async () => {
        const plan = await computed();
        learning.record.mockRejectedValue(new Error('DB chậm'));
        const { plan: created, learned } = await service.reconfigureAndLearn(groupId, { expected_version: plan.version, parcels: draftOf(plan, 'BOX-L'), reason: 'BOX_TOO_TIGHT' }, userId);
        expect(created.status).toBe('ready');
        expect(learned).toEqual([]);
      });

      it('không có luật thùng từ góp ý thì xét luật tự học từ cấu hình lại, cùng tập loại hàng', async () => {
        learning.boxRuleFor.mockImplementation((types: string[]) => Promise.resolve(types.includes('t_shirt') ? { feedbackId: 'x', boxCode: 'BOX-L', productTypes: types } : null));
        const plan = await computed();
        expect(learning.boxRuleFor).toHaveBeenCalledWith(expect.arrayContaining(['t_shirt', 'trousers']));
        expect(plan.parcels.find((p) => p.placements.some((q) => q.sku === 'TEE'))?.box.code).toBe('BOX-L');
      });

      it('reconfigure-options: mọi món kèm đơn và kiện hiện tại; thùng kèm số còn trống', async () => {
        const plan = await computed();
        const options = await service.reconfigureOptions(groupId);
        expect(options.items).toHaveLength(plan.parcels.reduce((n, p) => n + p.placements.length, 0));
        expect(options.items.every((i) => i.parcelNo !== null)).toBe(true);
        expect(options.boxes.map((b) => b.code)).toEqual(expect.arrayContaining(['BOX-S', 'BOX-M', 'BOX-L']));
        expect(options.boxes.find((b) => b.code === 'BOX-L')?.available).toBe(50);
      });

      it('AOFP-848 — kiện để `auto`: hệ thống tự chọn bao bì còn trống chứa vừa; món nằm gọn trong bao bì được chọn', async () => {
        const plan = await computed();
        const created = await reconfigure(plan, draftOf(plan, 'auto'));
        expect(created.parcels).toHaveLength(plan.parcels.length);
        for (const parcel of created.parcels) {
          expect(parcel.box.code).not.toBe('auto');
          for (const q of parcel.placements) {
            expect(q.x + q.dx).toBeLessThanOrEqual(parcel.box.inner_mm.length_mm);
            expect(q.y + q.dy).toBeLessThanOrEqual(parcel.box.inner_mm.width_mm);
            expect(q.z + q.dz).toBeLessThanOrEqual(parcel.box.inner_mm.height_mm);
          }
        }
        // Bao bì vừa được chọn mà hết tồn thì lần sau hệ thống lấy cái khác, không báo hết thùng.
        const taken = created.parcels[0]?.box.code ?? '';
        stock.set(taken, 0);
        const again = await service.reconfigurePreview(groupId, { parcels: draftOf(created, 'auto') });
        expect(again.parcels.every((x) => x.boxCode !== taken)).toBe(true);
      });

      it('AOFP-881 — lót đáy: món xếp trong lòng thùng đã hạ đi độ dày lớp lót, vật tư lót vào danh sách vật tư + tiền + cân, ghi vào lịch sử', async () => {
        const wrap = { code: 'BUBBLE-WRAP', name: 'Xốp hơi', type: 'bubble_wrap' as const, unit: 'tấm', weight_g_per_unit: 12, price_vnd_per_unit: 700 };
        materialService.planningData.mockResolvedValue({ catalog: [wrap], rules: [] });
        const plan = await computed();
        const plain = await service.reconfigurePreview(groupId, { parcels: draftOf(plan, 'auto') });
        const drafts = draftOf(plan, 'auto').map((d) => ({ ...d, bottom_pad: { material_type: 'bubble_wrap' as const, layers: 2 } }));
        const created = await reconfigure(plan, drafts);
        for (const parcel of created.parcels) {
          // Có lót thì chỉ đi thùng carton; 2 lớp xốp hơi dày 10 mm.
          expect(parcel.box.kind).toBe('box');
          expect(parcel.bottom_pad).toMatchObject({ material_type: 'bubble_wrap', code: 'BUBBLE-WRAP', layers: 2, thickness_mm: 10 });
          for (const q of parcel.placements) expect(q.z + q.dz).toBeLessThanOrEqual(parcel.box.inner_mm.height_mm - 10);
          // Tỉ lệ lấp đầy tính trên thùng thật và gồm cả lớp lót: (hàng + lớp lót dày 10 mm) / lòng thùng.
          const { length_mm: l, width_mm: w, height_mm: h } = parcel.box.inner_mm;
          const goods = parcel.placements.reduce((sum, q) => sum + q.dx * q.dy * q.dz, 0);
          expect(parcel.fill_ratio).toBeCloseTo((goods + l * w * 10) / (l * w * h), 6);
          const line = parcel.materials.find((m) => m.code === 'BUBBLE-WRAP');
          expect(line?.quantity).toBeGreaterThanOrEqual(2);
          expect(parcel.materials_cost_vnd).toBe(parcel.materials.reduce((sum, m) => sum + m.cost_vnd, 0));
          expect(parcel.materials_weight_g).toBe(parcel.materials.reduce((sum, m) => sum + m.weight_g, 0));
        }
        expect(created.adjustments[0]?.detail).toContain('lót đáy 2 lớp Xốp hơi');
        // Không lót thì cùng kiện đó không có tiền / dòng vật tư lót.
        expect(plain.ok).toBe(true);
        // Kho chưa có vật tư loại được yêu cầu → báo rõ ở kiện, không lưu.
        const paper = await service.reconfigurePreview(groupId, { parcels: draftOf(created, 'auto').map((d) => ({ ...d, bottom_pad: { material_type: 'kraft_paper' as const, layers: 1 } })) });
        expect(paper.ok).toBe(false);
        expect(paper.parcels[0]).toMatchObject({ ok: false, code: PACKING_ERROR_CODES.PAD_UNAVAILABLE });
        expect(paper.parcels[0]?.message).toContain('kho chưa có vật tư giấy kraft');
      });

      it('AOFP-881 — người đóng tự chọn vật tư của kiện: thay danh sách luật tính, tiền và cân theo danh sách mới; bỏ vật tư luật yêu cầu chỉ bị nhắc; mã lạ thì báo ở kiện', async () => {
        const wrap = { code: 'BUBBLE-WRAP', name: 'Xốp hơi', type: 'bubble_wrap' as const, unit: 'tấm', weight_g_per_unit: 10, price_vnd_per_unit: 700 };
        const kraft = { code: 'KRAFT-PAPER', name: 'Giấy kraft', type: 'kraft_paper' as const, unit: 'tờ', weight_g_per_unit: 15, price_vnd_per_unit: 400 };
        // Luật: mỗi thùng 1 tấm xốp hơi.
        const rule = { material_type: 'bubble_wrap' as const, applies_to: 'any' as const, min_units: 1, basis: 'per_carton' as const, quantity: 1 };
        materialService.planningData.mockResolvedValue({ catalog: [wrap, kraft], rules: [rule] });
        const plan = await computed();
        const base = await service.reconfigurePreview(groupId, { parcels: draftOf(plan) });
        expect(base.parcels.every((x) => x.ok && x.warning === null)).toBe(true);
        expect(base.parcels[0]?.materials).toEqual([{ code: 'BUBBLE-WRAP', name: 'Xốp hơi', unit: 'tấm', quantity: 1, costVnd: 700 }]);

        // Đổi sang 2 tờ giấy kraft, bỏ xốp hơi: lưu được, kèm lời nhắc; tiền + cân vật tư theo danh sách mới.
        const chosen = draftOf(plan).map((d) => ({ ...d, materials: [{ code: 'KRAFT-PAPER', quantity: 2 }, { code: 'BUBBLE-WRAP', quantity: 0 }] }));
        const preview = await service.reconfigurePreview(groupId, { parcels: chosen });
        expect(preview.ok).toBe(true);
        expect(preview.parcels[0]?.warning).toContain('luật chọn vật tư yêu cầu Xốp hơi nhưng bạn đã bỏ');
        const created = await reconfigure(plan, chosen);
        for (const parcel of created.parcels) {
          expect(parcel.materials.map((m) => [m.code, m.quantity])).toEqual([['KRAFT-PAPER', 2]]);
          expect(parcel.materials_cost_vnd).toBe(800);
          expect(parcel.materials_weight_g).toBe(30);
          expect(parcel.materials_custom).toBe(true);
        }
        // Mã không có trong danh mục: báo ngay ở kiện, không lưu.
        const bad = await service.reconfigurePreview(groupId, { parcels: draftOf(created).map((d) => ({ ...d, materials: [{ code: 'KHONG-CO', quantity: 1 }] })) });
        expect(bad.ok).toBe(false);
        expect(bad.parcels[0]?.message).toContain('vật tư "KHONG-CO" không có trong danh mục');
      });

      it('AOFP-881 — lót dày làm thùng đang dùng không còn đủ cao: câu báo nói rõ lòng thùng còn cao bao nhiêu; danh sách món kèm thể tích + cạnh ngắn nhất', async () => {
        const pillow = { code: 'AIR-PILLOW', name: 'Gối hơi', type: 'air_pillow' as const, unit: 'cái', weight_g_per_unit: 3, price_vnd_per_unit: 250 };
        materialService.planningData.mockResolvedValue({ catalog: [pillow], rules: [] });
        const plan = await computed();
        // Giữ đúng thùng của kế hoạch (vốn vừa khít) rồi lót 3 lớp gối hơi = 60 mm.
        const boxed = draftOf(plan).filter((_, i) => plan.parcels[i]?.box.kind === 'box');
        const preview = await service.reconfigurePreview(groupId, { parcels: draftOf(plan).map((d, i) => (plan.parcels[i]?.box.kind === 'box' ? { ...d, bottom_pad: { material_type: 'air_pillow' as const, layers: 3 } } : d)) });
        const failed = preview.parcels.filter((x) => !x.ok);
        expect(boxed.length).toBeGreaterThan(0);
        expect(failed.length).toBeGreaterThan(0);
        for (const x of failed) {
          expect(x.code).toBe(PACKING_ERROR_CODES.BOX_DOES_NOT_FIT);
          expect(x.message).toMatch(/lót đáy dày 60 mm thì lòng thùng chỉ còn cao -?\d+ mm, không xếp vừa /);
        }
        const options = await service.reconfigureOptions(groupId);
        expect(options.items.length).toBeGreaterThan(0);
        expect(options.items.every((u) => u.volumeMm3 > 0 && u.shapesMm.length > 0 && u.shapesMm.every((d) => d.length === 3) && typeof u.mailerOk === 'boolean' && u.padCreditMm >= 0)).toBe(true);
      });

      it('AOFP-848 — xem thử: báo đúng kiện không vừa, các kiện khác vẫn có kết quả, và không ghi gì', async () => {
        const plan = await computed();
        const drafts = draftOf(plan);
        const shoes = drafts.find((d) => d.items.some((i) => i.item_key.startsWith('SHOE')));
        if (!shoes) throw new Error('fixture không có kiện giày');
        const index = drafts.indexOf(shoes);
        shoes.box_code = 'BOX-S';
        const preview = await service.reconfigurePreview(groupId, { parcels: drafts });
        expect(preview.ok).toBe(false);
        expect(preview.packagingCostVnd).toBeNull();
        expect(preview.parcels[index]).toMatchObject({ ok: false, auto: false, boxCode: 'BOX-S', fillRatio: null, packagingCostVnd: null });
        expect(preview.parcels[index]?.message).toContain(`Kiện ${String(index + 1)} (BOX-S)`);
        expect(preview.parcels[index]?.code).toBe(PACKING_ERROR_CODES.BOX_DOES_NOT_FIT);
        // Kiện xếp được trả kèm thứ tự đặt của bộ giải (đủ mọi món của kiện): chỗ bắt đầu hợp lệ khi tự chọn thứ tự.
        for (const [i, x] of preview.parcels.entries()) {
          if (!x.ok) continue;
          expect(x.code).toBeNull();
          expect(x.placing.map((q) => q.itemKey).sort()).toEqual((drafts[i]?.items ?? []).map((q) => q.item_key).sort());
        }
        expect(preview.parcels.filter((_, i) => i !== index).every((x) => x.ok && x.fillRatio !== null && x.packagingCostVnd !== null)).toBe(true);
        expect(planModel.docs).toHaveLength(1);
        expect(planModel.docs[0]?.is_active).toBe(true);

        // Để hệ thống chọn cho kiện giày: cả bản xem thử xếp được và có tổng tiền để so với kế hoạch đang có.
        shoes.box_code = 'auto';
        const fixed = await service.reconfigurePreview(groupId, { parcels: drafts });
        expect(fixed.ok).toBe(true);
        expect(fixed.parcels[index]).toMatchObject({ ok: true, auto: true });
        expect(fixed.parcels[index]?.boxCode).not.toBe('BOX-S');
        expect(fixed.packagingCostVnd).toBe(fixed.parcels.reduce((sum, x) => sum + (x.packagingCostVnd ?? 0), 0));
        expect(fixed.currentPackagingCostVnd).toBeGreaterThanOrEqual(0);
        expect(planModel.docs).toHaveLength(1);
      });
    });
  });

  describe('C6 (14/10/2026) — phương án thùng xếp vừa từng kiện (chỉ đọc)', () => {
    it('mỗi kiện liệt kê các thùng xếp vừa (cùng solver với đổi thùng), có cân ước tính + giá thùng + tồn; không ghi gì', async () => {
      const plan = await computed();
      const options = await service.boxOptionsForGroup(groupId);
      expect(options).toHaveLength(plan.parcels.length);
      const first = options[0];
      expect(first?.current.boxCode).toBe(plan.parcels[0]?.box.code);
      expect(first?.options.length).toBeGreaterThan(0);
      for (const o of first?.options ?? []) {
        expect(o.estimatedWeightG).toBeGreaterThan(0);
        expect(o.available).toBeGreaterThanOrEqual(0);
      }
      // Kiện giày không vừa thùng S (xem test đổi thùng) → S không có trong phương án của kiện đó.
      const shoesNo = plan.parcels.find((p) => p.platform_order_id === 'DEMO-2')?.parcel_no;
      const shoes = options.find((o) => o.parcelNo === shoesNo);
      expect(shoes?.options.map((o) => o.boxCode)).not.toContain('BOX-S');
      expect((await service.requireActivePlan(groupId)).version).toBe(plan.version); // chỉ đọc
    });
  });

  describe('chỉnh tay', () => {
    it('đổi thùng: xếp lại vào thùng mới, ghi lịch sử, nhãn đơn thành heuristic, version tăng', async () => {
      const plan = await computed();
      const target = plan.parcels[0];
      if (!target) throw new Error('thiếu kiện');
      const updated = await service.changeBox(
        groupId,
        target.parcel_no,
        { box_code: 'BOX-L', reason: 'RECOMMENDED_BOX_NOT_IN_STOCK', expected_version: plan.version },
        userId,
      );
      expect(updated.parcels[0]?.box.code).toBe('BOX-L');
      expect(updated.version).toBe(plan.version + 1);
      expect(updated.adjustments).toHaveLength(1);
      const order = updated.orders.find((o) => o.order_id.equals(target.order_id));
      expect(order?.proof).toBe('heuristic');
    });

    it('AOFP-310 — đổi thùng xoá gợi ý cỡ thùng cũ: kiện mới không có fill_hint, giải thích bỏ câu lấp đầy cũ', async () => {
      const plan = await computed();
      const target = plan.parcels[0];
      if (!target) throw new Error('thiếu kiện');
      const before = plan.orders.find((o) => o.order_id.equals(target.order_id));
      expect(before?.explanation.some(isFillNote)).toBe(true); // ca mẫu có kiện đầy < 80%
      const updated = await service.changeBox(
        groupId,
        target.parcel_no,
        { box_code: 'BOX-L', reason: 'RECOMMENDED_BOX_NOT_IN_STOCK', expected_version: plan.version },
        userId,
      );
      expect(updated.parcels[0]?.fill_hint ?? null).toBeNull();
      const order = updated.orders.find((o) => o.order_id.equals(target.order_id));
      expect(order?.explanation.some(isFillNote)).toBe(false);
      expect(order?.explanation.at(-1)).toContain('Đã chỉnh tay');
    });

    it('05/11/2026 — đổi thùng tính lại bảng so sánh của kiện đó: dòng được chọn là thùng mới', async () => {
      const plan = await computed();
      const target = plan.parcels[0];
      if (!target) throw new Error('thiếu kiện');
      const updated = await service.changeBox(
        groupId,
        target.parcel_no,
        { box_code: 'BOX-L', reason: 'RECOMMENDED_BOX_NOT_IN_STOCK', expected_version: plan.version },
        userId,
      );
      const comparison = updated.parcels[0]?.box_comparison;
      expect(comparison?.rows.find((r) => r.is_chosen)?.box_code).toBe('BOX-L');
      for (const p of updated.parcels) expect(p.box_comparison).not.toBeNull();
    });

    it('12/12/2026 — kiện quần áo đổi sang túi niêm phong; kiện hàng cứng thì bị chặn', async () => {
      const bag = { code: 'MAILER-40X50', name: 'Túi 40×50', width_mm: 400, length_mm: 500, tare_g: 10, max_load_g: 5000, price_vnd: 900 };
      boxService.listActiveMailerSpecs.mockResolvedValue([bag]);
      stock.set(bag.code, 20);
      allocations = [
        { order_id: new Types.ObjectId().toString(), platform_order_id: 'DEMO-1', items: [tee(1)] },
        { order_id: new Types.ObjectId().toString(), platform_order_id: 'DEMO-2', items: [shoebox(2)] },
      ];
      const plan = await computed();
      const clothes = plan.parcels.find((p) => p.platform_order_id === 'DEMO-1');
      const shoes = plan.parcels.find((p) => p.platform_order_id === 'DEMO-2');
      if (!clothes || !shoes) throw new Error('thiếu kiện');
      const updated = await service.changeBox(
        groupId,
        clothes.parcel_no,
        { box_code: bag.code, reason: 'RECOMMENDED_BOX_NOT_IN_STOCK', expected_version: plan.version },
        userId,
      );
      const changed = updated.parcels.find((p) => p.parcel_no === clothes.parcel_no);
      expect(changed?.box.code).toBe(bag.code);
      expect(changed?.box.kind).toBe('mailer');
      await expect(
        service.changeBox(
          groupId,
          shoes.parcel_no,
          { box_code: bag.code, reason: 'OTHER', note: 'thử', expected_version: updated.version },
          userId,
        ),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.BOX_DOES_NOT_FIT });
    });

    it('12/12/2026 — kiện túi: tách món ra kiện mới thì kiện mới là túi, chuyển lại vào kiện túi được', async () => {
      const bag = { code: 'MAILER-40X50', name: 'Túi 40×50', width_mm: 400, length_mm: 500, tare_g: 10, max_load_g: 5000, price_vnd: 900 };
      boxService.listActiveMailerSpecs.mockResolvedValue([bag]);
      stock.set(bag.code, 20);
      allocations = [{ order_id: new Types.ObjectId().toString(), platform_order_id: 'DEMO-1', items: [tee(2)] }];
      const plan = await computed();
      const [only] = plan.parcels;
      expect(plan.parcels).toHaveLength(1);
      expect(only?.box.kind).toBe('mailer');
      const key = only?.placements[0]?.item_key;
      if (!only || !key) throw new Error('thiếu dữ liệu');

      const split = await service.moveItem(groupId, only.parcel_no, { item_key: key, reason: 'OTHER', note: 'tách thử', expected_version: plan.version }, userId);
      expect(split.parcels.map((p) => p.box.kind)).toEqual(['mailer', 'mailer']);

      const back = split.parcels.find((p) => p.placements.some((q) => q.item_key === key));
      const home = split.parcels.find((p) => p !== back);
      if (!back || !home) throw new Error('thiếu kiện');
      const merged = await service.moveItem(
        groupId,
        back.parcel_no,
        { item_key: key, to_parcel_no: home.parcel_no, reason: 'OTHER', note: 'gộp lại', expected_version: split.version },
        userId,
      );
      expect(merged.parcels).toHaveLength(1);
      expect(merged.parcels[0]?.box.kind).toBe('mailer');
      expect(merged.parcels[0]?.placements).toHaveLength(2);
    });

    it('đổi sang thùng không vừa → PACKING_BOX_DOES_NOT_FIT', async () => {
      const plan = await computed();
      const shoes = plan.parcels.find((p) => p.platform_order_id === 'DEMO-2');
      if (!shoes) throw new Error('thiếu kiện giày');
      await expect(
        service.changeBox(
          groupId,
          shoes.parcel_no,
          { box_code: 'BOX-S', reason: 'OTHER', note: 'thử', expected_version: plan.version },
          userId,
        ),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.BOX_DOES_NOT_FIT });
    });

    it('lý do "Khác" không ghi chú → PACKING_NOTE_REQUIRED', async () => {
      const plan = await computed();
      await expect(
        service.changeBox(groupId, 1, { box_code: 'BOX-L', reason: 'OTHER', expected_version: plan.version }, userId),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.NOTE_REQUIRED });
    });

    it('tách 1 món ra kiện mới: thêm 1 kiện, mọi món vẫn có đúng 1 chỗ', async () => {
      const plan = await computed();
      const first = plan.parcels[0];
      const key = first?.placements[0]?.item_key;
      if (!first || !key) throw new Error('thiếu dữ liệu');
      const updated = await service.moveItem(
        groupId,
        first.parcel_no,
        { item_key: key, reason: 'PRODUCT_MORE_FRAGILE_THAN_EXPECTED', expected_version: plan.version },
        userId,
      );
      expect(updated.parcels.length).toBe(plan.parcels.length + 1);
      const keys = updated.parcels.flatMap((p) => p.placements.map((q) => q.item_key));
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys.sort()).toEqual(plan.parcels.flatMap((p) => p.placements.map((q) => q.item_key)).sort());
      expect(updated.parcels.map((p) => p.parcel_no)).toEqual(updated.parcels.map((_, i) => i + 1));
    });

    it('không cho chuyển món sang kiện của đơn khác', async () => {
      const plan = await computed();
      const a = plan.parcels.find((p) => p.platform_order_id === 'DEMO-1');
      const b = plan.parcels.find((p) => p.platform_order_id === 'DEMO-2');
      const key = a?.placements[0]?.item_key;
      if (!a || !b || !key) throw new Error('thiếu dữ liệu');
      await expect(
        service.moveItem(
          groupId,
          a.parcel_no,
          { item_key: key, to_parcel_no: b.parcel_no, reason: 'OTHER', note: 'x', expected_version: plan.version },
          userId,
        ),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.MOVE_ACROSS_ORDERS });
    });

    it('không chỉnh tay được sau khi đã duyệt', async () => {
      const plan = await computed();
      const approved = await service.approve(groupId, plan.version, userId);
      await expect(
        service.changeBox(
          groupId,
          1,
          { box_code: 'BOX-L', reason: 'OTHER', note: 'x', expected_version: approved.version },
          userId,
        ),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.WRONG_PLAN_STATUS });
    });
  });

  describe('cài đặt khi tính + duyệt', () => {
    it('chụp đệm dễ vỡ vào kế hoạch; đánh dấu kiện có hàng dễ vỡ', async () => {
      settings = { ...settings, fragileCushionMm: 8 };
      allocations = [{ order_id: new Types.ObjectId().toString(), platform_order_id: 'F-1', items: [sunglasses(1)] }];
      const plan = await computed();
      expect(plan.solver.options.fragile_cushion_mm).toBe(8);
      expect(plan.parcels.every((p) => p.has_fragile)).toBe(true);
    });

    it('vượt số kiện tối đa → duyệt phải có override_reason', async () => {
      settings = { ...settings, maxParcelsPerOrder: 1 };
      allocations = [{ order_id: new Types.ObjectId().toString(), platform_order_id: 'BIG', items: [shoebox(6)] }];
      const plan = await computed();
      expect(plan.parcels.length).toBeGreaterThan(1);
      expect(plan.orders[0]?.over_parcel_limit).toBe(true);
      await expect(service.approve(groupId, plan.version, userId)).rejects.toMatchObject({
        errorCode: PACKING_ERROR_CODES.PARCEL_LIMIT_EXCEEDED,
      });
      const approved = await service.approve(groupId, plan.version, userId, 'Khách đặt sỉ, chấp nhận nhiều kiện');
      expect(approved.status).toBe('packing');
      expect(approved.approve_override_reason).toBe('Khách đặt sỉ, chấp nhận nhiều kiện');
    });
  });

  describe('phiên đóng gói (quét + niêm phong)', () => {
    const other = new Types.ObjectId().toString();

    async function approvedPlan(): Promise<PackingPlanDocument> {
      const plan = await computed();
      return service.approve(groupId, plan.version, userId);
    }

    /** Quét đủ mọi món của 1 kiện. */
    async function scanAll(parcelNo: number): Promise<PackingPlanDocument> {
      let plan = await service.requireActivePlan(groupId);
      const parcel = plan.parcels.find((p) => p.parcel_no === parcelNo);
      if (!parcel) throw new Error('thiếu kiện');
      for (const q of parcel.placements) {
        plan = (await session.scan(groupId, parcelNo, { code: q.sku.toLowerCase(), scan_method: 'barcode' }, userId)).plan;
      }
      return plan;
    }

    const weightOf = (plan: PackingPlanDocument, parcelNo: number, factor = 1): number =>
      ((plan.parcels.find((p) => p.parcel_no === parcelNo)?.estimated_weight_g ?? 0) / 1000) * factor;

    it('quét ngay sau approve giữ nguyên người + giờ bắt đầu, không cần gọi start', async () => {
      const plan = await approvedPlan();
      const sku = plan.parcels[0]?.placements[0]?.sku ?? '';
      const { plan: after, scan } = await session.scan(groupId, 1, { code: sku, scan_method: 'barcode' }, other);
      expect(after.status).toBe('packing');
      expect(String(after.packing_started_by)).toBe(userId);
      expect(after.packing_started_at).toEqual(plan.packing_started_at);
      expect(after.activity).toEqual(plan.activity);
      expect(scan.itemKeys).toHaveLength(1);
      expect(scan.duplicate).toBe(false);
    });

    it('start sau approve không đổi version, người, giờ hoặc hoạt động', async () => {
      const plan = await approvedPlan();
      const after = await session.start(groupId, plan.version - 1, other);
      expect(after.version).toBe(plan.version);
      expect(after.packing_started_by).toEqual(plan.packing_started_by);
      expect(after.packing_started_at).toEqual(plan.packing_started_at);
      expect(after.activity).toEqual(plan.activity);
    });

    it.each(['start', 'scan'] as const)('kế hoạch approved cũ vẫn bắt đầu được bằng %s', async (action) => {
      const plan = await approvedPlan();
      await planModel.updateOne(
        { _id: plan._id },
        { $set: { status: 'approved', packing_started_by: null, packing_started_at: null, activity: [] } },
      );
      const after = action === 'start'
        ? await session.start(groupId, plan.version, other)
        : (await session.scan(groupId, 1, { code: plan.parcels[0]?.placements[0]?.sku ?? '', scan_method: 'barcode' }, other)).plan;
      expect(after.status).toBe('packing');
      expect(String(after.packing_started_by)).toBe(other);
      expect(after.packing_started_at).toEqual(expect.any(Date));
      expect(after.version).toBe(plan.version + 1);
    });

    it('01/12/2026 — "đủ cả kiện": ghi bypass + nhật ký, niêm phong được; bắt buộc quét thì chặn', async () => {
      const plan = await approvedPlan();
      settings = { ...settings, requireScan: true };
      await expect(session.confirmParcel(groupId, 1, plan.version, userId)).rejects.toMatchObject({
        errorCode: PACKING_ERROR_CODES.SCAN_REQUIRED,
      });
      settings = { ...settings, requireScan: false };
      const after = await session.confirmParcel(groupId, 1, plan.version, userId);
      const parcel = after.parcels.find((p) => p.parcel_no === 1);
      expect(parcel?.scans).toHaveLength(parcel?.placements.length ?? -1);
      expect(parcel?.scans.every((x) => x.method === 'bypass')).toBe(true);
      expect(after.activity.at(-1)).toMatchObject({ kind: 'confirm_all', parcel_no: 1 });
      // Chỉ kiện được xác nhận; kiện khác giữ nguyên.
      expect(after.parcels.filter((p) => p.parcel_no !== 1).every((p) => p.scans.length === 0)).toBe(true);
      await expect(session.confirmParcel(groupId, 1, plan.version, userId)).rejects.toBeDefined();
    });

    it('quét sai kiện → chỉ ra kiện đúng; mã lạ → không thuộc kế hoạch; quét thừa → bị chặn', async () => {
      const plan = await approvedPlan();
      const shoeParcel = plan.parcels.find((p) => p.placements.some((q) => q.sku === 'SHOE'));
      const otherParcel = plan.parcels.find((p) => !p.placements.some((q) => q.sku === 'SHOE'));
      if (!shoeParcel || !otherParcel) throw new Error('thiếu kiện');
      await expect(
        session.scan(groupId, otherParcel.parcel_no, { code: 'SHOE', scan_method: 'barcode' }, userId),
      ).rejects.toMatchObject({
        errorCode: PACKING_ERROR_CODES.SCAN_WRONG_PARCEL,
        details: { belongsToParcels: expect.arrayContaining([shoeParcel.parcel_no]) as unknown },
      });
      await expect(
        session.scan(groupId, 1, { code: 'KHONG-CO', scan_method: 'manual' }, userId),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.SCAN_NOT_IN_PLAN });
      const shoes = shoeParcel.placements.filter((q) => q.sku === 'SHOE').length;
      await expect(
        session.scan(groupId, shoeParcel.parcel_no, { code: 'SHOE', quantity: shoes + 1, scan_method: 'barcode' }, userId),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.SCAN_OVER });
    });

    it('gửi lại cùng client_event_id không đếm 2 lần', async () => {
      const plan = await approvedPlan();
      const sku = plan.parcels[0]?.placements[0]?.sku ?? '';
      const dto = { code: sku, scan_method: 'barcode' as const, client_event_id: 'ev-1' };
      await session.scan(groupId, 1, dto, userId);
      const again = await session.scan(groupId, 1, dto, userId);
      expect(again.scan.duplicate).toBe(true);
      expect(again.plan.parcels[0]?.scans).toHaveLength(1);
    });

    describe('AOFP-474 — phiếu đơn hàng trước khi niêm phong', () => {
      beforeEach(() => {
        autoSlip = false;
      });

      it('chưa in phiếu → niêm phong bị chặn, không trừ thùng; in phiếu kiện đó → ghi người + giờ, niêm phong được', async () => {
        let plan = await approvedPlan();
        const no = plan.parcels[0]?.parcel_no ?? 1;
        plan = await scanAll(no);
        await expect(
          session.seal(groupId, no, { weight_kg: weightOf(plan, no), expected_version: plan.version }, userId),
        ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.SLIP_NOT_PRINTED, details: { parcelNos: [no] } });
        expect(boxService.consumeForPack).not.toHaveBeenCalled();

        plan = await session.markSlipsPrinted(groupId, { expected_version: plan.version, parcel_no: no }, userId);
        const printed = plan.parcels.find((p) => p.parcel_no === no);
        expect(printed?.slip_printed_at).toBeInstanceOf(Date);
        expect(String(printed?.slip_printed_by)).toBe(userId);
        // Chỉ kiện vừa in — kiện khác vẫn chưa.
        expect(plan.parcels.filter((p) => p.parcel_no !== no).every((p) => !p.slip_printed_at)).toBe(true);

        const result = await session.seal(groupId, no, { weight_kg: weightOf(plan, no), expected_version: plan.version }, userId);
        expect(result.plan.parcels.find((p) => p.parcel_no === no)?.status).toBe('sealed');
      });

      it('đóng nhanh cũng bị chặn; in không chọn kiện = mọi kiện chờ niêm phong → đóng nhanh được', async () => {
        allocations = [{ order_id: new Types.ObjectId().toString(), platform_order_id: 'DEMO-1', items: [tee(2), jean(1), shoebox(2)] }];
        let plan = await approvedPlan();
        const weights = plan.parcels.map((p) => ({ parcel_no: p.parcel_no, weight_kg: weightOf(plan, p.parcel_no) }));
        await expect(session.quickPack(groupId, { parcels: weights, expected_version: plan.version }, userId)).rejects.toMatchObject({
          errorCode: PACKING_ERROR_CODES.SLIP_NOT_PRINTED,
        });
        plan = await session.markSlipsPrinted(groupId, { expected_version: plan.version }, userId);
        expect(plan.parcels.every((p) => p.slip_printed_at instanceof Date)).toBe(true);
        const result = await session.quickPack(groupId, { parcels: weights, expected_version: plan.version }, userId);
        expect(result.completed).toBe(true);
      });

      it('in phiếu kiện đã niêm phong → PARCEL_WRONG_STATUS; mở ra đóng lại vẫn giữ lần in (phiếu còn trong thùng)', async () => {
        let plan = await approvedPlan();
        const no = plan.parcels[0]?.parcel_no ?? 1;
        plan = await scanAll(no);
        plan = await session.markSlipsPrinted(groupId, { expected_version: plan.version, parcel_no: no }, userId);
        plan = (await session.seal(groupId, no, { weight_kg: weightOf(plan, no), expected_version: plan.version }, userId)).plan;
        await expect(
          session.markSlipsPrinted(groupId, { expected_version: plan.version, parcel_no: no }, userId),
        ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.PARCEL_WRONG_STATUS });
        plan = (
          await session.unseal(
            groupId,
            no,
            { expected_version: plan.version, reason: 'OTHER', note: 'kiểm lại', box_condition: 'reusable' } as never,
            userId,
            UserRole.ADMIN,
          )
        ).plan;
        expect(plan.parcels.find((p) => p.parcel_no === no)?.slip_printed_at).toBeInstanceOf(Date);
      });
    });

    it('12/12/2026 — niêm phong khi chưa quét: bắt buộc quét thì chặn, không thì ghi bypass món còn lại', async () => {
      const plan = await approvedPlan();
      settings = { ...settings, requireScan: true };
      await expect(
        session.seal(groupId, 1, { weight_kg: weightOf(plan, 1), expected_version: plan.version }, userId),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.PARCEL_NOT_FULLY_SCANNED });
      settings = { ...settings, requireScan: false };
      const after = (await session.seal(groupId, 1, { weight_kg: weightOf(plan, 1), expected_version: plan.version }, userId)).plan;
      const parcel = after.parcels.find((p) => p.parcel_no === 1);
      expect(parcel?.status).toBe('sealed');
      expect(parcel?.scans).toHaveLength(parcel?.placements.length ?? -1);
      expect(parcel?.scans.every((x) => x.method === 'bypass')).toBe(true);
    });

    it('quét đủ + niêm phong từng kiện → kiện cuối chuyển cả nhóm packed, chế độ "scan", trừ thùng từng kiện', async () => {
      let plan = await approvedPlan();
      const nos = plan.parcels.map((p) => p.parcel_no);
      let completed = false;
      for (const no of nos) {
        plan = await scanAll(no);
        const result = await session.seal(groupId, no, { weight_kg: weightOf(plan, no), expected_version: plan.version }, userId);
        plan = result.plan;
        completed = result.completed;
      }
      expect(completed).toBe(true);
      expect(plan.status).toBe('packed');
      expect(plan.pack_mode).toBe('scan');
      expect(group.fulfillment_status).toBe(GroupFulfillmentStatus.PACKED);
      expect(boxService.consumeForPack).toHaveBeenCalledTimes(nos.length);
    });

    it('lệch cân → kiện bị giữ; người niêm phong không tự chấp nhận được; người khác chấp nhận → hoàn tất', async () => {
      let plan = await approvedPlan();
      const nos = plan.parcels.map((p) => p.parcel_no);
      for (const [i, no] of nos.entries()) {
        plan = await scanAll(no);
        plan = (
          await session.seal(groupId, no, { weight_kg: weightOf(plan, no, i === 0 ? 2 : 1), expected_version: plan.version }, userId)
        ).plan;
      }
      const first = nos[0] ?? 1;
      expect(plan.status).toBe('packing');
      expect(plan.parcels.find((p) => p.parcel_no === first)?.status).toBe('held');
      expect(group.fulfillment_status).toBe(GroupFulfillmentStatus.APPROVED_FOR_PACKING);
      await expect(
        session.review(groupId, first, { action: 'accept', reason: 'SCALE_ERROR', expected_version: plan.version }, userId),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.SELF_REVIEW_FORBIDDEN });
      // AOFP-331 AC3 — cân lại cũng không tự làm được (trước đây nhập số khớp ước tính là gỡ được kiện).
      await expect(
        session.review(groupId, first, { action: 'reweigh', reason: 'SCALE_ERROR', weight_kg: weightOf(plan, first), expected_version: plan.version }, userId),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.SELF_REVIEW_FORBIDDEN, status: 403 });
      const done = await session.review(
        groupId,
        first,
        { action: 'accept', reason: 'MATERIALS_HEAVIER', expected_version: plan.version },
        other,
      );
      expect(done.completed).toBe(true);
      expect(done.plan.status).toBe('packed');
    });

    it('AOFP-338 F-46: kiện không có cân ước tính → bị giữ chờ người khác xem, không tự qua', async () => {
      let plan = await approvedPlan();
      const doc = planModel.docs[0];
      const target = (doc?.parcels as Record<string, unknown>[] | undefined)?.[0];
      if (!doc || !target) throw new Error('thiếu kiện');
      target.estimated_weight_g = 0;
      const no = target.parcel_no as number;
      plan = await scanAll(no);
      plan = (await session.seal(groupId, no, { weight_kg: 1.2, expected_version: plan.version }, userId)).plan;
      expect(plan.parcels.find((p) => p.parcel_no === no)?.status).toBe('held');
    });

    it('mở kiện ra đóng lại không trừ thùng lần 2', async () => {
      let plan = await approvedPlan();
      const [no] = plan.parcels.map((p) => p.parcel_no);
      if (no === undefined) throw new Error('thiếu kiện');
      plan = await scanAll(no);
      plan = (await session.seal(groupId, no, { weight_kg: weightOf(plan, no, 3), expected_version: plan.version }, userId)).plan;
      plan = (
        await session.review(groupId, no, { action: 'reopen', reason: 'WRONG_ITEM_INSIDE', expected_version: plan.version }, other)
      ).plan;
      expect(plan.parcels.find((p) => p.parcel_no === no)?.status).toBe('pending');
      plan = (await session.seal(groupId, no, { weight_kg: weightOf(plan, no), expected_version: plan.version }, userId)).plan;
      expect(plan.parcels.find((p) => p.parcel_no === no)?.status).toBe('sealed');
      const consumedParcels = boxService.consumeForPack.mock.calls.flatMap(
        (c) => (c as unknown as [unknown, { parcelNo: number }[]])[1],
      );
      expect(consumedParcels.filter((c) => c.parcelNo === no)).toHaveLength(1);
    });

    describe('túi zip trừ lúc niêm phong (08/10/2026)', () => {
      /** Gắn túi ZIP-M cho mọi SKU trong kế hoạch (hồ sơ SKU đã chụp vào item_profiles). */
      function bagEverything(): void {
        const stored = planModel.docs[0] as unknown as { parcels: { placements: { sku: string }[] }[]; item_profiles: unknown[] };
        const skus = new Set(stored.parcels.flatMap((p) => p.placements.map((q) => q.sku)));
        stored.item_profiles = [...skus].map((sku) => ({ sku, product_category: null, zip_bag_code: 'ZIP-M', zip_bag_folded: false }));
      }

      it('mỗi món có túi = 1 túi, gom theo kiện + mã túi; chỉ trừ ở lần niêm phong đầu', async () => {
        let plan = await approvedPlan();
        bagEverything();
        const parcel = plan.parcels[0];
        if (!parcel) throw new Error('thiếu kiện');
        plan = await scanAll(parcel.parcel_no);
        plan = (await session.seal(groupId, parcel.parcel_no, { weight_kg: weightOf(plan, parcel.parcel_no), expected_version: plan.version }, userId)).plan;
        expect(bagService.consumeForParcels).toHaveBeenCalledTimes(1);
        const needs = (bagService.consumeForParcels.mock.calls[0] as unknown as [unknown, { code: string; quantity: number; parcelNo: number }[]])[1];
        expect(needs).toEqual([{ code: 'ZIP-M', quantity: parcel.placements.length, parcelNo: parcel.parcel_no }]);

        // mở ra đóng lại bằng thùng cũ (reusable) → không trừ túi lần 2
        plan = (
          await session.unseal(groupId, parcel.parcel_no, { expected_version: plan.version, reason: 'OTHER', note: 'x', box_condition: 'reusable' } as never, userId, UserRole.ADMIN)
        ).plan;
        plan = (await session.seal(groupId, parcel.parcel_no, { weight_kg: weightOf(plan, parcel.parcel_no), expected_version: plan.version }, userId)).plan;
        expect(bagService.consumeForParcels).toHaveBeenCalledTimes(1);
      });

      it('thiếu túi không chặn niêm phong: phần thiếu ghi vào materials_shortfall của kiện + báo Admin/Store Owner', async () => {
        let plan = await approvedPlan();
        bagEverything();
        const parcel = plan.parcels[0];
        if (!parcel) throw new Error('thiếu kiện');
        bagService.consumeForParcels.mockResolvedValueOnce({
          consumed: [],
          shortfalls: [{ parcelNo: parcel.parcel_no, code: 'ZIP-M', missing: 2 }],
          costs: [{ parcelNo: parcel.parcel_no, code: 'ZIP-M', name: 'Túi M', quantity: 2, costVnd: 1_600 }],
        });
        plan = await scanAll(parcel.parcel_no);
        plan = (await session.seal(groupId, parcel.parcel_no, { weight_kg: weightOf(plan, parcel.parcel_no), expected_version: plan.version }, userId)).plan;
        const sealed = plan.parcels.find((p) => p.parcel_no === parcel.parcel_no);
        expect(sealed?.status).toBe('sealed');
        expect(sealed?.materials_shortfall).toEqual([{ code: 'ZIP-M', missing: 2 }]);
        expect(sealed?.zip_bags).toEqual([{ code: 'ZIP-M', name: 'Túi M', quantity: 2, cost_vnd: 1_600 }]);
        expect(
          notificationsService.notify.mock.calls.some((c) => ((c as unknown[])[0] as { title: string }).title.includes('Thiếu vật tư ZIP-M')),
        ).toBe(true);
      });

      it('kho không có hồ sơ túi (item_profiles không có zip_bag_code) → không gọi trừ túi', async () => {
        let plan = await approvedPlan();
        const parcel = plan.parcels[0];
        if (!parcel) throw new Error('thiếu kiện');
        plan = await scanAll(parcel.parcel_no);
        await session.seal(groupId, parcel.parcel_no, { weight_kg: weightOf(plan, parcel.parcel_no), expected_version: plan.version }, userId);
        expect(bagService.consumeForParcels).not.toHaveBeenCalled();
      });
    });

    describe('hoàn tác niêm phong (08/10/2026)', () => {
      const STAFF = UserRole.WAREHOUSE_STAFF;
      const ADMIN = UserRole.ADMIN;
      const OWNER = UserRole.STORE_OWNER;
      const unsealDto = (version: number, extra: Record<string, unknown> = {}): never =>
        ({ expected_version: version, reason: 'BOX_TOO_TIGHT', box_condition: 'reusable', ...extra }) as never;

      async function sealOne(no: number): Promise<PackingPlanDocument> {
        let plan = await scanAll(no);
        plan = (await session.seal(groupId, no, { weight_kg: weightOf(plan, no), expected_version: plan.version }, userId)).plan;
        return plan;
      }

      async function sealEverything(): Promise<PackingPlanDocument> {
        let plan = await approvedPlan();
        for (const no of plan.parcels.map((p) => p.parcel_no)) plan = await sealOne(no);
        return plan;
      }

      const consumedFor = (no: number): number =>
        boxService.consumeForPack.mock.calls
          .flatMap((c) => (c as unknown as [unknown, { parcelNo: number }[]])[1])
          .filter((c) => c.parcelNo === no).length;

      it('đang đóng, thùng còn tốt: kiện về pending, giữ box_consumed → niêm phong lại KHÔNG trừ thùng lần 2', async () => {
        await approvedPlan();
        let plan = await sealOne(1);
        const { plan: after, wasPacked } = await unsealParcel(1, unsealDto(plan.version), STAFF);
        plan = after;
        expect(wasPacked).toBe(false);
        const parcel = plan.parcels.find((p) => p.parcel_no === 1);
        expect(parcel?.status).toBe('pending');
        expect(parcel?.box_consumed).toBe(true);
        expect(parcel?.actual_weight_kg).toBeNull();
        expect(plan.adjustments.at(-1)).toMatchObject({ kind: 'unseal', old_box_outcome: 'unused', waste_cost_vnd: 0 });
        expect(plan.activity.at(-1)).toMatchObject({ kind: 'unseal', parcel_no: 1 });
        plan = (await session.seal(groupId, 1, { weight_kg: weightOf(plan, 1), expected_version: plan.version }, userId)).plan;
        expect(plan.parcels.find((p) => p.parcel_no === 1)?.status).toBe('sealed');
        expect(consumedFor(1)).toBe(1);
      });

      it('thùng hỏng: box_consumed về false → niêm phong lại trừ thùng MỚI; ghi hao hụt theo giá thùng', async () => {
        await approvedPlan();
        let plan = await sealOne(1);
        const price = plan.parcels.find((p) => p.parcel_no === 1)?.box.price_vnd ?? 0;
        plan = (await unsealParcel(1, unsealDto(plan.version, { box_condition: 'damaged', rescan: true }), STAFF)).plan;
        const parcel = plan.parcels.find((p) => p.parcel_no === 1);
        expect(parcel?.box_consumed).toBe(false);
        expect(parcel?.scans).toHaveLength(0); // rescan: true
        expect(plan.adjustments.at(-1)).toMatchObject({ old_box_outcome: 'damaged', waste_cost_vnd: price });
        plan = await sealOne(1);
        expect(consumedFor(1)).toBe(2);
      });

      it('nhóm đã packed: nhân viên bị chặn (403); Admin/Store Owner hoàn tác → plan packing, nhóm approved_for_packing, đóng lại thì packed', async () => {
        let plan = await sealEverything();
        expect(plan.status).toBe('packed');
        await expect(unsealParcel(1, unsealDto(plan.version), STAFF)).rejects.toMatchObject({
          errorCode: PACKING_ERROR_CODES.UNSEAL_NOT_ALLOWED,
        });
        for (const role of [ADMIN, OWNER]) {
          const probe = await unsealParcel(1, unsealDto(plan.version), role);
          expect(probe.wasPacked).toBe(true);
          expect(probe.plan.status).toBe('packing');
          expect(probe.plan.packed_at).toBeNull();
          expect(group.fulfillment_status).toBe(GroupFulfillmentStatus.APPROVED_FOR_PACKING);
          plan = (
            await session.seal(groupId, 1, { weight_kg: weightOf(probe.plan, 1), expected_version: probe.plan.version }, userId)
          ).plan;
          expect(plan.status).toBe('packed');
          expect(group.fulfillment_status).toBe(GroupFulfillmentStatus.PACKED);
        }
      });

      it('đã giao (nhóm shipped) → không hoàn tác; kiện chưa niêm phong → PARCEL_WRONG_STATUS; OTHER cần ghi chú', async () => {
        let plan = await sealEverything();
        await expect(unsealParcel(1, unsealDto(plan.version, { reason: 'OTHER' }), ADMIN)).rejects.toMatchObject({
          errorCode: PACKING_ERROR_CODES.NOTE_REQUIRED,
        });
        group = { ...group, fulfillment_status: GroupFulfillmentStatus.SHIPPED };
        await expect(unsealParcel(1, unsealDto(plan.version), ADMIN)).rejects.toMatchObject({
          errorCode: PACKING_ERROR_CODES.WRONG_PLAN_STATUS,
        });
        group = { ...group, fulfillment_status: GroupFulfillmentStatus.PACKED };
        const probe = await unsealParcel(1, unsealDto(plan.version), ADMIN);
        plan = probe.plan;
        await expect(unsealParcel(1, unsealDto(plan.version), ADMIN)).rejects.toMatchObject({
          errorCode: PACKING_ERROR_CODES.PARCEL_WRONG_STATUS,
        });
      });

      function unsealParcel(no: number, dto: never, role: UserRole): ReturnType<PackingSessionService['unseal']> {
        return session.unseal(groupId, no, dto, userId, role);
      }

      describe('13/11/2026 — ảnh bằng chứng lúc niêm phong', () => {
        const PHOTO_A = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/a.jpg';
        const PHOTO_B = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/b.jpg';

        it('tắt bắt buộc: niêm phong không ảnh được, kiện không có trường ảnh', async () => {
          await approvedPlan();
          const plan = await sealOne(1);
          const parcel = plan.parcels.find((p) => p.parcel_no === 1);
          expect(parcel?.status).toBe('sealed');
          expect(toPlanResponse(plan).parcels.find((p) => p.parcelNo === 1)?.sealPhotoUrls).toEqual([]);
        });

        it('bật bắt buộc: thiếu ảnh → 409, kiện vẫn pending, không trừ thùng; có ảnh → lưu đúng URL', async () => {
          settings = { ...settings, requireSealPhoto: true };
          await approvedPlan();
          let plan = await scanAll(1);
          await expect(
            session.seal(groupId, 1, { weight_kg: weightOf(plan, 1), expected_version: plan.version }, userId),
          ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.SEAL_PHOTO_REQUIRED, details: { parcelNos: [1] } });
          plan = await service.requireActivePlan(groupId);
          expect(plan.parcels.find((p) => p.parcel_no === 1)?.status).toBe('pending');
          expect(consumedFor(1)).toBe(0);
          plan = (
            await session.seal(groupId, 1, { weight_kg: weightOf(plan, 1), expected_version: plan.version, photo_urls: [PHOTO_A] }, userId)
          ).plan;
          expect(plan.parcels.find((p) => p.parcel_no === 1)?.seal_photo_urls).toEqual([PHOTO_A]);
        });

        it('hoàn tác: ảnh cũ chuyển vào nhật ký unseal, niêm phong lại chỉ còn ảnh mới', async () => {
          await approvedPlan();
          let plan = await scanAll(1);
          plan = (
            await session.seal(groupId, 1, { weight_kg: weightOf(plan, 1), expected_version: plan.version, photo_urls: [PHOTO_A] }, userId)
          ).plan;
          plan = (await unsealParcel(1, unsealDto(plan.version), STAFF)).plan;
          expect(plan.parcels.find((p) => p.parcel_no === 1)?.seal_photo_urls).toBeUndefined();
          expect(plan.activity.at(-1)).toMatchObject({ kind: 'unseal', parcel_no: 1, photo_urls: [PHOTO_A] });
          plan = (
            await session.seal(groupId, 1, { weight_kg: weightOf(plan, 1), expected_version: plan.version, photo_urls: [PHOTO_B] }, userId)
          ).plan;
          expect(plan.parcels.find((p) => p.parcel_no === 1)?.seal_photo_urls).toEqual([PHOTO_B]);
          expect(toPlanResponse(plan).activity.at(-1)?.photoUrls).toEqual([PHOTO_A]);
        });
      });
    });

    it('23/10/2026 — đơn gộp khác tên: kế hoạch chụp tên người nhận từng đơn/kiện, chặn "đóng nhanh"', async () => {
      allocations = [
        { ...allocations[0], recipient_name: 'Trần Thị B' } as (typeof allocations)[number],
        { ...allocations[1], recipient_name: 'Lê Văn C' } as (typeof allocations)[number],
      ];
      const plan = await approvedPlan();
      const response = toPlanResponse(plan);
      expect(response.orders.map((o) => o.recipientName)).toEqual(['Trần Thị B', 'Lê Văn C']);
      for (const parcel of response.parcels) {
        const owner = response.orders.find((o) => o.orderId === parcel.orderId);
        expect(parcel.recipientName).toBe(owner?.recipientName);
      }
      const weights = plan.parcels.map((p) => ({ parcel_no: p.parcel_no, weight_kg: weightOf(plan, p.parcel_no, 1) }));
      await expect(session.quickPack(groupId, { parcels: weights, expected_version: plan.version }, userId)).rejects.toMatchObject({
        errorCode: PACKING_ERROR_CODES.SCAN_REQUIRED,
      });
    });

    // 28/10/2026 (G7) — nhóm gộp ≥ 2 đơn (cùng tên) cũng phải quét từng món: mỗi đơn 1 vận đơn riêng.
    it('G7: nhóm gộp 2 đơn cùng tên → "đóng nhanh" bị chặn (reason multi_order_group)', async () => {
      const plan = await approvedPlan();
      const weights = plan.parcels.map((p) => ({ parcel_no: p.parcel_no, weight_kg: weightOf(plan, p.parcel_no) }));
      await expect(session.quickPack(groupId, { parcels: weights, expected_version: plan.version }, userId)).rejects.toMatchObject({
        errorCode: PACKING_ERROR_CODES.SCAN_REQUIRED,
        details: { reason: 'multi_order_group', orderCount: 2 },
      });
    });

    it('lối tắt pack: ghi quét "bypass", kiện lệch vẫn bị giữ; cài đặt bắt buộc quét thì chặn', async () => {
      allocations = [{ order_id: new Types.ObjectId().toString(), platform_order_id: 'DEMO-1', items: [tee(2), jean(1), shoebox(2)] }]; // G7: nhóm 1 đơn
      const plan = await approvedPlan();
      const weights = plan.parcels.map((p, i) => ({ parcel_no: p.parcel_no, weight_kg: weightOf(plan, p.parcel_no, i === 0 ? 2 : 1) }));
      settings = { ...settings, requireScan: true };
      await expect(session.quickPack(groupId, { parcels: weights, expected_version: plan.version }, userId)).rejects.toMatchObject({
        errorCode: PACKING_ERROR_CODES.SCAN_REQUIRED,
      });
      settings = { ...settings, requireScan: false };
      const result = await session.quickPack(groupId, { parcels: weights, expected_version: plan.version }, userId);
      expect(result.completed).toBe(false);
      expect(result.plan.status).toBe('packing');
      expect(result.plan.parcels.every((p) => p.scans.length === p.placements.length)).toBe(true);
      expect(result.plan.parcels[0]?.scans.every((x) => x.method === 'bypass')).toBe(true);
      await expect(
        session.quickPack(groupId, { parcels: [{ parcel_no: 1, weight_kg: 1 }, { parcel_no: 1, weight_kg: 1 }], expected_version: result.plan.version }, userId),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.PACK_WEIGHTS_MISMATCH });
    });

    // (01/12/2026) Thùng chỉ phân biệt dùng được hay không: hàng dễ vỡ lấy được cả thùng tái sử dụng.
    it('kiện có hàng dễ vỡ không bị ép lấy thùng mới', async () => {
      allocations = [{ order_id: new Types.ObjectId().toString(), platform_order_id: 'F-1', items: [sunglasses(1)] }];
      const plan = await approvedPlan();
      await session.quickPack(
        groupId,
        { parcels: plan.parcels.map((p) => ({ parcel_no: p.parcel_no, weight_kg: weightOf(plan, p.parcel_no) })), expected_version: plan.version },
        userId,
      );
      const packages = (boxService.consumeForPack.mock.calls[0] as unknown as [unknown, { allowReused?: boolean }[]])[1];
      expect(packages.every((p) => p.allowReused === undefined)).toBe(true);
    });

    // (21/10/2026) Nhân viên chọn nguồn thùng.
    it('gợi ý thùng tái sử dụng mà chọn thùng mới: thiếu lý do → 400; có lý do → trừ hàng mới, ghi lý do vào kiện + sổ', async () => {
      allocations = [{ order_id: new Types.ObjectId().toString(), platform_order_id: 'DEMO-1', items: [tee(2), jean(1), shoebox(2)] }]; // G7: nhóm 1 đơn
      const plan = await approvedPlan();
      const weights = plan.parcels.map((p) => ({ parcel_no: p.parcel_no, weight_kg: weightOf(plan, p.parcel_no) }));
      const first = weights[0];
      if (!first) throw new Error('thiếu kiện');
      const preview = await session.boxSourcePreview(groupId);
      expect(preview.parcels[0]).toMatchObject({ state: 'to_consume', planned: 'reused' });
      await expect(
        session.quickPack(groupId, { parcels: [{ ...first, box_source: 'new' }, ...weights.slice(1)], expected_version: plan.version }, userId),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.BOX_SOURCE_REASON_REQUIRED });
      boxService.consumeForPack.mockImplementationOnce((_s: unknown, packages: { parcelNo: number; source?: string }[]) =>
        Promise.resolve([
          {
            code: 'BOX-M',
            before: 7,
            after: 6,
            reorderLevel: 1,
            sources: packages.map((p) => ({ parcelNo: p.parcelNo, source: p.source ?? 'reused' })),
          },
        ]),
      );
      const result = await session.quickPack(
        groupId,
        {
          parcels: [{ ...first, box_source: 'new', box_source_reason: 'REUSED_BOX_WORN' }, ...weights.slice(1)],
          expected_version: plan.version,
        },
        userId,
      );
      const packages = (boxService.consumeForPack.mock.calls.at(-1) as unknown as [unknown, { parcelNo: number; source?: string; note?: string | null }[]])[1];
      expect(packages[0]).toMatchObject({ parcelNo: first.parcel_no, source: 'new' });
      expect(packages[0]?.note).toContain('REUSED_BOX_WORN');
      expect(packages.slice(1).every((p) => p.source === undefined)).toBe(true);
      const sealed = result.plan.parcels.find((p) => p.parcel_no === first.parcel_no);
      expect(sealed?.box_source_used).toBe('new');
      expect(sealed?.box_source_override).toMatchObject({ source: 'new', planned: 'reused', reason: 'REUSED_BOX_WORN' });
      expect(result.plan.activity.some((a) => a.kind === 'box_source')).toBe(true);
    });

    it('chưa duyệt thì không quét/đóng được', async () => {
      const plan = await computed();
      await expect(
        session.quickPack(groupId, { parcels: [{ parcel_no: 1, weight_kg: 1 }], expected_version: plan.version }, userId),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.WRONG_PLAN_STATUS });
    });
  });

  describe('sự cố lúc đóng + tháo kiện', () => {
    async function approvedPlan(): Promise<PackingPlanDocument> {
      const plan = await computed();
      return service.approve(groupId, plan.version, userId);
    }

    it('món hỏng → lấy món thay: bớt món cũ khỏi "đã lấy", lấy món mới từ kệ, phải quét lại món đó', async () => {
      let plan = await approvedPlan();
      const q = plan.parcels[0]?.placements[0];
      if (!q) throw new Error('thiếu món');
      plan = (await session.scan(groupId, 1, { code: q.sku, scan_method: 'barcode' }, userId)).plan;
      const after = await session.reportIssue(
        groupId,
        {
          parcel_no: 1, item_key: plan.parcels[0]?.scans[0]?.item_key ?? q.item_key, issue: 'damaged', resolution: 'replace',
          warehouse_id: new Types.ObjectId().toString(), expected_version: plan.version,
          photo_urls: ['https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/hong.jpg'],
        },
        userId,
      );
      expect(orderGroupsService.adjustPickedUnits).toHaveBeenCalledWith(groupId, [{ sku: q.sku, quantity: 1 }], expect.objectContaining({ restock: false, kind: 'pack_issue' }));
      expect(orderGroupsService.takeReplacementUnit).toHaveBeenCalled();
      expect(after.issues).toHaveLength(1);
      // 10/11/2026 — ảnh món lỗi lưu kèm sự cố.
      expect(after.issues[0]?.photo_urls).toEqual(['https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/hong.jpg']);
      expect(after.parcels[0]?.scans).toHaveLength(0);
    });

    it('trả về lấy hàng: thay kế hoạch + nhóm về picking; đã có kiện niêm phong thì bị chặn', async () => {
      const plan = await approvedPlan();
      const q = plan.parcels[0]?.placements[0];
      if (!q) throw new Error('thiếu món');
      const superseded = await session.reportIssue(
        groupId,
        { parcel_no: 1, item_key: q.item_key, issue: 'missing', resolution: 'back_to_picking', expected_version: plan.version },
        userId,
      );
      expect(superseded.status).toBe('superseded');
      expect(group.fulfillment_status).toBe(GroupFulfillmentStatus.PICKING);
      expect(orderGroupsService.reconcileReservation).toHaveBeenCalledWith(groupId);
    });

    it('chặn trả về lấy hàng khi đã có kiện niêm phong', async () => {
      let plan = await approvedPlan();
      const [no, second] = plan.parcels.map((p) => p.parcel_no);
      if (no === undefined || second === undefined) throw new Error('cần 2 kiện');
      plan = await service.requireActivePlan(groupId);
      const parcel = plan.parcels.find((p) => p.parcel_no === no);
      for (const q of parcel?.placements ?? [])
        plan = (await session.scan(groupId, no, { code: q.sku, scan_method: 'barcode' }, userId)).plan;
      const w = (plan.parcels.find((p) => p.parcel_no === no)?.estimated_weight_g ?? 0) / 1000;
      plan = (await session.seal(groupId, no, { weight_kg: w, expected_version: plan.version }, userId)).plan;
      const q = plan.parcels.find((p) => p.parcel_no === second)?.placements[0];
      if (!q) throw new Error('thiếu món');
      await expect(
        session.reportIssue(groupId, { parcel_no: second, item_key: q.item_key, issue: 'damaged', resolution: 'back_to_picking', expected_version: plan.version }, userId),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.ISSUE_HAS_SEALED_PARCELS });
    });

    it('tháo kiện của đơn hủy: trả hàng về kệ, thu hồi thùng, kiện thành voided', async () => {
      const plan = await approvedPlan();
      const doc = planModel.docs[0];
      if (!doc) throw new Error('thiếu kế hoạch');
      const parcels = doc.parcels as Record<string, unknown>[];
      const target = parcels[0];
      if (!target) throw new Error('thiếu kiện');
      Object.assign(target, {
        status: 'to_unpack',
        box_consumed: true,
        unpack: { reason: 'Đơn hủy', requested_at: new Date(), box_condition: null, units_restocked: 0, note: null, by: null, done_at: null },
      });
      doc.status = 'packing';
      const result = await session.unpack(groupId, target.parcel_no as number, { box_condition: 'reusable', expected_version: plan.version }, userId);
      expect(orderGroupsService.adjustPickedUnits).toHaveBeenCalledWith(groupId, expect.any(Array), expect.objectContaining({ restock: true, kind: 'unpack' }));
      expect(materialsService.recoverFromUnpack).toHaveBeenCalled();
      expect(result.plan.parcels.find((p) => p.parcel_no === target.parcel_no)?.status).toBe('voided');
      expect(result.box).toBe('reused');
    });

    it('AOFP-332 AC3: thùng đã cắt hạ → không vào ngăn tái sử dụng dù người dùng chọn reusable', async () => {
      const plan = await approvedPlan();
      const doc = planModel.docs[0];
      const target = (doc?.parcels as Record<string, unknown>[] | undefined)?.[0];
      if (!doc || !target) throw new Error('thiếu kiện');
      Object.assign(target, {
        status: 'to_unpack',
        box_consumed: true,
        box: { ...(target.box as Record<string, unknown>), cut_from_inner_height_mm: 300 },
        unpack: { reason: 'Đơn hủy', requested_at: new Date(), box_condition: null, units_restocked: 0, note: null, by: null, done_at: null },
      });
      doc.status = 'packing';
      const result = await session.unpack(groupId, target.parcel_no as number, { box_condition: 'reusable', expected_version: plan.version }, userId);
      const [lines] = materialsService.recoverFromUnpack.mock.calls[0] as unknown as [{ condition: string }[]];
      expect(lines[0]?.condition).toBe('damaged');
      expect(result.plan.parcels.find((p) => p.parcel_no === target.parcel_no)?.unpack?.box_condition).toBe('damaged');
    });

    describe('thu hồi vật tư chèn khi tháo kiện', () => {
      async function parcelToUnpack(): Promise<{ plan: PackingPlanDocument; no: number }> {
        const plan = await approvedPlan();
        const doc = planModel.docs[0];
        const target = (doc?.parcels as Record<string, unknown>[] | undefined)?.[0];
        if (!doc || !target) throw new Error('thiếu kiện');
        Object.assign(target, {
          status: 'to_unpack',
          box_consumed: true,
          // Thùng nguyên cỡ — thùng cắt hạ (kế hoạch cũ) có test riêng AOFP-332.
          box: { ...(target.box as Record<string, unknown>), cut_from_inner_height_mm: null },
          materials: [{ type: 'foam_corner', code: 'FOAM', name: 'Góc xốp', unit: 'cái', quantity: 4, weight_g: 20, cost_vnd: 800 }],
          unpack: { reason: 'Đơn hủy', requested_at: new Date(), box_condition: null, units_restocked: 0, recovered_materials: [], note: null, by: null, done_at: null },
        });
        doc.status = 'packing';
        return { plan, no: target.parcel_no as number };
      }

      it('khai thu hồi 3 góc xốp → gửi kèm thùng, lưu kết quả vào kiện', async () => {
        const { plan, no } = await parcelToUnpack();
        const result = await session.unpack(
          groupId,
          no,
          { box_condition: 'reusable', recovered_materials: [{ code: 'FOAM', quantity: 3 }], expected_version: plan.version },
          userId,
        );
        const [lines] = materialsService.recoverFromUnpack.mock.calls[0] as unknown as [{ code: string; quantity: number; strict?: boolean }[]];
        expect(lines).toEqual([
          expect.objectContaining({ quantity: 1, condition: 'reusable' }),
          { code: 'FOAM', quantity: 3, condition: 'reusable', strict: true },
        ]);
        expect(result.materials).toEqual([{ code: 'FOAM', quantity: 3, outcome: 'reused' }]);
        const saved = result.plan.parcels.find((p) => p.parcel_no === no);
        expect(saved?.unpack?.recovered_materials.map((m) => m.code)).toContain('FOAM');
      });

      it('vật tư không có trong kiện hoặc vượt số lượng → PACKING_RECOVER_MATERIAL_INVALID', async () => {
        const { plan, no } = await parcelToUnpack();
        for (const bad of [{ code: 'AIR', quantity: 1 }, { code: 'FOAM', quantity: 5 }]) {
          await expect(
            session.unpack(groupId, no, { box_condition: 'reusable', recovered_materials: [bad], expected_version: plan.version }, userId),
          ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.RECOVER_MATERIAL_INVALID });
        }
        expect(materialsService.recoverFromUnpack).not.toHaveBeenCalled();
      });
    });
  });

  describe('hướng dẫn', () => {
    it('tạo hướng dẫn cho 1 kiện, lưu lại, lần sau không gọi AI nữa (trừ khi viết lại)', async () => {
      await computed();
      await service.getOrCreateGuide(groupId, 1, false);
      await service.getOrCreateGuide(groupId, 1, false);
      expect(guideAi.writeGuide).toHaveBeenCalledTimes(1);
      await service.getOrCreateGuide(groupId, 1, true);
      expect(guideAi.writeGuide).toHaveBeenCalledTimes(2);
    });

    it('05/11/2026 — gửi kèm ví dụ mẫu đã chấm tốt và ghi nhật ký đúng dữ liệu đã gửi cho AI', async () => {
      await computed();
      const plan = await service.getOrCreateGuide(groupId, 1, false);
      const calls = guideAi.writeGuide.mock.calls as [{ examples: unknown[] }][];
      const sent = calls[0]?.[0];
      expect(sent?.examples).toHaveLength(1);
      expect(guideMemory.recordLog).toHaveBeenCalledWith(
        expect.objectContaining({ parcelNo: 1, source: 'ai', model: 'groq/test', exampleRefs: ['p:1'] }),
      );
      expect(plan.parcels[0]?.guide?.examples_used).toBe(1);
    });

    it('AOFP-490 — gửi kèm lưu ý đã duyệt cho AI viết hướng dẫn', async () => {
      guideMemory.pickGuideNotes.mockResolvedValue(['Gập áo theo chiều dài']);
      await computed();
      await service.getOrCreateGuide(groupId, 1, false);
      const calls = guideAi.writeGuide.mock.calls as [{ staff_notes?: string[] }][];
      expect(calls[0]?.[0].staff_notes).toEqual(['Gập áo theo chiều dài']);
    });

    it('AOFP-490 — góp ý chọn thùng: gửi được khi chưa có hướng dẫn, thùng phải có trong danh mục và khác thùng đang dùng', async () => {
      const plan = await computed();
      const current = plan.parcels[0]?.box.code ?? '';
      const other = sampleBoxes().find((b) => b.code !== current)?.code ?? '';
      const user = { userId, email: 'nv@x.vn' };
      await expect(
        service.submitGuideFeedback(groupId, 1, { topic: 'box_choice', comment: 'thùng khác hợp hơn', suggested_box_code: 'KHONG-CO' }, user),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.FEEDBACK_BOX_INVALID });
      await expect(
        service.submitGuideFeedback(groupId, 1, { topic: 'box_choice', comment: 'thùng khác hợp hơn', suggested_box_code: current }, user),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.FEEDBACK_BOX_INVALID });
      await expect(service.submitGuideFeedback(groupId, 1, { topic: 'unclear', comment: 'khó hiểu quá' }, user)).rejects.toMatchObject({
        errorCode: PACKING_ERROR_CODES.GUIDE_NOT_AVAILABLE,
      });
      await service.submitGuideFeedback(groupId, 1, { topic: 'box_choice', comment: 'thùng khác hợp hơn', suggested_box_code: other }, user);
      expect(guideMemory.addFeedback).toHaveBeenCalledWith(
        expect.objectContaining({ topic: 'box_choice', suggestedBoxCode: other, guideSource: null, boxCode: current }),
      );
    });

    it('05/11/2026 — chấm "dễ làm theo" → lưu đánh giá + thành ví dụ mẫu; chấm lại "khó hiểu" → gỡ khỏi bộ ví dụ', async () => {
      await computed();
      await service.getOrCreateGuide(groupId, 1, false);
      const rated = await service.rateGuide(groupId, 1, { helpful: true, comment: 'rõ ràng' }, userId);
      expect(rated.savedAsExample).toBe(true);
      expect(rated.plan.parcels[0]?.guide?.rating).toMatchObject({ helpful: true, comment: 'rõ ràng' });
      expect(guideMemory.saveExample).toHaveBeenCalledWith(expect.objectContaining({ parcelNo: 1, userPayload: '{"steps":[]}' }));

      const again = await service.rateGuide(groupId, 1, { helpful: false }, userId);
      expect(again.savedAsExample).toBe(false);
      expect(guideMemory.removeExample).toHaveBeenCalledTimes(1);
    });

    describe('AOFP-772 — đề xuất bước đặt món và luật thứ tự', () => {
      const user = { userId, email: 'nv@x.vn' };
      const ruleId = new Types.ObjectId().toString();
      /** Hướng dẫn có đủ bước, mỗi câu nhắc mã SKU của món (như AI thật phải làm). */
      async function guided(): Promise<PackingPlanDocument> {
        guideAi.writeGuide.mockImplementation((input: { facts: { step: number; sku: string }[] }) =>
          Promise.resolve({
            source: 'ai',
            model: 'groq/test',
            fallback_reason: null,
            summary: 's',
            steps: input.facts.map((f) => ({ step: f.step, instruction: `Đặt ${f.sku} vào thùng.`, tip: null })),
            trace: { system_prompt: 'SYS', user_payload: '{"steps":[]}', raw_response: '{}', examples_used: 0, latency_ms: 5 },
          }),
        );
        await computed();
        return service.getOrCreateGuide(groupId, 1, false);
      }
      const stepsOf = (plan: PackingPlanDocument): string[] =>
        [...(plan.parcels[0]?.placements ?? [])].sort((a, b) => a.step - b.step).map((p) => p.item_key);
      /** Ép món thứ hai nằm chồng lên món thứ nhất để có luật "món đỡ đặt trước" mà kiểm. */
      function stackSecondOnFirst(): void {
        const placements = (planModel.docs.find((d) => d.is_active === true)?.parcels as { placements: Record<string, number>[] }[])[0]?.placements ?? [];
        const [below, above] = [...placements].sort((a, b) => (a.step ?? 0) - (b.step ?? 0));
        if (!below || !above) throw new Error('fixture cần kiện có từ 2 món');
        Object.assign(above, { x: below.x, y: below.y, z: (below.z ?? 0) + (below.dz ?? 0), dx: below.dx, dy: below.dy });
      }

      it('ví dụ mẫu và lưu ý đã duyệt được tra theo MÃ loại sản phẩm, không phải tên tiếng Việt', async () => {
        await guided();
        expect(guideMemory.pickGuideNotes).toHaveBeenCalledWith(expect.arrayContaining(['t_shirt', 'trousers']));
        expect(guideMemory.pickExamples).toHaveBeenCalledWith(expect.arrayContaining(['t_shirt', 'trousers']), expect.anything());
      });

      it('sửa câu một bước: lưu bản trước / sau, loại hàng theo mã, kèm dữ kiện đã gửi AI', async () => {
        const plan = await guided();
        const first = stepsOf(plan)[0]?.split('#')[0] ?? '';
        await service.submitStepProposal(groupId, 1, { steps: [{ step: 1, instruction: `  Trải phẳng ${first}   rồi đặt sát đáy. `, tip: 'Vuốt nếp.' }], reason: 'safer' }, user);
        expect(guideMemory.addStepProposal).toHaveBeenCalledWith(
          expect.objectContaining({
            parcelNo: 1,
            reasonCode: 'safer',
            comment: 'Sửa câu bước 1',
            productTypes: expect.arrayContaining(['t_shirt', 'trousers']) as string[],
            stepEdits: [{ step: 1, sku: first, before: { instruction: `Đặt ${first} vào thùng.`, tip: null }, after: { instruction: `Trải phẳng ${first} rồi đặt sát đáy.`, tip: 'Vuốt nếp.' } }],
            orderItemKeys: [],
            orderTypes: [],
            factsPayload: '{"steps":[]}',
          }),
        );
      });

      it('câu mới bỏ mất mã SKU, bước không tồn tại, không đổi gì, lý do Khác thiếu ghi chú → bị chặn', async () => {
        const plan = await guided();
        const first = stepsOf(plan)[0]?.split('#')[0] ?? '';
        await expect(service.submitStepProposal(groupId, 1, { steps: [{ step: 1, instruction: 'Đặt áo vào thùng.' }], reason: 'safer' }, user)).rejects.toMatchObject({
          errorCode: PACKING_ERROR_CODES.PROPOSAL_INVALID,
          message: expect.stringContaining(first) as string,
        });
        await expect(service.submitStepProposal(groupId, 1, { steps: [{ step: 99, instruction: 'x' }], reason: 'safer' }, user)).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.PROPOSAL_INVALID });
        await expect(
          service.submitStepProposal(groupId, 1, { steps: [{ step: 1, instruction: `Đặt ${first} vào thùng.` }], order: stepsOf(plan), reason: 'safer' }, user),
        ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.PROPOSAL_INVALID, message: 'Chưa có thay đổi nào để gửi.' });
        await expect(service.submitStepProposal(groupId, 1, { order: stepsOf(plan).reverse(), reason: 'other' }, user)).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.NOTE_REQUIRED });
        expect(guideMemory.addStepProposal).not.toHaveBeenCalled();
      });

      it('"làm lại từ đầu": thứ tự thiếu món → chặn; đặt món nằm trên trước món đỡ → báo đúng bước sai', async () => {
        const plan = await guided();
        const order = stepsOf(plan);
        await expect(service.submitStepProposal(groupId, 1, { order: order.slice(1), reason: 'faster' }, user)).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.ORDER_INVALID });
        stackSecondOnFirst();
        const [below, above, ...rest] = order;
        await expect(service.submitStepProposal(groupId, 1, { order: [above ?? '', below ?? '', ...rest], reason: 'faster' }, user)).rejects.toMatchObject({
          errorCode: PACKING_ERROR_CODES.ORDER_INVALID,
          message: expect.stringMatching(/^Bước 1: .* nằm trên .*, phải đặt .* trước\.$/) as string,
          details: expect.objectContaining({ step: 1, item_key: above, missing: [below] }) as object,
        });
        expect(guideMemory.addStepProposal).not.toHaveBeenCalled();
      });

      it('thứ tự mới hợp lệ: lưu thứ tự theo mã món và theo mã loại sản phẩm (để thành luật cho kiện khác)', async () => {
        const plan = await guided();
        const current = stepsOf(plan);
        const placements = plan.parcels[0]?.placements ?? [];
        // Thử mọi hoán vị (kiện mẫu ≤ 3 món), lấy thứ tự khác hiện tại mà vẫn đúng luật món đỡ đặt trước.
        const permutations = (keys: string[]): string[][] =>
          keys.length <= 1 ? [keys] : keys.flatMap((key, i) => permutations([...keys.slice(0, i), ...keys.slice(i + 1)]).map((rest) => [key, ...rest]));
        const order = permutations(current).find((candidate) => candidate.join() !== current.join() && firstOrderViolation(placements, candidate) === null);
        if (!order) {
          // Các món chồng thành một cột: không có thứ tự nào khác hợp lệ, mọi cách đổi đều phải bị chặn.
          await expect(service.submitStepProposal(groupId, 1, { order: [...current].reverse(), reason: 'faster' }, user)).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.ORDER_INVALID });
          return;
        }
        await service.submitStepProposal(groupId, 1, { order, reason: 'faster' }, user);
        const saved = (guideMemory.addStepProposal.mock.calls[0] as [{ orderItemKeys: string[]; orderTypes: string[]; comment: string }])[0];
        expect(saved.orderItemKeys).toEqual(order);
        expect(saved.orderTypes.length).toBeGreaterThan(0);
        expect(saved.orderTypes.every((t) => ['t_shirt', 'trousers'].includes(t))).toBe(true);
        expect(saved.comment).toMatch(/^Đổi thứ tự đặt: /);
      });

      it('luật thứ tự khi tính kế hoạch: kiện cùng tập loại hàng có vết luật; áp hay không thì không món nào bị đặt trước món đỡ nó', async () => {
        guideMemory.orderRuleFor.mockImplementation((types: string[]) =>
          Promise.resolve(types.includes('trousers') ? { feedbackId: ruleId, typeOrder: ['trousers', 't_shirt'] } : null),
        );
        const plan = await computed();
        const parcel = plan.parcels.find((p) => p.placements.some((q) => q.sku === 'JEAN'));
        if (!parcel) throw new Error('fixture không có kiện chứa JEAN');
        expect(parcel.order_rule?.feedback_id.toString()).toBe(ruleId);
        const ordered = [...parcel.placements].sort((a, b) => a.step - b.step);
        expect(ordered.map((p) => p.step)).toEqual(ordered.map((_, i) => i + 1));
        // Bước nào cũng có đủ món đỡ bên dưới đặt trước (không món nào lơ lửng trong hình 3D từng bước).
        for (const [index, p] of ordered.entries()) {
          const below = ordered.filter((q) => q !== p && p.z > 0 && q.z + q.dz === p.z && q.x < p.x + p.dx && p.x < q.x + q.dx && q.y < p.y + p.dy && p.y < q.y + q.dy);
          for (const q of below) expect(ordered.indexOf(q)).toBeLessThan(index);
        }
        if (parcel.order_rule?.applied) expect(ordered[0]?.sku).toBe('JEAN');
        else expect(parcel.order_rule?.reason).toMatch(/phải đặt .* trước/);
        // Kiện khác tập loại hàng (hộp giày) không có luật.
        expect(plan.parcels.find((p) => p.placements.every((q) => q.sku !== 'JEAN' && q.sku !== 'TEE'))?.order_rule).toBeUndefined();
        expect(toPlanResponse(plan).parcels.find((p) => p.parcelNo === parcel.parcel_no)?.orderRule).toMatchObject({ feedbackId: ruleId });
      });

      it('luật thứ tự: hai món cạnh nhau thì đổi được; món nằm trên món khác thì giữ thứ tự bộ giải và ghi lý do', async () => {
        interface WithRule { orderRuleOf: (placements: unknown[], categoryOf: (sku: string) => string | null) => Promise<{ placements: { item_key: string; step: number }[]; order_rule: { applied: boolean; reason: string | null } } | null> }
        guideMemory.orderRuleFor.mockResolvedValue({ feedbackId: ruleId, typeOrder: ['t_shirt', 'accessory'] });
        const categoryOf = (sku: string): string | null => (sku === 'KINH' ? 'accessory' : 't_shirt');
        const at = (item_key: string, step: number, x: number, z: number): Record<string, unknown> => ({ item_key, sku: item_key.split('#')[0], step, x, y: 0, z, dx: 100, dy: 100, dz: 50 });
        const run = (placements: Record<string, unknown>[]): ReturnType<WithRule['orderRuleOf']> => (service as unknown as WithRule).orderRuleOf(placements, categoryOf);

        const sideBySide = await run([at('KINH#1', 1, 0, 0), at('AO#1', 2, 100, 0)]);
        expect(sideBySide?.placements.map((p) => [p.item_key, p.step])).toEqual([['AO#1', 1], ['KINH#1', 2]]);
        expect(sideBySide?.order_rule).toMatchObject({ applied: true, reason: null });

        const stacked = await run([at('KINH#1', 1, 0, 0), at('AO#1', 2, 0, 50)]);
        expect(stacked?.placements.map((p) => [p.item_key, p.step])).toEqual([['KINH#1', 1], ['AO#1', 2]]);
        expect(stacked?.order_rule).toMatchObject({ applied: false, reason: 'Bước 1: AO nằm trên KINH, phải đặt KINH trước.' });

        guideMemory.orderRuleFor.mockResolvedValue(null);
        expect(await run([at('KINH#1', 1, 0, 0), at('AO#1', 2, 100, 0)])).toBeNull();
      });

      it('cấu hình lại kèm thứ tự đặt tự chọn: vị trí xếp lại theo đúng thứ tự gửi lên, không món nào lơ lửng; sai luật an toàn chỉ bị nhắc (AOFP-848)', async () => {
        const plan = await computed();
        const drafts = plan.parcels.map((p) => ({
          box_code: p.box.code,
          ordered: true,
          items: [...p.placements].sort((a, b) => b.step - a.step).map((q) => ({ order_id: (q.order_id ?? p.order_id).toString(), item_key: q.item_key })),
        }));
        const preview = await service.reconfigurePreview(groupId, { parcels: drafts });
        for (const x of preview.parcels) {
          // Thùng không chứa vừa theo thứ tự đó là lỗi rõ ràng của kiện (không bao giờ lưu một cách xếp lơ lửng).
          if (!x.ok) expect(x.code).toBe(PACKING_ERROR_CODES.ORDER_INVALID);
          if (x.warning !== null) expect(x.warning).toMatch(/^Kiện \d+ — thứ tự bạn chọn chưa đúng luật an toàn: /);
        }
        const attempt = service.reconfigure(groupId, { expected_version: plan.version, parcels: drafts, reason: 'OTHER', note: 'Đặt theo thói quen của kho' }, userId);
        if (!preview.ok) {
          await expect(attempt).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.ORDER_INVALID });
          return;
        }
        const next = await attempt;
        const warned = preview.parcels.filter((x) => x.warning !== null).length;
        expect((next.adjustments[0]?.detail.match(/Lưu ý: Kiện/g) ?? []).length).toBe(warned);
        // Mọi kiện: bước nào cũng chỉ đặt lên đáy thùng hoặc món đã đặt trước đó.
        for (const [index, p] of next.parcels.entries()) {
          expect(firstOrderViolation(p.placements, (drafts[index]?.items ?? []).map((i) => i.item_key))).toBeNull();
        }
        for (const [index, p] of next.parcels.entries()) {
          expect([...p.placements].sort((a, b) => a.step - b.step).map((q) => q.item_key)).toEqual(drafts[index]?.items.map((i) => i.item_key));
        }
        expect(next.edit_changes?.some((c) => c.kind === 'order')).toBe(plan.parcels.some((p) => new Set(p.placements.map((q) => q.sku)).size > 1));
      });

      it('góp ý chữ tự do gắn với một bước: lưu số bước; bước không có trong kiện → chặn', async () => {
        await guided();
        await service.submitGuideFeedback(groupId, 1, { topic: 'unclear', comment: 'bước này khó hiểu', step_no: 1 }, user);
        expect(guideMemory.addFeedback).toHaveBeenCalledWith(expect.objectContaining({ stepNo: 1, productTypes: expect.arrayContaining(['t_shirt']) as string[] }));
        await expect(service.submitGuideFeedback(groupId, 1, { topic: 'unclear', comment: 'bước này khó hiểu', step_no: 99 }, user)).rejects.toMatchObject({
          errorCode: PACKING_ERROR_CODES.PROPOSAL_INVALID,
        });
      });
    });

    it('05/11/2026 — chưa có hướng dẫn thì không chấm được', async () => {
      await computed();
      await expect(service.rateGuide(groupId, 1, { helpful: true }, userId)).rejects.toMatchObject({
        errorCode: PACKING_ERROR_CODES.GUIDE_NOT_AVAILABLE,
      });
    });
  });

  describe('05/11/2026 — danh mục đổi sau lúc tính', () => {
    it('kế hoạch chụp danh mục đã dùng; danh mục không đổi → không báo', async () => {
      const plan = await computed();
      expect(plan.solver.inputs?.boxes.map((b) => b.code).sort()).toEqual(sampleBoxes().map((b) => b.code).sort());
      expect(plan.solver.inputs?.material_rules_version).toBe(3);
      expect(await service.catalogChanges(plan)).toEqual([]);
    });

    it('Admin thêm thùng mới + đổi luật vật tư → kế hoạch báo đích danh để tính lại', async () => {
      const plan = await computed();
      boxService.listActiveSpecs.mockResolvedValue([...sampleBoxes(), { ...sampleBoxes()[0], code: 'NEW-BOX', name: 'Thùng mới' }]);
      materialService.getActiveRules.mockResolvedValue({ version: 4, rules: [], isDefault: false });
      const changes = await service.catalogChanges(plan);
      expect(changes).toEqual(
        expect.arrayContaining([expect.stringContaining('Thùng NEW-BOX mới'), expect.stringContaining('phiên bản 3 → 4')]),
      );
    });
  });

  describe('CP-SAT nền', () => {
    it('không có service CP-SAT → đánh dấu unavailable, không đổi phương án', async () => {
      const plan = await computed();
      const doc = planModel.docs[0];
      if (!doc) throw new Error('thiếu kế hoạch');
      const orders = doc.orders as Record<string, unknown>[];
      const first = orders[0];
      if (!first) throw new Error('thiếu đơn');
      first.cp_sat = 'pending';
      const task = {
        planId: plan._id,
        revision: plan.revision,
        orderId: String(first.order_id),
        units: [],
        result: { parcels: [] },
        availability: new Map(),
      } as unknown as CpSatTask;
      await service.runCpSat([task]);
      expect((planModel.docs[0]?.orders as Record<string, unknown>[])[0]?.cp_sat).toBe('unavailable');
      expect(planModel.docs[0]?.version).toBe(plan.version);
    });

    it('có cấu hình packer nhưng không kết nối được → unavailable, không ghi "done" với 0 tổ hợp đã kiểm', async () => {
      const plan = await computed();
      const first = (planModel.docs[0]?.orders as Record<string, unknown>[] | undefined)?.[0];
      if (!first) throw new Error('thiếu đơn');
      first.cp_sat = 'pending';
      // Cổng 1 không có gì nghe → ECONNREFUSED ngay.
      Object.assign(service, { configService: { get: () => ({ baseUrl: 'http://127.0.0.1:1', timeoutMs: 2000 }) } });
      const task = {
        planId: plan._id,
        revision: plan.revision,
        orderId: String(first.order_id),
        units: [],
        result: { proof: 'heuristic', unplaced: [], parcels: [], explanation: [], open_candidates: [[sampleBoxes()[0]]] },
        availability: new Map(),
      } as unknown as CpSatTask;
      await service.runCpSat([task]);
      expect((planModel.docs[0]?.orders as Record<string, unknown>[])[0]?.cp_sat).toBe('unavailable');
    });
  });

  describe('đổi thùng khi đang đóng (08/10/2026)', () => {
    async function approved(): Promise<PackingPlanDocument> {
      const { plan } = await service.compute(groupId, { prefer: 'cheapest' } as unknown as Parameters<typeof service.compute>[1]);
      return service.approve(groupId, plan.version, userId);
    }

    /** Kiện chưa dùng thùng L + thùng L làm đích (L chứa vừa mọi kiện trong test). */
    function pendingParcel(plan: PackingPlanDocument): PackingPlanDocument['parcels'][number] {
      const found = plan.parcels.find((p) => p.box.code !== 'BOX-L');
      if (!found) throw new Error('thiếu kiện không dùng thùng L để test');
      return found;
    }

    it('thùng cũ chưa dùng: đổi thùng, không ghi hao hụt, giữ lần quét đã có, version tăng, ghi lịch sử', async () => {
      const plan = await approved();
      const parcel = pendingParcel(plan);
      const stored = planModel.docs[0] as unknown as { parcels: { parcel_no: number; scans: unknown[] }[] };
      const mark = { item_key: 'x#1', sku: 'x', method: 'barcode', by: null, at: new Date(), client_event_id: null };
      stored.parcels.find((p) => p.parcel_no === parcel.parcel_no)?.scans.push(mark);

      const next = await service.changeBoxInSession(
        groupId,
        parcel.parcel_no,
        {
          expected_version: plan.version,
          box_code: 'BOX-L',
          reason: 'BOX_TOO_TIGHT',
          old_box_outcome: 'unused',
        },
        userId,
      );
      const changed = next.parcels.find((p) => p.parcel_no === parcel.parcel_no);
      expect(changed?.box.code).toBe('BOX-L');
      expect(changed?.status).toBe('pending');
      expect(changed?.scans).toHaveLength(1);
      expect(next.version).toBe(plan.version + 1);
      expect(boxService.recordWaste).not.toHaveBeenCalled();
      const adj = next.adjustments.at(-1);
      expect(adj).toMatchObject({ kind: 'change_box_in_session', old_box_outcome: 'unused', waste_cost_vnd: 0 });
      expect(adj?.box_codes).toEqual([parcel.box.code, 'BOX-L']);
    });

    it('thùng cũ đã hỏng: trừ tồn + ghi hao hụt thùng CŨ, lưu chi phí hao hụt', async () => {
      const plan = await approved();
      const parcel = pendingParcel(plan);
      const next = await service.changeBoxInSession(
        groupId,
        parcel.parcel_no,
        { expected_version: plan.version, box_code: 'BOX-L', reason: 'OTHER', note: 'Thùng bị rách đáy', old_box_outcome: 'damaged' },
        userId,
      );
      expect(boxService.recordWaste).toHaveBeenCalledTimes(1);
      expect((boxService.recordWaste.mock.calls[0] as unknown[] | undefined)?.[1]).toBe(parcel.box.code);
      const adj = next.adjustments.at(-1);
      expect(adj).toMatchObject({ old_box_outcome: 'damaged', waste_cost_vnd: 3000 });
    });

    it('thùng mới trùng thùng cũ mà khai chưa dùng → SAME_BOX; khai hỏng thì cho (thay cái mới cùng loại)', async () => {
      const plan = await approved();
      const parcel = pendingParcel(plan);
      await expect(
        service.changeBoxInSession(
          groupId,
          parcel.parcel_no,
          { expected_version: plan.version, box_code: parcel.box.code, reason: 'OTHER', note: 'x', old_box_outcome: 'unused' },
          userId,
        ),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.SAME_BOX });
      const next = await service.changeBoxInSession(
        groupId,
        parcel.parcel_no,
        { expected_version: plan.version, box_code: parcel.box.code, reason: 'OTHER', note: 'rách', old_box_outcome: 'damaged' },
        userId,
      );
      expect(next.parcels.find((p) => p.parcel_no === parcel.parcel_no)?.box.code).toBe(parcel.box.code);
      expect(boxService.recordWaste).toHaveBeenCalledTimes(1);
    });

    it('kiện đã niêm phong → PARCEL_WRONG_STATUS; kế hoạch chưa duyệt (ready) → WRONG_PLAN_STATUS', async () => {
      const ready = await computed();
      await expect(
        service.changeBoxInSession(
          groupId,
          1,
          { expected_version: ready.version, box_code: 'BOX-L', reason: 'BOX_TOO_TIGHT', old_box_outcome: 'unused' },
          userId,
        ),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.WRONG_PLAN_STATUS });

      const plan = await service.approve(groupId, ready.version, userId);
      const stored = planModel.docs[0] as unknown as { parcels: { parcel_no: number; status: string }[] };
      const target = stored.parcels[0];
      if (!target) throw new Error('thiếu kiện');
      target.status = 'sealed';
      await expect(
        service.changeBoxInSession(
          groupId,
          target.parcel_no,
          { expected_version: plan.version, box_code: 'BOX-L', reason: 'BOX_TOO_TIGHT', old_box_outcome: 'unused' },
          userId,
        ),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.PARCEL_WRONG_STATUS });
    });

    it('thùng mới không còn tồn → PKG_BOX_OUT_OF_STOCK; version cũ → xung đột', async () => {
      const plan = await approved();
      const parcel = pendingParcel(plan);
      stock.set('BOX-L', 0);
      await expect(
        service.changeBoxInSession(
          groupId,
          parcel.parcel_no,
          { expected_version: plan.version, box_code: 'BOX-L', reason: 'BOX_TOO_TIGHT', old_box_outcome: 'unused' },
          userId,
        ),
      ).rejects.toMatchObject({ errorCode: 'PKG_BOX_OUT_OF_STOCK' });
      stock.set('BOX-L', 50);
      await expect(
        service.changeBoxInSession(
          groupId,
          parcel.parcel_no,
          { expected_version: plan.version - 1, box_code: 'BOX-L', reason: 'BOX_TOO_TIGHT', old_box_outcome: 'unused' },
          userId,
        ),
      ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.VERSION_CONFLICT });
    });
  });

  describe('PackingJobService (tự tính khi lấy hàng xong)', () => {
    it('tính cho nhóm picked chưa có kế hoạch; bỏ qua nhóm đã có', async () => {
      const groupModel = {
        find: jest.fn(() => ({
          select: () => ({ sort: () => ({ limit: () => ({ lean: () => Promise.resolve([{ _id: group._id }]) }) }) }),
        })),
      };
      const job = new PackingJobService(groupModel as never, planModel as never, service);
      expect(await job.computePending()).toBe(1);
      group.fulfillment_status = GroupFulfillmentStatus.PICKED; // giả lập: vẫn picked nhưng đã có kế hoạch
      expect(await job.computePending()).toBe(0);
    });

    it('nhóm có kế hoạch failed/rejected bị loại khỏi lô trước khi lấy (không chiếm chỗ nhóm mới)', async () => {
      const plan = await computed();
      const active = planModel.docs.find((d) => d.is_active === true);
      if (active) active.status = 'rejected'; // chỉ còn ở dữ liệu cũ (AOFP-772 gỡ Từ chối)
      expect(plan.status).toBe('ready');
      const find = jest.fn(() => ({
        select: () => ({ sort: () => ({ limit: () => ({ lean: () => Promise.resolve([]) }) }) }),
      }));
      const job = new PackingJobService({ find } as never, planModel as never, service);
      await job.computePending();
      const filter = (find.mock.calls[0] as unknown as [{ _id: { $nin: unknown[] } }])[0];
      expect(filter._id.$nin.map(String)).toContain(groupId);
    });

    it('kế hoạch kẹt computing quá 5 phút bị đánh failed', async () => {
      const updateMany = jest.fn(() => Promise.resolve({ modifiedCount: 2 }));
      const job = new PackingJobService({} as never, { updateMany } as never, service);
      const now = new Date('2026-10-09T10:00:00Z');
      expect(await job.failStaleComputing(now)).toBe(2);
      const [filter, update] = (updateMany.mock.calls[0] as unknown as [
        { status: string; created_at: { $lt: Date } },
        { $set: { status: string } },
      ]);
      expect(filter.status).toBe('computing');
      expect(filter.created_at.$lt.getTime()).toBe(now.getTime() - 5 * 60 * 1000);
      expect(update.$set.status).toBe('failed');
    });
  });
});
