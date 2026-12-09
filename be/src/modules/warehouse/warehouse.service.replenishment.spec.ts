import { Types } from 'mongoose';
import { WarehouseService } from './warehouse.service';
import { WAREHOUSE_ERROR_CODES } from './warehouse.errors';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { UserRole } from '../../common/enums/user-role.enum';

//!=============================================
// 06/12/2026 — khu dự trữ + bổ sung hàng sang khu lấy hàng.
//!=============================================
describe('WarehouseService — khu dự trữ / bổ sung hàng', () => {
  const warehouseId = new Types.ObjectId();
  const reserveZone = new Types.ObjectId();
  const pickBin = new Types.ObjectId();
  const reserveBin1 = new Types.ObjectId();
  const reserveBin2 = new Types.ObjectId();
  const photo = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/receipts/pn.jpg';

  const allBins = [
    { _id: pickBin, warehouse_id: warehouseId, zone_id: new Types.ObjectId(), bin_code: 'KA-1', capacity: 100, pick_sequence: 1 },
    { _id: reserveBin1, warehouse_id: warehouseId, zone_id: reserveZone, bin_code: 'KD-1', capacity: 1000 /* 10.15: ô phải có sức chứa */, pick_sequence: 9 },
    { _id: reserveBin2, warehouse_id: warehouseId, zone_id: reserveZone, bin_code: 'KD-2', capacity: 1000 /* 10.15: ô phải có sức chứa */, pick_sequence: 8 },
  ];
  const row = (bin: Types.ObjectId, qty: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    _id: new Types.ObjectId(),
    warehouse_id: warehouseId,
    bin_location_id: bin,
    platform: 'lazada',
    shop_id: 'shop-1',
    seller_sku: 'QUAN-32',
    master_sku: 'QUAN-32',
    quantity_on_hand: qty,
    min_quantity: null,
    replenish_notified_at: null,
    ...extra,
  });

  let rows: Record<string, unknown>[];
  let notify: jest.Mock;
  let updateMany: jest.Mock;
  let reservedByKey: Map<string, number>; // 09/12/2026 — số đang giữ cho đơn theo khóa tồn (M:<master>)
  let service: WarehouseService;

  const chain = (value: () => unknown): Record<string, unknown> => {
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'session', 'sort', 'limit']) q[m] = (): unknown => q;
    q.lean = (): Promise<unknown> => Promise.resolve(value());
    return q;
  };
  const inIds = (v: unknown): string[] | null =>
    v && typeof v === 'object' && '$in' in v ? (v as { $in: Types.ObjectId[] }).$in.map(String) : null;

  beforeEach(() => {
    notify = jest.fn().mockResolvedValue({});
    reservedByKey = new Map();
    updateMany = jest.fn().mockResolvedValue({});
    const assignmentModel = {
      findOne: jest.fn((f: Record<string, unknown>) => {
        // .lean() cho restockSku (Nhập thêm); await thẳng cho phiếu nhập lô.
        const found = (): Record<string, unknown> | null => rows.find((r) => String(r._id) === String(f._id)) ?? null;
        if (f._id) return Object.assign(Promise.resolve(found()), { lean: () => Promise.resolve(found()) });
        // 09/12/2026 — tìm dòng tồn cùng mã ở khu dự trữ (stockFilterFor theo master_sku).
        const binIn = inIds(f.bin_location_id);
        return Promise.resolve(rows.find((r) => (!binIn || binIn.includes(String(r.bin_location_id))) && r.master_sku === ((f.$or as { master_sku?: string }[] | undefined)?.[0]?.master_sku ?? f.master_sku)) ?? null);
      }),
      create: jest.fn((docs: Record<string, unknown>[]) => {
        rows.push(...docs.map((d) => ({ min_quantity: null, replenish_notified_at: null, ...d })));
        return Promise.resolve(docs);
      }),
      findOneAndUpdate: jest.fn((f: { _id: Types.ObjectId }, u: { $inc?: { quantity_on_hand: number } }) => {
        const r = rows.find((x) => String(x._id) === String(f._id));
        if (r && u.$inc) r.quantity_on_hand = (r.quantity_on_hand as number) + u.$inc.quantity_on_hand;
        return Promise.resolve(r ? { ...r } : null);
      }),
      updateMany,
      // sức chứa: cộng tồn các dòng trong ô
      aggregate: jest.fn((pipeline: { $match?: { bin_location_id?: Types.ObjectId } }[]) => {
        const bin = pipeline[0]?.$match?.bin_location_id;
        const total = rows.filter((x) => bin && String(x.bin_location_id) === String(bin)).reduce((sum, x) => sum + Math.max(0, x.quantity_on_hand as number), 0);
        return Promise.resolve(total > 0 ? [{ total }] : []);
      }),
      find: jest.fn((f: Record<string, unknown>) =>
        chain(() => {
          const binIn = inIds(f.bin_location_id);
          const idIn = inIds(f._id);
          return rows.filter((r) => {
            if (binIn && !binIn.includes(String(r.bin_location_id))) return false;
            if (!binIn && f.bin_location_id instanceof Types.ObjectId && !f.bin_location_id.equals(r.bin_location_id as Types.ObjectId)) return false;
            if (f.quantity_on_hand && (r.quantity_on_hand as number) <= 0) return false;
            if (f.min_quantity && r.min_quantity === null) return false;
            if (idIn && !idIn.includes(String(r._id))) return false;
            if ('replenish_notified_at' in f && f.replenish_notified_at === null && r.replenish_notified_at !== null) return false;
            if (typeof f.bin_location_id === 'object' && f.bin_location_id !== null && '$ne' in f.bin_location_id) return false; // "mã ở ô khác": không dùng ở đây
            return true;
          });
        }),
      ),
    };
    const binModel = {
      find: jest.fn((f: Record<string, unknown>) => {
        const zoneIn = inIds(f.zone_id);
        const idIn = inIds(f._id);
        const result = allBins.filter((b) => (!zoneIn || zoneIn.includes(String(b.zone_id))) && (!idIn || idIn.includes(String(b._id))));
        return chain(() => result);
      }),
      findById: jest.fn((id: unknown) => chain(() => allBins.find((b) => String(b._id) === String(id)) ?? null)),
    };
    const session = { withTransaction: jest.fn(async (fn: () => Promise<unknown>) => fn()), endSession: jest.fn() };
    service = new WarehouseService(
      {
        findById: jest.fn().mockResolvedValue({ _id: warehouseId, warehouse_code: 'WH-01', is_active: true }),
        find: jest.fn(() => chain(() => [{ _id: warehouseId, warehouse_code: 'WH-01' }])),
      } as never,
      {
        find: jest.fn(() => chain(() => [{ _id: reserveZone }])),
        findById: jest.fn((id: unknown) => chain(() => ({ zone_type: String(id) === String(reserveZone) ? 'reserve' : 'pick' }))),
      } as never,
      binModel as never,
      assignmentModel as never,
      {} as never,
      {} as never,
      { startSession: jest.fn().mockResolvedValue(session) } as never,
      {} as never,
      { create: jest.fn().mockResolvedValue([{}]) } as never,
      { find: jest.fn(() => chain(() => [])) } as never,
      undefined,
      { create: jest.fn((d: Record<string, unknown>[]) => Promise.resolve(d)) } as never,
      undefined,
      undefined,
      { notify } as never,
      { get: jest.fn(() => ({ reservedInWarehouse: jest.fn((_wh: unknown, keys: string[]) => Promise.resolve(new Map(keys.filter((k) => reservedByKey.has(k)).map((k) => [k, reservedByKey.get(k) ?? 0])))) })) } as never,
    );
  });

  describe('nhập lô mới vào ô lấy hàng khi khu dự trữ còn cùng mã', () => {
    beforeEach(() => {
      rows = [row(pickBin, 0), row(reserveBin1, 500)];
    });
    const receive = (bin: Types.ObjectId, extra: Record<string, unknown> = {}): Promise<unknown> =>
      service.createReceipt(
        warehouseId.toString(),
        { document_photo_urls: [photo], lines: [{ assignment_id: String(rows.find((r) => String(r.bin_location_id) === String(bin))?._id), quantity: 50 }], ...extra },
        'u1',
      );

    it('09/12/2026 — phiếu nhập lô KHÔNG hỏi "hàng mới hay bổ sung" nữa → nhập thẳng vào ô lấy hàng', async () => {
      await receive(pickBin);
      expect(rows[0]?.quantity_on_hand).toBe(50);
    });

    it('"Nhập thêm" 1 dòng vẫn hỏi: chưa xác nhận → 409 WH_RESERVE_HAS_SAME_SKU kèm ô dự trữ + số lượng, không cộng; xác nhận → cho nhập', async () => {
      const id = String(rows[0]?._id);
      await expect(service.restockSku(warehouseId.toString(), id, 50, false, 'u1', { photoUrls: [photo] })).rejects.toMatchObject({
        errorCode: WAREHOUSE_ERROR_CODES.RESERVE_HAS_SAME_SKU,
        details: { sku: 'QUAN-32', reserveBins: [{ binCode: 'KD-1', quantity: 500 }] },
      });
      expect(rows[0]?.quantity_on_hand).toBe(0);
      await service.restockSku(warehouseId.toString(), id, 50, false, 'u1', { photoUrls: [photo], confirmNewStock: true });
      expect(rows[0]?.quantity_on_hand).toBe(50);
    });

    it('nhập thẳng vào khu dự trữ → không hỏi', async () => {
      rows = [row(pickBin, 0), row(reserveBin1, 400)];
      await receive(reserveBin1);
      expect(rows[1]?.quantity_on_hand).toBe(450);
    });

    it('09/12/2026 — khu dự trữ đang 500 (tối đa / mã) mà nhập thêm 50 → 409 WH_RESERVE_LIMIT, không cộng', async () => {
      await expect(receive(reserveBin1)).rejects.toMatchObject({
        errorCode: WAREHOUSE_ERROR_CODES.RESERVE_LIMIT,
        details: { limit: 500, current: 500, incoming: 50, remaining: 0 },
      });
      expect(rows[1]?.quantity_on_hand).toBe(500);
    });
  });

  describe('danh sách cần bổ sung + báo Warehouse Staff', () => {
    beforeEach(() => {
      rows = [row(pickBin, 5, { min_quantity: 20 }), row(reserveBin1, 60), row(reserveBin2, 50)];
    });

    it('ô lấy hàng ≤ mức tối thiểu → gợi ý chuyển từ khu dự trữ tới đầy ô (sức chứa 100)', async () => {
      const [s] = await service.replenishmentSuggestions(warehouseId.toString());
      expect(s).toMatchObject({ binCode: 'KA-1', quantityOnHand: 5, minQuantity: 20, targetQuantity: 100, suggestedQuantity: 95, reserveAvailable: 110 });
      // Không có sổ lô (test) → theo lộ trình: KD-2 (8) trước KD-1 (9).
      expect(s?.sources.map((x) => [x.binCode, x.quantity])).toEqual([
        ['KD-2', 50],
        ['KD-1', 45],
      ]);
    });

    it('09/12/2026 (b) — kệ còn 30 (trên ngưỡng 20) nhưng đơn đang giữ 45 → vẫn cần bổ sung, xếp lên đầu, ghi lý do', async () => {
      rows[0] = row(pickBin, 30, { min_quantity: 20 });
      reservedByKey.set('M:QUAN-32', 45);
      const [s] = await service.replenishmentSuggestions(warehouseId.toString());
      expect(s).toMatchObject({ binCode: 'KA-1', reasons: ['short_for_orders'], reservedForOrders: 45, pickOnHand: 30, targetQuantity: 100, suggestedQuantity: 70 });
    });

    it('09/12/2026 (b) — ô chưa đặt ngưỡng mà kệ không đủ cho đơn → vẫn vào danh sách (minQuantity null)', async () => {
      rows[0] = row(pickBin, 2);
      reservedByKey.set('M:QUAN-32', 5);
      const [s] = await service.replenishmentSuggestions(warehouseId.toString());
      expect(s).toMatchObject({ minQuantity: null, reasons: ['short_for_orders'], suggestedQuantity: 98 });
    });

    it('09/12/2026 — đơn giữ ít hơn tồn kệ và tồn trên ngưỡng → không cần bổ sung', async () => {
      rows[0] = row(pickBin, 30, { min_quantity: 20 });
      reservedByKey.set('M:QUAN-32', 10);
      await expect(service.replenishmentSuggestions(warehouseId.toString())).resolves.toEqual([]);
    });

    it('tồn còn trên mức tối thiểu → không có trong danh sách', async () => {
      rows[0] = row(pickBin, 21, { min_quantity: 20 });
      await expect(service.replenishmentSuggestions(warehouseId.toString())).resolves.toEqual([]);
    });

    it('báo Warehouse Staff 1 lần và đánh dấu đã báo', async () => {
      await expect(service.notifyReplenishmentNeeded()).resolves.toBe(1);
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({ recipientRole: UserRole.WAREHOUSE_STAFF, type: NotificationType.REPLENISHMENT_NEEDED }),
      );
      expect(updateMany).toHaveBeenLastCalledWith({ _id: { $in: [rows[0]?._id] } }, { $set: { replenish_notified_at: expect.any(Date) as unknown } });
      // Đã báo rồi → lượt sau không báo lại.
      rows[0] = { ...rows[0], replenish_notified_at: new Date() };
      notify.mockClear();
      await expect(service.notifyReplenishmentNeeded()).resolves.toBe(0);
      expect(notify).not.toHaveBeenCalled();
    });
  });

  //!=============================================
  // 09/12/2026 — phiếu nhập đổ đầy ô lấy hàng, phần dư vào khu dự trữ (tối đa 500 / mã); bấm "Bổ sung"; bảng khu dự trữ.
  //!=============================================
  describe('phiếu nhập vượt ô lấy hàng → phần dư vào khu dự trữ', () => {
    const receive = (quantity: number, extra: Record<string, unknown> = {}): Promise<unknown> =>
      service.createReceipt(
        warehouseId.toString(),
        { document_photo_urls: [photo], lines: [{ assignment_id: String(rows[0]?._id), quantity }], confirm_new_stock: true, ...extra },
        'u1',
      );

    it('ô KA-1 sức chứa 100 đang có 90, nhập 50 → KA-1 lên 100, ô dự trữ KD-1 của mã +40', async () => {
      rows = [row(pickBin, 90, { min_quantity: 20 }), row(reserveBin1, 100)];
      await receive(50);
      expect(rows[0]?.quantity_on_hand).toBe(100);
      expect(rows[1]?.quantity_on_hand).toBe(140);
    });

    it('mã chưa có ô dự trữ → tự gán ô dự trữ trống (theo lộ trình: KD-2 trước KD-1)', async () => {
      rows = [row(pickBin, 90, { min_quantity: 20 })];
      await receive(50);
      expect(rows[0]?.quantity_on_hand).toBe(100);
      expect(rows[1]).toMatchObject({ bin_location_id: reserveBin2, master_sku: 'QUAN-32', quantity_on_hand: 40 });
    });

    it('ô lấy hàng chưa đặt ngưỡng bổ sung → 409 WH_RESERVE_NEEDS_PICK_LEVELS, không cộng', async () => {
      rows = [row(pickBin, 90), row(reserveBin1, 100)];
      await expect(receive(50)).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.RESERVE_NEEDS_PICK_LEVELS, details: { overflow: 40 } });
      expect(rows[0]?.quantity_on_hand).toBe(90);
    });

    it('khu dự trữ hết ô trống (mã khác chiếm cả KD-1, KD-2) → 409 WH_RESERVE_NO_FREE_BIN', async () => {
      rows = [row(pickBin, 90, { min_quantity: 20 }), row(reserveBin1, 10, { master_sku: 'AO-1', seller_sku: 'AO-1' }), row(reserveBin2, 10, { master_sku: 'AO-2', seller_sku: 'AO-2' })];
      await expect(receive(50)).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.RESERVE_NO_FREE_BIN });
    });

    it('phần dư làm khu dự trữ vượt 500 → 409 WH_RESERVE_LIMIT, không cộng phần nào', async () => {
      rows = [row(pickBin, 90, { min_quantity: 20 }), row(reserveBin1, 480)];
      await expect(receive(50)).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.RESERVE_LIMIT, details: { current: 480, incoming: 40, remaining: 20 } });
      expect(rows[0]?.quantity_on_hand).toBe(90);
      expect(rows[1]?.quantity_on_hand).toBe(480);
    });

    it('force=true (nhân viên xếp vượt ô lấy hàng, hàng mềm ≤ +30%) → không chia, ô lấy hàng nhận hết', async () => {
      rows = [row(pickBin, 90, { min_quantity: 20 }), row(reserveBin1, 100)];
      await receive(20, { force: true });
      expect(rows[0]?.quantity_on_hand).toBe(110);
      expect(rows[1]?.quantity_on_hand).toBe(100);
    });
  });

  describe('bấm "Bổ sung" + bảng khu dự trữ', () => {
    it('ô KA-1 còn 5 (ngưỡng 20) → chuyển từ KD-2 50 rồi KD-1 45 lên đầy 100', async () => {
      rows = [row(pickBin, 5, { min_quantity: 20 }), row(reserveBin1, 60), row(reserveBin2, 50)];
      const transfer = jest.spyOn(service, 'transferStock').mockResolvedValue({} as never);
      const result = await service.confirmReplenishment(warehouseId.toString(), String(rows[0]?._id), 'u1');
      expect(transfer.mock.calls.map((c) => [c[1], c[2].to_bin_location_id, c[2].quantity])).toEqual([
        [String(rows[2]?._id), pickBin.toString(), 50],
        [String(rows[1]?._id), pickBin.toString(), 45],
      ]);
      expect(result).toMatchObject({ binCode: 'KA-1', moved: 95 });
    });

    it('ô chưa xuống dưới ngưỡng → 409 WH_NOTHING_TO_REPLENISH', async () => {
      rows = [row(pickBin, 30, { min_quantity: 20 }), row(reserveBin1, 60)];
      await expect(service.confirmReplenishment(warehouseId.toString(), String(rows[0]?._id), 'u1')).rejects.toMatchObject({
        errorCode: WAREHOUSE_ERROR_CODES.NOTHING_TO_REPLENISH,
      });
    });

    it('bảng khu dự trữ: tồn / tối đa 500 / còn chỗ / trạng thái', async () => {
      rows = [row(pickBin, 5), row(reserveBin1, 3), row(reserveBin2, 500, { master_sku: 'AO-1', seller_sku: 'AO-1' })];
      await expect(service.reserveStock(warehouseId.toString())).resolves.toEqual([
        expect.objectContaining({ masterSku: 'AO-1', binCode: 'KD-2', quantityOnHand: 500, maxQuantity: 500, freeSpace: 0, status: 'full' }),
        expect.objectContaining({ masterSku: 'QUAN-32', binCode: 'KD-1', quantityOnHand: 3, freeSpace: 497, status: 'low' }),
      ]);
    });
  });
});
