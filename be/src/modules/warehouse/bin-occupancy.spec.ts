import { HttpStatus } from '@nestjs/common';
import { Types } from 'mongoose';
import { binOccupancy } from './bin-occupancy.util';
import { WarehouseService } from './warehouse.service';
import { WAREHOUSE_ERROR_CODES } from './warehouse.errors';
import { AppException } from '../../common/exceptions/app-exception';

//!=============================================
// AOFP-359 — kệ trống: danh sách ô trả tình trạng chứa hàng theo ô + lọc ?occupancy=.
//!=============================================
describe('binOccupancy (AOFP-359)', () => {
  it.each([
    [0, null, 'empty'],
    [5, null, 'in_use'],
    [4, 5, 'in_use'],
    [5, 5, 'full'],
    [0, 5, 'empty'],
  ] as const)('(%s, %s) → %s', (qty, capacity, expected) => {
    expect(binOccupancy(qty, capacity)).toBe(expected);
  });
});

describe('WarehouseService.listBinLocationsWithOccupancy (AOFP-359)', () => {
  const warehouseId = new Types.ObjectId();
  const zoneId = new Types.ObjectId();
  const bin = (code: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    _id: new Types.ObjectId(), warehouse_id: warehouseId, zone_id: zoneId, bin_code: code, is_active: true, capacity: null, ...extra,
  });
  // A chưa gán SKU; B gán 1 SKU tồn 0; C gán 2 SKU tồn 0 và 5; D đã tắt.
  const A = bin('A');
  const B = bin('B');
  const C = bin('C');
  const D = bin('D', { is_active: false });
  let binFind: jest.Mock;
  let aggregate: jest.Mock;
  let service: WarehouseService;

  beforeEach(() => {
    binFind = jest.fn((filter: Record<string, unknown>) => ({
      lean: () => Promise.resolve([A, B, C, D].filter((b) => !('is_active' in filter) || b.is_active === true)),
    }));
    aggregate = jest.fn().mockResolvedValue([
      { _id: B._id, sku: 1, qty: 0 },
      { _id: C._id, sku: 2, qty: 5 },
    ]);
    service = Object.create(WarehouseService.prototype) as WarehouseService;
    Object.assign(service, { binModel: { find: binFind }, assignmentModel: { aggregate } });
  });

  const codes = (rows: { bin: { bin_code: string } }[]): string[] => rows.map((r) => r.bin.bin_code);

  it('occupancy=empty → A (chưa gán) và B (gán nhưng tồn 0)', async () => {
    const rows = await service.listBinLocationsWithOccupancy({ warehouseId: warehouseId.toString() }, false, 'empty');
    expect(codes(rows)).toEqual(['A', 'B']);
  });

  it('occupancy=in_use → C', async () => {
    const rows = await service.listBinLocationsWithOccupancy({ warehouseId: warehouseId.toString() }, false, 'in_use');
    expect(codes(rows)).toEqual(['C']);
  });

  it('không lọc → cả 3 ô đang dùng, đủ số SKU / tổng tồn / tình trạng; 1 aggregate theo kho', async () => {
    const rows = await service.listBinLocationsWithOccupancy({ warehouseId: warehouseId.toString() });
    expect(rows.map((r) => [r.bin.bin_code, r.assignedSkuCount, r.quantityOnHandTotal, r.occupancy])).toEqual([
      ['A', 0, 0, 'empty'],
      ['B', 1, 0, 'empty'],
      ['C', 2, 5, 'in_use'],
    ]);
    expect(aggregate).toHaveBeenCalledTimes(1);
    const pipeline = (aggregate.mock.calls[0] as [Record<string, Record<string, unknown>>[]])[0];
    expect(pipeline[0]?.$match).toEqual({ warehouse_id: warehouseId });
  });

  it('ô đã tắt chỉ hiện khi include_inactive=true', async () => {
    const rows = await service.listBinLocationsWithOccupancy({ warehouseId: warehouseId.toString() }, true);
    expect(codes(rows)).toEqual(['A', 'B', 'C', 'D']);
  });

  it('occupancy=abc → 400 WH_INVALID_OCCUPANCY, không đọc DB', async () => {
    const call = service.listBinLocationsWithOccupancy({ warehouseId: warehouseId.toString() }, false, 'abc');
    await expect(call).rejects.toBeInstanceOf(AppException);
    await expect(call).rejects.toMatchObject({ status: HttpStatus.BAD_REQUEST });
    await call.catch((error: unknown) => {
      expect(JSON.stringify((error as AppException).getResponse())).toContain(WAREHOUSE_ERROR_CODES.INVALID_OCCUPANCY);
    });
    expect(binFind).not.toHaveBeenCalled();
  });

  it('theo khu: aggregate thêm điều kiện bin_location_id trong khu', async () => {
    await service.listBinLocationsWithOccupancy({ zoneId: zoneId.toString() });
    const pipeline = (aggregate.mock.calls[0] as [Record<string, Record<string, unknown>>[]])[0];
    expect(pipeline[0]?.$match).toMatchObject({ warehouse_id: warehouseId, bin_location_id: { $in: [A._id, B._id, C._id] } });
  });
});
