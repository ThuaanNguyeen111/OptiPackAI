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
  // 10/12/2026 — Khu lưu trữ (ngoài kệ): mỗi kho 1 khu + 1 ô hệ thống, tự tạo khi gợi ý chia ô.
  const storageZone = new Types.ObjectId();
  const storageBin = { _id: new Types.ObjectId(), zone_id: storageZone, bin_code: 'LUU-TRU', capacity: null, is_system: true };
  function build(bins: Record<string, unknown>[], rows: Record<string, unknown>[], reserveZones: Types.ObjectId[] = []): WarehouseService {
    const chain = (value: unknown): Record<string, unknown> => ({ select: () => ({ lean: () => Promise.resolve(value) }), lean: () => Promise.resolve(value) });
    const all = [...bins, storageBin];
    return new WarehouseService(
      { findById: jest.fn().mockResolvedValue({ _id: warehouseId, is_active: true }) } as never,
      {
        find: jest.fn(() => chain([...reserveZones, storageZone].map((_id) => ({ _id })))),
        findOneAndUpdate: jest.fn().mockResolvedValue({ _id: storageZone }),
      } as never,
      {
        find: jest.fn((f: { zone_id?: { $in: Types.ObjectId[] } }) =>
          chain(f.zone_id ? all.filter((b) => f.zone_id?.$in.some((z) => String(z) === String(b.zone_id))) : all),
        ),
        findOneAndUpdate: jest.fn().mockResolvedValue(storageBin),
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
    // 10/12/2026 — phần dư vào Khu lưu trữ tối đa 500/mã.
    expect(r.allocations.map((a) => [a.binCode, a.quantity])).toEqual([
      ['KA-3', 300],
      ['KA-5', 200],
      ['LUU-TRU', 500],
    ]);
    expect(r).toMatchObject({ allocated: 1000, shortfall: 4000, reserveCapped: 4000 });
  });

  // 10/12/2026 — luật kho 09/12: ô lấy hàng trước, phần dư mới sang khu dự trữ.
  it('kho có khu dự trữ cũ (mã chưa có hàng ở đó) → ô lấy hàng trước, phần dư vào Khu lưu trữ (tối đa 500/mã)', async () => {
    const reserveBin = new Types.ObjectId();
    const service = build(
      [bin(ids.cat, 'KA-3', 300, 1, 'QJEAN'), { ...bin(reserveBin, 'KD-1', 2000, 50), zone_id: reserveZone }],
      [],
      [reserveZone],
    );
    const r = await service.suggestPutaway(warehouseId.toString(), query);
    expect(r.allocations.map((a) => [a.binCode, a.quantity, a.inReserve])).toEqual([
      ['KA-3', 300, false],
      ['LUU-TRU', 500, true],
    ]);
    expect(r).toMatchObject({ allocated: 800, shortfall: 4200, reserveLimit: 500, reserveHeld: 0, reserveCapped: 4200 });
  });

  it('ví dụ màn Lập phiếu nhập: ô lấy hàng 11/20, nhập 600 → 9 vào ô lấy hàng, 500 vào khu dự trữ, thiếu 91 do giới hạn', async () => {
    const reserveBin = new Types.ObjectId();
    const service = build(
      [bin(ids.same, 'KA-1', 20, 1, 'QJEAN'), { ...bin(reserveBin, 'KD-1', 2000, 50), zone_id: reserveZone }],
      [row(ids.same, 'QUAN-32', 11)],
      [reserveZone],
    );
    const r = await service.suggestPutaway(warehouseId.toString(), { ...query, quantity: 600 });
    expect(r.allocations.map((a) => [a.binCode, a.quantity])).toEqual([
      ['KA-1', 9],
      ['LUU-TRU', 500],
    ]);
    expect(r).toMatchObject({ allocated: 509, shortfall: 91, reserveCapped: 91 });
  });

  it('khu dự trữ đang có 480 của mã → chỉ gợi ý thêm 20 vào khu dự trữ', async () => {
    const reserveBin = new Types.ObjectId();
    const service = build(
      [bin(ids.same, 'KA-1', 20, 1, 'QJEAN'), { ...bin(reserveBin, 'KD-1', 2000, 50), zone_id: reserveZone }],
      [row(ids.same, 'QUAN-32', 20), row(reserveBin, 'QUAN-32', 480)],
      [reserveZone],
    );
    const r = await service.suggestPutaway(warehouseId.toString(), { ...query, quantity: 100 });
    expect(r.allocations.map((a) => [a.binCode, a.quantity])).toEqual([['KD-1', 20]]);
    expect(r).toMatchObject({ allocated: 20, shortfall: 80, reserveHeld: 480, reserveCapped: 80 });
  });

  it('10/12/2026 — kho chưa có khu dự trữ cũ → phần dư vào Khu lưu trữ, đủ chỗ thì không thiếu', async () => {
    const service = build([bin(ids.cat, 'KA-3', 300, 1, 'QJEAN')], []);
    const r = await service.suggestPutaway(warehouseId.toString(), { ...query, quantity: 600 });
    expect(r.allocations.map((a) => [a.binCode, a.quantity])).toEqual([
      ['KA-3', 300],
      ['LUU-TRU', 300],
    ]);
    expect(r).toMatchObject({ allocated: 600, shortfall: 0, reserveCapped: 0, reserveHeld: 0 });
  });

  it('10/12/2026 — Khu lưu trữ chứa nhiều mã: mã khác đang ở đó không chặn, mã này đang có 450 → chỉ thêm 50', async () => {
    const service = build([bin(ids.cat, 'KA-3', 300, 1, 'QJEAN')], [row(ids.cat, 'QUAN-32', 300), row(storageBin._id, 'AO-1', 200), row(storageBin._id, 'QUAN-32', 450)]);
    const r = await service.suggestPutaway(warehouseId.toString(), { ...query, quantity: 100 });
    expect(r.allocations.map((a) => [a.binCode, a.quantity])).toEqual([['LUU-TRU', 50]]);
    expect(r).toMatchObject({ allocated: 50, shortfall: 50, reserveHeld: 450, reserveCapped: 50 });
  });
});
