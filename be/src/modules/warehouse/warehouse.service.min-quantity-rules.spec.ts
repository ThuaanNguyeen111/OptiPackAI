import { Types } from 'mongoose';
import { WarehouseService } from './warehouse.service';
import { WAREHOUSE_ERROR_CODES } from './warehouse.errors';

//!=============================================
// 07/12/2026 (10.7) — luật mức tối thiểu ↔ sức chứa ô.
// 10/12/2026 (Thuận chốt) — bỏ ngưỡng nhập tay (cố định 5); sức chứa ô khu lấy hàng ≤ 30, khu dự trữ ≤ 500.
//!=============================================
describe('WarehouseService — luật mức tối thiểu (10.7)', () => {
  const warehouseId = new Types.ObjectId();
  const pickZone = new Types.ObjectId();
  const reserveZone = new Types.ObjectId();
  const binCap50 = new Types.ObjectId();
  const binNoCap = new Types.ObjectId();
  const binReserve = new Types.ObjectId();
  const bins = [
    { _id: binCap50, warehouse_id: warehouseId, zone_id: pickZone, bin_code: 'KA-1', capacity: 50, is_active: true },
    { _id: binNoCap, warehouse_id: warehouseId, zone_id: pickZone, bin_code: 'KA-2', capacity: null, is_active: true },
    { _id: binReserve, warehouse_id: warehouseId, zone_id: reserveZone, bin_code: 'KD-1', capacity: 500, is_active: true },
  ];
  const zones = [
    { _id: pickZone, warehouse_id: warehouseId, zone_code: 'KA', zone_type: 'pick', is_active: true },
    { _id: reserveZone, warehouse_id: warehouseId, zone_code: 'KD', zone_type: 'reserve', is_active: true },
  ];
  let rows: { _id: Types.ObjectId; warehouse_id: Types.ObjectId; bin_location_id: Types.ObjectId; seller_sku: string; master_sku: string; min_quantity: number | null }[];
  let assignmentUpdate: jest.Mock;
  let binUpdate: jest.Mock;
  let zoneUpdate: jest.Mock;
  let service: WarehouseService;

  const chain = (value: () => unknown): Record<string, unknown> => {
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'session', 'sort', 'limit']) q[m] = (): unknown => q;
    q.lean = (): Promise<unknown> => Promise.resolve(value());
    q.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown): Promise<unknown> => Promise.resolve(value()).then(res, rej);
    return q;
  };
  const ids = (v: unknown): string[] | null =>
    v && typeof v === 'object' && '$in' in v ? (v as { $in: Types.ObjectId[] }).$in.map(String) : v instanceof Types.ObjectId ? [String(v)] : null;
  const row = (bin: Types.ObjectId, min: number | null): (typeof rows)[number] => ({
    _id: new Types.ObjectId(), warehouse_id: warehouseId, bin_location_id: bin, seller_sku: 'AT-M', master_sku: 'AT-M', min_quantity: min,
  });

  beforeEach(() => {
    assignmentUpdate = jest.fn((f: { _id: Types.ObjectId }) => Promise.resolve(rows.find((r) => r._id.equals(f._id)) ?? null));
    binUpdate = jest.fn().mockResolvedValue({});
    zoneUpdate = jest.fn((id: string) => Promise.resolve(zones.find((z) => String(z._id) === id) ?? null));
    const assignmentModel = {
      findOne: jest.fn((f: { _id: string }) => Promise.resolve(rows.find((r) => String(r._id) === f._id) ?? null)),
      findOneAndUpdate: assignmentUpdate,
      aggregate: jest.fn().mockResolvedValue([]), // ô đang trống
      find: jest.fn((f: { bin_location_id: unknown; min_quantity?: unknown }) =>
        chain(() => {
          const binIn = ids(f.bin_location_id);
          return rows.filter((r) => (!binIn || binIn.includes(String(r.bin_location_id))) && (!f.min_quantity || r.min_quantity !== null));
        }),
      ),
    };
    const binModel = {
      findById: jest.fn((id: unknown) => chain(() => bins.find((b) => String(b._id) === String(id)) ?? null)),
      find: jest.fn((f: { zone_id?: unknown; _id?: unknown }) =>
        chain(() => bins.filter((b) => (!ids(f.zone_id) || ids(f.zone_id)?.includes(String(b.zone_id))) && (!ids(f._id) || ids(f._id)?.includes(String(b._id))))),
      ),
      updateOne: binUpdate,
    };
    const zoneModel = {
      findById: jest.fn((id: unknown) => chain(() => zones.find((z) => String(z._id) === String(id)) ?? null)),
      findByIdAndUpdate: zoneUpdate,
    };
    service = new WarehouseService(
      { findById: jest.fn().mockResolvedValue({ _id: warehouseId, warehouse_code: 'WH-01', is_active: true }) } as never,
      zoneModel as never,
      binModel as never,
      assignmentModel as never,
      {} as never, {} as never, {} as never, {} as never,
      { create: jest.fn().mockResolvedValue([{}]) } as never,
      { find: jest.fn(() => chain(() => [])) } as never,
    );
  });

  // 10/12/2026 (Thuận chốt) — bỏ ngưỡng nhập tay: ô lấy hàng dùng ngưỡng cố định 5.
  describe('ngưỡng bổ sung cố định (10/12/2026)', () => {
    it.each([10, 20, null])('đặt ngưỡng %p → 400 WH_MIN_QUANTITY_FIXED, không lưu', async (min) => {
      rows = [row(binCap50, null)];
      await expect(service.setMinQuantity(warehouseId.toString(), String(rows[0]?._id), min)).rejects.toMatchObject({
        errorCode: WAREHOUSE_ERROR_CODES.MIN_QUANTITY_FIXED,
        details: { fixedBelow: 5 },
      });
      expect(assignmentUpdate).not.toHaveBeenCalled();
    });
  });

  // 10/12/2026 (Thuận chốt) — sức chứa 1 ô: khu lấy hàng ≤ 30, khu dự trữ ≤ 500.
  describe('sức chứa tối đa của ô (10/12/2026)', () => {
    beforeEach(() => {
      rows = [];
    });

    it('ô khu lấy hàng: 30 → cho; 31 hoặc 100.000 → 400 WH_BIN_CAPACITY_LIMIT, không lưu', async () => {
      await service.updateBin(binCap50.toString(), { capacity: 30 });
      expect(binUpdate).toHaveBeenCalledWith({ _id: binCap50 }, { $set: { capacity: 30 } });
      binUpdate.mockClear();
      await expect(service.updateBin(binCap50.toString(), { capacity: 31 })).rejects.toMatchObject({
        errorCode: WAREHOUSE_ERROR_CODES.BIN_CAPACITY_LIMIT,
        details: { zoneType: 'pick', capacity: 31, max: 30, binCode: 'KA-1' },
      });
      await expect(service.updateBin(binCap50.toString(), { capacity: 100000 })).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.BIN_CAPACITY_LIMIT });
      expect(binUpdate).not.toHaveBeenCalled();
    });

    it('ô khu dự trữ: 500 → cho; 501 → 400 WH_BIN_CAPACITY_LIMIT', async () => {
      await service.updateBin(binReserve.toString(), { capacity: 500 });
      expect(binUpdate).toHaveBeenCalledWith({ _id: binReserve }, { $set: { capacity: 500 } });
      await expect(service.updateBin(binReserve.toString(), { capacity: 501 })).rejects.toMatchObject({
        errorCode: WAREHOUSE_ERROR_CODES.BIN_CAPACITY_LIMIT,
        details: { zoneType: 'reserve', max: 500 },
      });
    });
  });

  describe('(e) đổi khu sang dự trữ', () => {
    it('10/12/2026 — không đổi khu sang dự trữ nữa (Khu lưu trữ nằm ngoài kệ) → 400 WH_RESERVE_ZONE_RETIRED', async () => {
      rows = [row(binCap50, 20)];
      await expect(service.updateZone(pickZone.toString(), { zone_type: 'reserve' })).rejects.toMatchObject({
        errorCode: WAREHOUSE_ERROR_CODES.RESERVE_ZONE_RETIRED,
      });
      expect(zoneUpdate).not.toHaveBeenCalled();
    });
  });
});
