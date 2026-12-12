import { Types } from 'mongoose';
import { WarehouseService } from './warehouse.service';
import { MarketplacePlatform } from '../marketplace-integration/enums/platform.enum';

//!=============================================
// 12/12/2026 — script chỉnh ô lấy hàng vượt sức chứa (dữ liệu nhập thử 5.000 quần): phần dư sang Khu lưu trữ
// tối đa 500 / mã, còn lại ghi giảm tồn ("Đếm lại"), ô về đúng sức chứa.
//!=============================================
describe('WarehouseService.fixOverfilledPickBins', () => {
  const warehouseId = new Types.ObjectId();
  const storageBin = new Types.ObjectId();
  const pickBin = new Types.ObjectId();
  const okBin = new Types.ObjectId();
  const chain = (value: unknown): Record<string, unknown> => ({
    select: () => ({ lean: () => Promise.resolve(value) }),
    lean: () => Promise.resolve(value),
    sort: () => Promise.resolve(value),
  });
  const sku = { master_sku: 'QUANDAI-006-DEN-M', platform: MarketplacePlatform.LAZADA, shop_id: 's1', seller_sku: 'QUANDAI-006-DEN-M' };

  function build(storageHeld: number): { service: WarehouseService; transfer: jest.Mock; movements: jest.Mock; update: jest.Mock } {
    const over = { _id: new Types.ObjectId(), warehouse_id: warehouseId, bin_location_id: pickBin, ...sku, quantity_on_hand: 5550 };
    const update = jest.fn().mockImplementation((_f: unknown, u: { $inc: { quantity_on_hand: number } }) =>
      Promise.resolve({ ...over, quantity_on_hand: over.quantity_on_hand - 500 + u.$inc.quantity_on_hand }),
    );
    const assignmentModel = {
      aggregate: jest.fn().mockResolvedValue([
        { _id: pickBin, qty: 5550 },
        { _id: okBin, qty: 10 },
      ]),
      find: jest.fn((f: { bin_location_id: Types.ObjectId | { $in: Types.ObjectId[] } }) => {
        if ('$in' in f.bin_location_id) return chain(storageHeld > 0 ? [{ ...sku, quantity_on_hand: storageHeld }] : []);
        return chain([over]);
      }),
      findOneAndUpdate: update,
    };
    const service = new WarehouseService(
      { find: jest.fn(() => chain([{ _id: warehouseId, warehouse_code: 'WH-HCM-001' }])) } as never,
      {} as never,
      { find: jest.fn(() => chain([{ _id: pickBin, bin_code: 'KB-D1-T02-T01-1', capacity: 20 }, { _id: okBin, bin_code: 'KB-2', capacity: 20 }])) } as never,
      assignmentModel as never,
      {} as never, {} as never, {} as never, {} as never, {} as never, {} as never,
    );
    const s = service as unknown as Record<string, unknown>;
    s.reserveBinIds = jest.fn().mockResolvedValue(new Set([storageBin.toString()]));
    s.ensureStorageBin = jest.fn().mockResolvedValue({ _id: storageBin });
    const transfer = jest.fn().mockResolvedValue({});
    s.transferStock = transfer;
    s.runTx = jest.fn((work: (session: unknown) => Promise<unknown>) => work({}));
    s.lots = { consume: jest.fn().mockResolvedValue([]) };
    const movements = jest.fn().mockResolvedValue(undefined);
    s.recordMovement = movements;
    return { service, transfer, movements, update };
  }

  it('chạy thử: 5550/20 → Khu lưu trữ +500, ghi giảm 5030, không ghi gì', async () => {
    const { service, transfer, movements } = build(0);
    const { rows } = await service.fixOverfilledPickBins(false, 'test');
    expect(rows).toEqual([expect.objectContaining({ binCode: 'KB-D1-T02-T01-1', before: 5550, capacity: 20, toStorage: 500, writtenOff: 5030, after: 20 })]);
    expect(transfer).not.toHaveBeenCalled();
    expect(movements).not.toHaveBeenCalled();
  });

  it('Khu lưu trữ đã có 480 của mã → chỉ chuyển thêm 20', async () => {
    const { service } = build(480);
    const { rows } = await service.fixOverfilledPickBins(false, 'test');
    expect(rows[0]).toMatchObject({ toStorage: 20, writtenOff: 5510 });
  });

  it('--apply: chuyển 500 sang Khu lưu trữ rồi ghi giảm 5030 với lý do "Đếm lại"', async () => {
    const { service, transfer, movements, update } = build(0);
    const { rows } = await service.fixOverfilledPickBins(true, 'test');
    expect(rows[0]?.error).toBeUndefined();
    expect(transfer).toHaveBeenCalledWith(warehouseId.toString(), expect.any(String), { to_bin_location_id: storageBin.toString(), quantity: 500 }, 'test');
    expect((update.mock.calls as unknown[][])[0]?.[1]).toEqual({ $inc: { quantity_on_hand: -5030 } });
    expect((movements.mock.calls as unknown[][])[0]?.slice(1, 3)).toEqual(['adjust', -5030]);
  });

  it('--write-off-only: không chuyển sang Khu lưu trữ, ghi giảm hết 5530', async () => {
    const { service, transfer } = build(0);
    const { rows } = await service.fixOverfilledPickBins(true, 'test', { writeOffOnly: true });
    expect(rows[0]).toMatchObject({ toStorage: 0, writtenOff: 5530 });
    expect(transfer).not.toHaveBeenCalled();
  });
});
