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
    updateMany = jest.fn().mockResolvedValue({});
    const assignmentModel = {
      findOne: jest.fn((f: { _id: Types.ObjectId }) => Promise.resolve(rows.find((r) => String(r._id) === String(f._id)) ?? null)),
      findOneAndUpdate: jest.fn((f: { _id: Types.ObjectId }, u: { $inc?: { quantity_on_hand: number } }) => {
        const r = rows.find((x) => String(x._id) === String(f._id));
        if (r && u.$inc) r.quantity_on_hand = (r.quantity_on_hand as number) + u.$inc.quantity_on_hand;
        return Promise.resolve(r ? { ...r } : null);
      }),
      updateMany,
      aggregate: jest.fn().mockResolvedValue([]), // sức chứa: ô lấy hàng đang trống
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
      { find: jest.fn(() => chain(() => [{ _id: reserveZone }])) } as never,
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

    it('chưa xác nhận → 409 WH_RESERVE_HAS_SAME_SKU kèm ô dự trữ + số lượng, không cộng tồn', async () => {
      await expect(receive(pickBin)).rejects.toMatchObject({
        errorCode: WAREHOUSE_ERROR_CODES.RESERVE_HAS_SAME_SKU,
        details: { sku: 'QUAN-32', reserveBins: [{ binCode: 'KD-1', quantity: 500 }] },
      });
      expect(rows[0]?.quantity_on_hand).toBe(0);
    });

    it('xác nhận đúng là hàng mới từ NCC → cho nhập', async () => {
      await receive(pickBin, { confirm_new_stock: true });
      expect(rows[0]?.quantity_on_hand).toBe(50);
    });

    it('nhập thẳng vào khu dự trữ → không hỏi', async () => {
      await receive(reserveBin1);
      expect(rows[1]?.quantity_on_hand).toBe(550);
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
});
