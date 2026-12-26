import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdatePackingSettingsDto } from './dto/packing-session.dto';
import { RecomputePlanDto } from './dto/packing-plan.dto';
import { Types } from 'mongoose';
import { UserRole } from '../../common/enums/user-role.enum';
import { PackingSettingsService, DEFAULT_PACKING_SETTINGS } from './packing-settings.service';
import { PackerAssignmentService } from './packer-assignment.service';
import { PackingReportService } from './packing-report.service';
import { PACKING_ERROR_CODES } from './packing.errors';
import { DEFAULT_GUIDE_STYLE_PROMPT } from '../packaging/packing-guide-ai.service';

/** (05/10/2026) Luật đóng gói có phiên bản, giao người đóng, báo cáo hiệu suất. */
describe('PackingSettingsService', () => {
  const userId = new Types.ObjectId().toString();
  const connection = {
    startSession: () =>
      Promise.resolve({ withTransaction: (fn: () => Promise<unknown>) => fn(), endSession: () => Promise.resolve() }),
  };

  function model(active: Record<string, unknown> | null): {
    findOne: jest.Mock;
    create: jest.Mock;
    updateMany: jest.Mock;
  } {
    const chain = (doc: Record<string, unknown> | null): Record<string, unknown> => ({
      sort: () => ({ lean: () => Promise.resolve(doc), select: () => ({ lean: () => Promise.resolve(doc) }) }),
    });
    return {
      findOne: jest.fn(() => chain(active)),
      create: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({}),
    };
  }

  it('chưa ai lưu → mặc định trong code (version null, lệch cân 20%)', async () => {
    const service = new PackingSettingsService(model(null) as never, connection as never);
    const s = await service.get();
    expect(s.version).toBeNull();
    expect(s.abnormalWeightThreshold).toBe(0.2);
    expect(s.requireScan).toBe(false);
  });

  it.each(['cheapest', 'lowest_total_vnd', 'fewest_parcels', 'fullest'])('ưu tiên đóng gói %s khi đọc và khi gửi', async (prefer) => {
    const retired = prefer === 'cheapest' || prefer === 'lowest_total_vnd';
    const service = new PackingSettingsService(model({ default_prefer: prefer }) as never, connection as never);
    expect((await service.get()).defaultPrefer).toBe(retired ? 'fewest_parcels' : prefer);
    expect(await validate(plainToInstance(UpdatePackingSettingsDto, { default_prefer: prefer }))).toHaveLength(retired ? 1 : 0);
    expect(await validate(plainToInstance(RecomputePlanDto, { prefer }))).toHaveLength(retired ? 1 : 0);
  });

  it('lưu: tạo version mới, giữ trường không gửi, tắt bản cũ', async () => {
    const m = model(null);
    const service = new PackingSettingsService(m as never, connection as never);
    await service.update({ abnormal_weight_threshold: 0.1, max_parcels_per_order: 3 }, userId, UserRole.ADMIN);
    const [[created]] = m.create.mock.calls[0] as [[Record<string, unknown>]];
    expect(created).toMatchObject({
      version: 1,
      abnormal_weight_threshold: 0.1,
      max_parcels_per_order: 3,
      fragile_cushion_mm: DEFAULT_PACKING_SETTINGS.fragileCushionMm,
      require_scan: false,
    });
    expect(m.updateMany).toHaveBeenCalled();
  });

  // 07/12/2026 (rà nhập bậy 10.12, cách b) — bản lưu cũ vượt trần: DB giữ nguyên, khi dùng thì áp trần.
  it('bản lưu cũ tỷ lệ 1, lệch ít nhất 5.000 g, 50 kiện → khi đọc thành 0,5 / 500 g / 20 kiện; không ghi DB', async () => {
    const m = model({ version: 3, abnormal_weight_threshold: 1, weight_tolerance_min_g: 5000, weight_tolerance_max_g: null, fragile_cushion_mm: 5, default_prefer: 'fewest_parcels', max_parcels_per_order: 50 });
    const service = new PackingSettingsService(m as never, connection as never);
    const s = await service.get();
    expect(s).toMatchObject({ abnormalWeightThreshold: 0.5, weightToleranceMinG: 500, weightToleranceMaxG: null, maxParcelsPerOrder: 20 });
    expect(m.create).not.toHaveBeenCalled();
    expect(m.updateMany).not.toHaveBeenCalled();
  });

  it('bản lưu trong trần (0,2 / không đặt / 4 kiện) → giữ nguyên', async () => {
    const service = new PackingSettingsService(
      model({ version: 5, abnormal_weight_threshold: 0.2, weight_tolerance_min_g: null, weight_tolerance_max_g: null, fragile_cushion_mm: 5, default_prefer: 'fewest_parcels', max_parcels_per_order: 4 }) as never,
      connection as never,
    );
    expect(await service.get()).toMatchObject({ abnormalWeightThreshold: 0.2, weightToleranceMinG: null, maxParcelsPerOrder: 4 });
  });

  it('DTO: tỷ lệ 1, lệch ít nhất 5.000 g, 21 kiện → 3 lỗi; 0,5 / 500 / 20 → hợp lệ', async () => {
    const errs = async (body: Record<string, unknown>): Promise<string[]> =>
      (await validate(plainToInstance(UpdatePackingSettingsDto, body))).flatMap((e) => Object.values(e.constraints ?? {}));
    expect(await errs({ abnormal_weight_threshold: 1, weight_tolerance_min_g: 5000, max_parcels_per_order: 21 })).toEqual([
      'Tỷ lệ lệch cân tối đa 0.5 (±50%)',
      '"Lệch ít nhất" tối đa 500 g',
      'Số kiện tối đa mỗi đơn không quá 20',
    ]);
    expect(await errs({ abnormal_weight_threshold: 0.5, weight_tolerance_min_g: 500, max_parcels_per_order: 20 })).toEqual([]);
  });

  describe('sai số cân — chỉ Admin được chỉnh (01/12/2026)', () => {
    const saved = {
      version: 2,
      abnormal_weight_threshold: 0.2,
      fragile_cushion_mm: 5,
      default_prefer: 'fewest_parcels',
      require_scan: false,
    };

    it('Chủ cửa hàng đổi 1 trong 3 mức → 403, không ghi gì', async () => {
      for (const dto of [{ abnormal_weight_threshold: 0.5 }, { weight_tolerance_min_g: 100 }, { weight_tolerance_max_g: 900 }]) {
        const m = model(saved);
        const service = new PackingSettingsService(m as never, connection as never);
        await expect(service.update(dto, userId, UserRole.STORE_OWNER)).rejects.toMatchObject({
          errorCode: PACKING_ERROR_CODES.TOLERANCE_ADMIN_ONLY,
        });
        expect(m.create).not.toHaveBeenCalled();
      }
    });

    it('Chủ cửa hàng gửi lại đúng giá trị đang dùng + đổi quy tắc khác → lưu được', async () => {
      const m = model(saved);
      await new PackingSettingsService(m as never, connection as never).update(
        { abnormal_weight_threshold: 0.2, weight_tolerance_min_g: null, require_scan: true },
        userId,
        UserRole.STORE_OWNER,
      );
      const [[created]] = m.create.mock.calls[0] as [[Record<string, unknown>]];
      expect(created).toMatchObject({ abnormal_weight_threshold: 0.2, weight_tolerance_min_g: null, require_scan: true });
    });

    it('Admin đặt sàn và trần; không gửi thì giữ, null thì bỏ; sàn > trần → 400', async () => {
      const withBounds = { ...saved, weight_tolerance_min_g: 50, weight_tolerance_max_g: 300 };
      const m = model(withBounds);
      const service = new PackingSettingsService(m as never, connection as never);
      await service.update({ weight_tolerance_max_g: null }, userId, UserRole.ADMIN);
      const [[created]] = m.create.mock.calls[0] as [[Record<string, unknown>]];
      expect(created).toMatchObject({ weight_tolerance_min_g: 50, weight_tolerance_max_g: null });
      await expect(service.update({ weight_tolerance_min_g: 400 }, userId, UserRole.ADMIN)).rejects.toMatchObject({
        errorCode: PACKING_ERROR_CODES.TOLERANCE_INVALID,
      });
    });
  });

  describe('require_seal_photo (13/11/2026)', () => {
    const KEYS = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'] as const;
    const saved = KEYS.map((k) => process.env[k]);
    const unset = (k: string): void => {
      Reflect.deleteProperty(process.env, k);
    };
    afterEach(() => {
      KEYS.forEach((k, i) => {
        const v = saved[i];
        if (v === undefined) unset(k);
        else process.env[k] = v;
      });
    });

    it('bản lưu cũ thiếu trường → false; bật khi chưa có Cloudinary → 409, có thì lưu', async () => {
      const old = new PackingSettingsService(model({ version: 2, require_scan: false }) as never, connection as never);
      expect((await old.get()).requireSealPhoto).toBe(false);

      KEYS.forEach(unset);
      const m = model(null);
      const service = new PackingSettingsService(m as never, connection as never);
      await expect(service.update({ require_seal_photo: true }, userId, UserRole.ADMIN)).rejects.toMatchObject({
        errorCode: PACKING_ERROR_CODES.SEAL_PHOTO_STORAGE_MISSING,
      });
      expect(m.create).not.toHaveBeenCalled();

      KEYS.forEach((k) => (process.env[k] = 'x'));
      await service.update({ require_seal_photo: true }, userId, UserRole.ADMIN);
      const [[created]] = m.create.mock.calls[0] as [[Record<string, unknown>]];
      expect(created).toMatchObject({ require_seal_photo: true });
    });
  });

  it('expected_version lệch → PACKING_SETTINGS_CONFLICT', async () => {
    const service = new PackingSettingsService(model(null) as never, connection as never);
    await expect(service.update({ expected_version: 4 }, userId, UserRole.ADMIN)).rejects.toMatchObject({
      errorCode: PACKING_ERROR_CODES.SETTINGS_CONFLICT,
    });
  });

  describe('guide_style_prompt (09/11/2026)', () => {
    const saved = { version: 2, abnormal_weight_threshold: 0.2, fragile_cushion_mm: 5, default_prefer: 'fewest_parcels' };

    it('bản lưu cũ thiếu trường → văn phong mặc định', async () => {
      const s = await new PackingSettingsService(model(saved) as never, connection as never).get();
      expect(s.guideStylePrompt).toBe(DEFAULT_GUIDE_STYLE_PROMPT);
      expect(s.guideStylePromptIsDefault).toBe(true);
    });

    it('đã lưu văn bản riêng → trả văn bản đó, isDefault false', async () => {
      const m = model({ ...saved, guide_style_prompt: '- Giọng thân thiện.' });
      const s = await new PackingSettingsService(m as never, connection as never).get();
      expect(s.guideStylePrompt).toBe('- Giọng thân thiện.');
      expect(s.guideStylePromptIsDefault).toBe(false);
    });

    it('lưu: chuỗi được trim; không gửi thì giữ bản riêng; null thì về mặc định', async () => {
      const fresh = model(null);
      await new PackingSettingsService(fresh as never, connection as never).update(
        { guide_style_prompt: '  - Giọng thân thiện.  ' },
        userId,
        UserRole.ADMIN,
      );
      expect((fresh.create.mock.calls[0] as [[Record<string, unknown>]])[0][0].guide_style_prompt).toBe('- Giọng thân thiện.');

      const custom = model({ ...saved, guide_style_prompt: '- Riêng.' });
      const service = new PackingSettingsService(custom as never, connection as never);
      await service.update({ require_scan: true }, userId, UserRole.ADMIN);
      await service.update({ guide_style_prompt: null }, userId, UserRole.ADMIN);
      const calls = custom.create.mock.calls as [[Record<string, unknown>]][];
      expect(calls[0]?.[0][0].guide_style_prompt).toBe('- Riêng.');
      expect(calls[1]?.[0][0].guide_style_prompt).toBeNull();
    });

    it('chưa ai lưu, sửa trường khác → vẫn lưu null (không chép mặc định vào DB)', async () => {
      const m = model(null);
      await new PackingSettingsService(m as never, connection as never).update({ require_scan: true }, userId, UserRole.ADMIN);
      expect((m.create.mock.calls[0] as [[Record<string, unknown>]])[0][0].guide_style_prompt).toBeNull();
    });
  });
});

describe('PackerAssignmentService', () => {
  const packerA = new Types.ObjectId();
  const packerB = new Types.ObjectId();
  const planId = new Types.ObjectId();
  let userModel: { exists: jest.Mock; find: jest.Mock };
  let planModel: { findOneAndUpdate: jest.Mock; aggregate: jest.Mock };
  let notify: jest.Mock;
  let service: PackerAssignmentService;

  beforeEach(() => {
    userModel = {
      exists: jest.fn().mockResolvedValue({ _id: packerA }),
      find: jest.fn().mockReturnValue({
        select: () => ({ sort: () => ({ lean: () => Promise.resolve([{ _id: packerA }, { _id: packerB }]) }) }),
      }),
    };
    planModel = {
      findOneAndUpdate: jest.fn((_f: unknown, u: { $set: { assigned_packer_id: Types.ObjectId } }) =>
        Promise.resolve({ _id: planId, order_group_id: new Types.ObjectId(), parcels: [], assigned_packer_id: u.$set.assigned_packer_id }),
      ),
      aggregate: jest.fn().mockResolvedValue([{ _id: packerA, count: 3, last: new Date() }]),
    };
    notify = jest.fn().mockResolvedValue({});
    service = new PackerAssignmentService(planModel as never, userModel as never, { notify } as never);
  });

  it('tính lại: giữ người đóng của lần trước nếu còn là Packaging Staff hoạt động', async () => {
    const plan = await service.assignOnReady(planId, packerA);
    expect(String(plan?.assigned_packer_id)).toBe(String(packerA));
    expect(planModel.aggregate).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ recipientUserId: String(packerA) }));
  });

  describe('reassignOrphans (31/10/2026)', () => {
    const orphan = new Types.ObjectId();
    const onLeave = new Types.ObjectId();
    const kept = new Types.ObjectId();
    function setup(plans: { _id: Types.ObjectId; assigned_packer_id: Types.ObjectId | null }[], available: Types.ObjectId[]): void {
      const lean = (v: unknown): { lean: () => Promise<unknown> } => ({ lean: () => Promise.resolve(v) });
      (planModel as unknown as { find: jest.Mock }).find = jest.fn(() => ({
        select: () => ({ sort: () => ({ limit: () => lean(plans) }) }),
      }));
      userModel.find = jest.fn((filter: { $and?: unknown }) =>
        filter.$and
          ? { select: () => ({ lean: () => Promise.resolve(available.map((_id) => ({ _id }))), sort: () => lean(available.map((_id) => ({ _id }))) }) }
          : { select: () => lean([]) },
      );
      (userModel as unknown as { findById: jest.Mock }).findById = jest.fn(() => ({ select: () => lean({ name: 'B' }) }));
      planModel.aggregate = jest.fn().mockResolvedValue([]);
    }

    it('giao lại kế hoạch chưa có người và kế hoạch của người nghỉ phép; giữ người còn nhận việc', async () => {
      setup(
        [
          { _id: orphan, assigned_packer_id: null },
          { _id: planId, assigned_packer_id: onLeave },
          { _id: new Types.ObjectId(), assigned_packer_id: kept },
        ],
        [kept, packerB],
      );
      expect(await service.reassignOrphans()).toBe(2);
      const filters = (planModel.findOneAndUpdate.mock.calls as unknown[][]).map((c) => c[0] as Record<string, unknown>);
      expect(filters).toEqual([
        expect.objectContaining({ _id: orphan, assigned_packer_id: null }),
        expect.objectContaining({ _id: planId, assigned_packer_id: onLeave }),
      ]);
    });

    it('không có Packaging Staff nào nhận việc → không đổi gì', async () => {
      setup([{ _id: orphan, assigned_packer_id: null }], []);
      expect(await service.reassignOrphans()).toBe(0);
      expect(planModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('người khác vừa nhận kế hoạch (ghi có điều kiện không khớp) → không đếm', async () => {
      setup([{ _id: orphan, assigned_packer_id: null }], [packerB]);
      planModel.findOneAndUpdate.mockResolvedValue(null);
      expect(await service.reassignOrphans()).toBe(0);
    });
  });

  it('lần đầu: chọn Packaging Staff ít kế hoạch đang mở nhất', async () => {
    const plan = await service.assignOnReady(planId, null);
    expect(String(plan?.assigned_packer_id)).toBe(String(packerB));
    const [filter] = userModel.find.mock.calls[0] as [{ role: UserRole }];
    expect(filter.role).toBe(UserRole.PACKAGING_STAFF);
  });

  it('không có Packaging Staff → để trống, không lỗi', async () => {
    userModel.find.mockReturnValue({ select: () => ({ sort: () => ({ lean: () => Promise.resolve([]) }) }) });
    expect(await service.assignOnReady(planId, null)).toBeNull();
  });

  it('gán tay người không phải Packaging Staff → PACKING_PACKER_INVALID', async () => {
    userModel.exists.mockResolvedValue(null);
    await expect(
      service.assign({ _id: planId } as never, 'manual', new Types.ObjectId().toString()),
    ).rejects.toMatchObject({ errorCode: PACKING_ERROR_CODES.PACKER_INVALID });
  });

  it('listPackers: chỉ Packaging Staff đang hoạt động, kèm số kế hoạch đang mở (tách theo bước), tìm có escape regex', async () => {
    planModel.aggregate.mockResolvedValueOnce([
      { _id: { packer: packerA, status: 'ready' }, count: 2 },
      { _id: { packer: packerA, status: 'approved' }, count: 1 },
    ]);
    userModel.find.mockReturnValue({
      select: () => ({
        sort: () => ({
          lean: () =>
            Promise.resolve([
              { _id: packerA, name: 'An', email: 'an@x.vn' },
              { _id: packerB, name: 'Bình', email: 'binh@x.vn' },
            ]),
        }),
      }),
    });
    const list = await service.listPackers('a.(');
    expect(list).toEqual([
      { staffId: String(packerA), fullName: 'An', email: 'an@x.vn', activeWorkload: 3, workloadByStatus: { ready: 2, approved: 1, packing: 0 }, onLeave: false, onLeaveUntil: null },
      { staffId: String(packerB), fullName: 'Bình', email: 'binh@x.vn', activeWorkload: 0, workloadByStatus: { ready: 0, approved: 0, packing: 0 }, onLeave: false, onLeaveUntil: null },
    ]);
    const [filter] = userModel.find.mock.calls[0] as [{ role: UserRole; $or: { name: { $regex: string } }[] }];
    expect(filter.role).toBe(UserRole.PACKAGING_STAFF);
    expect(filter.$or[0]?.name.$regex).toBe(String.raw`a\.\(`);
  });
});

describe('PackingReportService', () => {
  const staff = new Types.ObjectId();
  const orderA = new Types.ObjectId();
  const orderB = new Types.ObjectId();
  const t0 = new Date('2026-10-01T08:00:00Z').getTime();
  const at = (minutes: number): Date => new Date(t0 + minutes * 60_000);

  const parcel = (orderId: Types.ObjectId, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    order_id: orderId,
    status: 'sealed',
    box: { price_vnd: 5000 },
    materials_cost_vnd: 500,
    is_abnormal: false,
    weighings: [],
    reviews: [],
    ...extra,
  });

  const plans = [
    {
      approved_at: at(0),
      packing_started_at: at(10),
      packed_at: at(30),
      packed_by: staff,
      pack_mode: 'scan',
      adjustments: [],
      issues: [],
      orders: [{ order_id: orderA, status: 'ok', lower_bound_parcels: 1 }],
      // AOFP-763 — kiện túi có 2 loại hàng: giày 20³, áo 10³ (thể tích 8 : 1).
      item_profiles: [
        { sku: 'AO', product_category: 't_shirt' },
        { sku: 'GIAY', product_category: 'shoes' },
      ],
      parcels: [
        parcel(orderA, {
          box: { price_vnd: 5000, kind: 'mailer' },
          placements: [
            { sku: 'AO', dx: 10, dy: 10, dz: 10, order_id: null },
            { sku: 'GIAY', dx: 20, dy: 20, dz: 20, order_id: null },
          ],
        }),
      ],
    },
    {
      approved_at: at(0),
      packing_started_at: at(20),
      packed_at: at(30),
      packed_by: staff,
      pack_mode: 'quick',
      adjustments: [{ kind: 'change_box' }],
      issues: [],
      orders: [{ order_id: orderB, status: 'ok', lower_bound_parcels: 1 }],
      parcels: [
        parcel(orderB, { is_abnormal: true, reviews: [{ action: 'accept' }] }),
        parcel(orderB),
        parcel(orderB, { status: 'voided' }),
      ],
    },
  ];

  function service(): PackingReportService {
    const issuePlans = [
      { issues: [{ issue: 'damaged', at: at(5), by: staff }, { issue: 'missing', at: new Date('2020-01-01'), by: staff }] },
    ];
    const planModel = {
      find: jest.fn()
        .mockReturnValueOnce({ select: () => ({ lean: () => Promise.resolve(plans) }) })
        .mockReturnValueOnce({ select: () => ({ lean: () => Promise.resolve(issuePlans) }) }),
    };
    const userModel = {
      find: jest.fn().mockReturnValue({ select: () => ({ lean: () => Promise.resolve([{ _id: staff, name: 'Lan' }]) }) }),
    };
    return new PackingReportService(planModel as never, userModel as never, { distinct: jest.fn().mockResolvedValue([]) } as never);
  }

  it('tính thời gian, tỷ lệ lệch cân, duyệt nguyên vẹn, đạt tối thiểu, quét kiểm, theo nhân viên', async () => {
    const r = await service().summary('2026-09-01T00:00:00Z', '2026-10-05T00:00:00Z');
    expect(r.groups).toBe(2);
    expect(r.parcels).toBe(3); // kiện đã tháo (voided) không tính
    expect(r.avgWaitMinutes).toBe(15);
    expect(r.avgPackMinutes).toBe(15);
    expect(r.heldRate).toBe(0.333);
    expect(r.acceptedDespiteDeviation).toBe(1);
    expect(r.approvedIntactRate).toBe(0.5);
    expect(r.minimalParcelRate).toBe(0.5);
    expect(r.scanRate).toBe(0.5);
    expect(r.sealPhotoRate).toBe(0); // kiện mẫu không có ảnh niêm phong
    expect(r.packagingCostVnd).toBe(3 * 5500);
    expect(r.issues).toEqual({ damaged: 1, missing: 0, wrongItem: 0 }); // sự cố ngoài khoảng ngày không tính
    expect(r.byStaff).toEqual([
      expect.objectContaining({ name: 'Lan', groups: 2, parcels: 3, heldParcels: 1, quickPackGroups: 1 }),
    ]);
  });

  it('AOFP-763 — theo loại hàng: chia theo thể tích, kế hoạch cũ về nhóm chưa rõ loại, tổng các loại bằng tổng kỳ', async () => {
    const r = await service().summary('2026-09-01T00:00:00Z', '2026-10-05T00:00:00Z');
    expect(r.byCategory).toEqual([
      { category: 'unknown', orders: 1, parcels: 2, packagingCostVnd: 11_000, avgPerOrderVnd: 11_000, mailerRate: 0 },
      { category: 'shoes', orders: 1, parcels: 1, packagingCostVnd: 4_889, avgPerOrderVnd: 4_889, mailerRate: 1 },
      { category: 't_shirt', orders: 1, parcels: 1, packagingCostVnd: 611, avgPerOrderVnd: 611, mailerRate: 1 },
    ]);
    expect(r.byCategory.reduce((sum, c) => sum + c.packagingCostVnd, 0)).toBe(r.packagingCostVnd);
  });

  it('khoảng ngày sai → PACKING_INVALID_DATE_RANGE', async () => {
    await expect(service().summary('2026-10-05T00:00:00Z', '2026-10-01T00:00:00Z')).rejects.toMatchObject({
      errorCode: PACKING_ERROR_CODES.INVALID_DATE_RANGE,
    });
  });
});
