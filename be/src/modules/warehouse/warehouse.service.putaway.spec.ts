import { Types } from 'mongoose';
import { WarehouseService } from './warehouse.service';

//!=============================================
// 06/12/2026 — gợi ý chia lô lớn vào nhiều ô (VD 5.000 quần, mỗi ô 300).
//!=============================================
describe('WarehouseService — gợi ý chia lô vào ô (putaway-suggestions)', () => {
  const warehouseId = new Types.ObjectId();
  const zoneId = new Types.ObjectId();
  const ids = { same: new Types.ObjectId(), other: new Types.ObjectId(), cat: new Types.ObjectId(), otherCat: new Types.ObjectId(), free: new Types.ObjectId(), full: new Types.ObjectId() };

  const reserveZone = new Types.ObjectId();
  function build(bins: Record<string, unknown>[], rows: Record<string, unknown>[], reserveZones: Types.ObjectId[] = []): WarehouseService {
    const chain = (value: unknown): Record<string, unknown> => ({ select: () => ({ lean: () => Promise.resolve(value) }), lean: () => Promise.resolve(value) });
    return new WarehouseService(
      { findById: jest.fn().mockResolvedValue({ _id: warehouseId, is_active: true }) } as never,
      { find: jest.fn(() => chain(reserveZones.map((_id) => ({ _id })))) } as never,
      {
        find: jest.fn((f: { zone_id?: { $in: Types.ObjectId[] } }) =>
          chain(f.zone_id ? bins.filter((b) => f.zone_id?.$in.some((z) => String(z) === String(b.zone_id))) : bins),
        ),
      } as never,
      { find: jest.fn(() => chain(rows)) } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { find: jest.fn(() => chain([])) } as never, // chưa nối SKU sàn
      undefined,
      undefined,
      { findOne: jest.fn(() => chain({ master_sku: 'QUAN-32', category_code: 'QJEAN' })) } as never, // SKU sàn trùng mã SKU nội bộ
    );
  }
  const bin = (id: Types.ObjectId, code: string, capacity: number | null, seq: number, category?: string): Record<string, unknown> => ({
    _id: id,
    zone_id: zoneId,
    bin_code: code,
    capacity,
    pick_sequence: seq,
    ...(category ? { designated: { category_code: category } } : {}),
  });
  const row = (binId: Types.ObjectId, master: string, qty: number): Record<string, unknown> => ({
    _id: new Types.ObjectId(),
    bin_location_id: binId,
    master_sku: master,
    platform: 'lazada',
    shop_id: 'shop-1',
    seller_sku: master,
    quantity_on_hand: qty,
  });
  const query = { platform: 'lazada' as never, shop_id: 'shop-1', seller_sku: 'quan-32', quantity: 5000 };

  it('ô đang chứa mã này trước, rồi ô trống đúng danh mục, rồi ô trống chưa đặt danh mục; bỏ ô chứa mã khác / khác danh mục / đã đầy', async () => {
    const service = build(
      [
        bin(ids.free, 'KA-5', null, 1),
        bin(ids.cat, 'KA-3', 300, 9, 'QJEAN'),
        bin(ids.same, 'KA-1', 300, 20, 'QJEAN'),
        bin(ids.other, 'KA-2', 300, 2, 'QJEAN'),
        bin(ids.otherCat, 'KA-4', 300, 3, 'AOTHUN'),
        bin(ids.full, 'KA-6', 100, 4, 'QJEAN'),
      ],
      [row(ids.same, 'QUAN-32', 250), row(ids.other, 'AO-1', 10), row(ids.full, 'QUAN-32', 100)],
    );
    const r = await service.suggestPutaway(warehouseId.toString(), query);
    expect(r.masterSku).toBe('QUAN-32');
    expect(r.categoryCode).toBe('QJEAN');
    expect(r.allocations.map((a) => [a.binCode, a.quantity, a.assignmentId !== null])).toEqual([
      ['KA-1', 50, true],
      ['KA-3', 300, false],
      ['KA-5', 4650, false],
    ]);
    expect(r).toMatchObject({ allocated: 5000, shortfall: 0 });
  });

  it('kho không đủ chỗ → shortfall = phần còn thiếu', async () => {
    const service = build([bin(ids.cat, 'KA-3', 300, 1, 'QJEAN'), bin(ids.free, 'KA-5', 200, 2)], []);
    const r = await service.suggestPutaway(warehouseId.toString(), query);
    expect(r.allocations.map((a) => a.quantity)).toEqual([300, 200]);
    expect(r).toMatchObject({ allocated: 500, shortfall: 4500 });
  });

  it('kho có khu dự trữ → cất vào khu dự trữ trước, rồi mới tới khu lấy hàng', async () => {
    const reserveBin = new Types.ObjectId();
    const service = build(
      [bin(ids.cat, 'KA-3', 300, 1, 'QJEAN'), { ...bin(reserveBin, 'KD-1', 2000, 50), zone_id: reserveZone }],
      [],
      [reserveZone],
    );
    const r = await service.suggestPutaway(warehouseId.toString(), query);
    expect(r.allocations.map((a) => [a.binCode, a.quantity, a.inReserve])).toEqual([
      ['KD-1', 2000, true],
      ['KA-3', 300, false],
    ]);
    expect(r.shortfall).toBe(2700);
  });
});
