import { Types } from 'mongoose';
import { WarehouseService } from './warehouse.service';
import { WAREHOUSE_ERROR_CODES } from './warehouse.errors';

//!=============================================
// 07/12/2026 (10.7) — luật mức tối thiểu ↔ sức chứa ô:
// (a) ô phải có sức chứa; (b) mức < sức chứa; (c) ô khu dự trữ không đặt mức;
// (d) không hạ / xoá sức chứa khi ô còn mức ≥ sức chứa mới; (e) không đổi khu sang dự trữ khi còn ô đặt mức.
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

  describe('đặt mức tối thiểu', () => {
    const setMin = (bin: Types.ObjectId, min: number | null): Promise<unknown> => {
      rows = [row(bin, null)];
      return service.setMinQuantity(warehouseId.toString(), String(rows[0]?._id), min);
    };

    it('(a) ô chưa có sức chứa → 409 WH_MIN_NEEDS_CAPACITY, không lưu', async () => {
      await expect(setMin(binNoCap, 10)).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.MIN_NEEDS_CAPACITY });
      expect(assignmentUpdate).not.toHaveBeenCalled();
    });

    it('(b) sức chứa 50, đặt mức 80 (hoặc đúng 50) → 400 WH_MIN_NOT_BELOW_CAPACITY', async () => {
      await expect(setMin(binCap50, 80)).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.MIN_NOT_BELOW_CAPACITY, details: { capacity: 50, minQuantity: 80 } });
      await expect(setMin(binCap50, 50)).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.MIN_NOT_BELOW_CAPACITY });
      expect(assignmentUpdate).not.toHaveBeenCalled();
    });

    it('(c) ô khu dự trữ → 409 WH_MIN_IN_RESERVE_ZONE', async () => {
      await expect(setMin(binReserve, 10)).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.MIN_IN_RESERVE_ZONE });
      expect(assignmentUpdate).not.toHaveBeenCalled();
    });

    it('mức 20 ở ô sức chứa 50 → lưu', async () => {
      await setMin(binCap50, 20);
      expect(assignmentUpdate).toHaveBeenCalledWith(expect.anything(), { $set: { min_quantity: 20, replenish_notified_at: null } }, expect.anything());
    });

    it('xoá mức (null) → luôn cho, kể cả ô chưa có sức chứa', async () => {
      await setMin(binNoCap, null);
      expect(assignmentUpdate).toHaveBeenCalled();
    });
  });

  describe('(d) sửa sức chứa ô đang đặt mức', () => {
    beforeEach(() => {
      rows = [row(binCap50, 20)];
    });

    it('hạ sức chứa 50 → 15 (≤ mức 20) → 409 WH_CAPACITY_NOT_ABOVE_MIN, không lưu', async () => {
      await expect(service.updateBin(binCap50.toString(), { capacity: 15 })).rejects.toMatchObject({
        errorCode: WAREHOUSE_ERROR_CODES.CAPACITY_NOT_ABOVE_MIN,
        details: { capacity: 15, minLevels: [{ sku: 'AT-M', minQuantity: 20 }] },
      });
      await expect(service.updateBin(binCap50.toString(), { capacity: 20 })).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.CAPACITY_NOT_ABOVE_MIN });
      expect(binUpdate).not.toHaveBeenCalled();
    });

    it('bỏ sức chứa (null) khi còn mức → 409 WH_CAPACITY_NOT_ABOVE_MIN', async () => {
      await expect(service.updateBin(binCap50.toString(), { capacity: null })).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.CAPACITY_NOT_ABOVE_MIN });
    });

    it('hạ sức chứa 50 → 30 (> mức 20) → cho', async () => {
      await service.updateBin(binCap50.toString(), { capacity: 30 });
      expect(binUpdate).toHaveBeenCalledWith({ _id: binCap50 }, { $set: { capacity: 30 } });
    });
  });

  describe('(e) đổi khu sang dự trữ', () => {
    it('khu KA còn ô KA-1 đặt mức → 409 WH_ZONE_HAS_MIN_LEVELS, không đổi', async () => {
      rows = [row(binCap50, 20)];
      await expect(service.updateZone(pickZone.toString(), { zone_type: 'reserve' })).rejects.toMatchObject({
        errorCode: WAREHOUSE_ERROR_CODES.ZONE_HAS_MIN_LEVELS,
        details: { zoneCode: 'KA', binCodes: ['KA-1'] },
      });
      expect(zoneUpdate).not.toHaveBeenCalled();
    });

    it('khu không còn ô đặt mức → cho đổi', async () => {
      rows = [row(binCap50, null)];
      await service.updateZone(pickZone.toString(), { zone_type: 'reserve' });
      expect(zoneUpdate).toHaveBeenCalled();
    });
  });
});
