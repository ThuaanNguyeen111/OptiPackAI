import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Types } from 'mongoose';
import { WarehouseService } from './warehouse.service';
import { WAREHOUSE_ERROR_CODES } from './warehouse.errors';
import { CreateRackDto } from './dto/create-rack.dto';
import { UpdateBinDto } from './dto/update-bin.dto';

//!=============================================
// 07/12/2026 (10.15) — ô phải có sức chứa: tạo kệ bắt buộc, sửa ô không bỏ được,
// ô cũ chưa có sức chứa thì chặn nhập vào (trừ hàng hoàn, kiểm kê), có bộ lọc để Admin điền dần.
//!=============================================
describe('WarehouseService — ô bắt buộc có sức chứa (10.15)', () => {
  it('(a) tạo kệ bỏ trống sức chứa → lỗi; điền 30 → qua phần sức chứa', () => {
    const props = (body: Record<string, unknown>): string[] => validateSync(plainToInstance(CreateRackDto, body)).map((e) => e.property);
    expect(props({})).toContain('capacity_per_cell');
    expect(props({ capacity_per_cell: 0 })).toContain('capacity_per_cell');
    expect(props({ capacity_per_cell: 30 })).not.toContain('capacity_per_cell');
  });

  it('(b) sửa ô gửi capacity: null → lỗi "Ô phải có sức chứa"; gửi 40 hoặc không gửi → qua', () => {
    const errs = (body: Record<string, unknown>): string[] => validateSync(plainToInstance(UpdateBinDto, body)).map((e) => e.property);
    expect(errs({ capacity: null })).toEqual(['capacity']);
    expect(errs({ capacity: 40 })).toEqual([]);
    expect(errs({ designated_size: 'M' })).toEqual([]);
  });

  describe('(d) ô cũ chưa có sức chứa', () => {
    const warehouseId = new Types.ObjectId();
    const zoneId = new Types.ObjectId();
    const oldBin = { _id: new Types.ObjectId(), warehouse_id: warehouseId, zone_id: zoneId, bin_code: 'B-03', capacity: null, is_active: true };
    const newBin = { _id: new Types.ObjectId(), warehouse_id: warehouseId, zone_id: zoneId, bin_code: 'KA-D1-P01-T01-1', capacity: 30, is_active: true };
    const svc = (): WarehouseService =>
      new WarehouseService(
        { findById: jest.fn().mockResolvedValue({ _id: warehouseId, is_active: true }) } as never,
        {} as never,
        { find: jest.fn(() => ({ sort: () => ({ lean: () => Promise.resolve([oldBin, newBin]) }), lean: () => Promise.resolve([oldBin, newBin]) })) } as never,
        { aggregate: jest.fn().mockResolvedValue([]) } as never,
        {} as never, {} as never, {} as never, {} as never, {} as never, {} as never,
      );
    type CapacityCheck = (bin: unknown, incoming: number, force: boolean, masters: unknown[], options?: unknown) => Promise<boolean>;
    const check = (s: WarehouseService): CapacityCheck => (s as unknown as { assertBinCapacity: CapacityCheck }).assertBinCapacity.bind(s);

    it('nhập / nhập thêm / gán kèm tồn / chuyển vào B-03 → 409 WH_BIN_CAPACITY_MISSING', async () => {
      await expect(check(svc())(oldBin, 20, false, [])).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.BIN_CAPACITY_MISSING, details: { binCode: 'B-03' } });
    });

    it('hàng hoàn (noLimit) và kiểm kê (allowNoCapacity) vào B-03 → cho qua; số lượng 0 → không kiểm', async () => {
      await expect(check(svc())(oldBin, 20, true, [], { noLimit: true })).resolves.toBe(false);
      await expect(check(svc())(oldBin, 20, false, [], { allowNoCapacity: true })).resolves.toBe(false);
      await expect(check(svc())(oldBin, 0, false, [])).resolves.toBe(false);
    });
  });
});
