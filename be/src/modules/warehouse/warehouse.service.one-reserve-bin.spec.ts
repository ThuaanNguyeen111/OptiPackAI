import { Types } from 'mongoose';
import { WarehouseService } from './warehouse.service';
import { MarketplacePlatform } from '../marketplace-integration/enums/platform.enum';

//!=============================================
// 10/12/2026 — mỗi mã chỉ 1 ô dự trữ (Thuận chốt). Ô dự trữ tối đa 500 → mã cũng tối đa 500 ở khu dự trữ;
// mọi ô lấy hàng của mã bổ sung từ đúng ô dự trữ đó.
//!=============================================
describe('WarehouseService — mỗi mã chỉ 1 ô dự trữ', () => {
  const warehouseId = new Types.ObjectId();
  const reserveZone = new Types.ObjectId();
  const pickZone = new Types.ObjectId();
  const kd1 = new Types.ObjectId();
  const kd2 = new Types.ObjectId();
  const ka1 = new Types.ObjectId();
  const sku = { master_sku: 'QUAN-01-DEN-M', platform: MarketplacePlatform.LAZADA, shop_id: 'shop-1', seller_sku: 'QUAN-01-DEN-M' };
  const chain = (value: unknown): Record<string, unknown> => ({ select: () => ({ lean: () => Promise.resolve(value) }), lean: () => Promise.resolve(value) });
  const bins = [
    { _id: kd1, zone_id: reserveZone, bin_code: 'KD-1', capacity: 600, pick_sequence: 1 },
    { _id: kd2, zone_id: reserveZone, bin_code: 'KD-2', capacity: 2000, pick_sequence: 2 },
    { _id: ka1, zone_id: pickZone, bin_code: 'KA-1', capacity: 20, pick_sequence: 3 },
  ];

  const storageZone = new Types.ObjectId();
  const storageBin = { _id: new Types.ObjectId(), zone_id: storageZone, bin_code: 'LUU-TRU', capacity: null, is_system: true };
  function build(rows: Record<string, unknown>[]): WarehouseService {
    const binModel = {
      findOneAndUpdate: jest.fn().mockResolvedValue(storageBin),
      find: jest.fn((f: { zone_id?: { $in: Types.ObjectId[] }; _id?: { $in: Types.ObjectId[] } }) => {
        if (f.zone_id) return chain(bins.filter((b) => f.zone_id?.$in.some((z) => z.equals(b.zone_id))));
        if (f._id) return chain([...bins, storageBin].filter((b) => f._id?.$in.some((z) => z.equals(b._id))));
        return chain([...bins, storageBin]);
      }),
    };
    const assignmentModel = {
      find: jest.fn(() => chain(rows)),
      findOne: jest.fn((q: { bin_location_id: { $in: Types.ObjectId[] }; _id?: { $ne: Types.ObjectId } }) =>
        Promise.resolve(
          rows.find(
            (r) =>
              q.bin_location_id.$in.some((id) => id.equals(r.bin_location_id as Types.ObjectId)) &&
              (r.quantity_on_hand as number) > 0 &&
              !q._id?.$ne.equals(r._id as Types.ObjectId),
          ) ?? null,
        ),
      ),
    };
    return new WarehouseService(
      { findById: jest.fn().mockResolvedValue({ _id: warehouseId, is_active: true }) } as never,
      { find: jest.fn(() => chain([{ _id: reserveZone }])), findOneAndUpdate: jest.fn().mockResolvedValue({ _id: storageZone }) } as never,
      binModel as never,
      assignmentModel as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { find: jest.fn(() => chain([])) } as never,
      undefined,
      undefined,
      { findOne: jest.fn(() => chain({ master_sku: 'QUAN-01-DEN-M', category_code: null })) } as never,
    );
  }
  const row = (binId: Types.ObjectId, qty: number): Record<string, unknown> => ({ _id: new Types.ObjectId(), bin_location_id: binId, ...sku, quantity_on_hand: qty });
  interface Guard {
    assertOneReserveBinPerSku: (w: Types.ObjectId, d: Types.ObjectId, s: typeof sku, e?: Types.ObjectId) => Promise<void>;
  }

  it('mã đang có 300 ở KD-1 → đưa vào KD-2 bị 409 WH_RESERVE_SKU_HAS_BIN, báo ô KD-1', async () => {
    const service = build([row(kd1, 300)]) as unknown as Guard;
    await expect(service.assertOneReserveBinPerSku(warehouseId, kd2, sku)).rejects.toMatchObject({
      response: { error_code: 'WH_RESERVE_SKU_HAS_BIN', details: { reserveBinCode: 'KD-1', quantity: 300 } },
    });
  });

  it('cất thêm vào đúng ô dự trữ của mã, hoặc vào ô lấy hàng → không chặn', async () => {
    const service = build([row(kd1, 300)]) as unknown as Guard;
    await expect(service.assertOneReserveBinPerSku(warehouseId, kd1, sku)).resolves.toBeUndefined();
    await expect(service.assertOneReserveBinPerSku(warehouseId, ka1, sku)).resolves.toBeUndefined();
  });

  it('dời HẾT dòng tồn từ KD-1 sang KD-2 (dòng nguồn không tính) → cho', async () => {
    const source = row(kd1, 300);
    const service = build([source]) as unknown as Guard;
    await expect(service.assertOneReserveBinPerSku(warehouseId, kd2, sku, source._id as Types.ObjectId)).resolves.toBeUndefined();
  });

  it('gợi ý chia ô: mã đã ở KD-1 thì chỉ gợi ý KD-1 (không tràn sang KD-2 dù KD-2 trống)', async () => {
    const service = build([row(ka1, 20), row(kd1, 450)]);
    const r = await service.suggestPutaway(warehouseId.toString(), { platform: 'lazada' as never, shop_id: 'shop-1', seller_sku: 'QUAN-01-DEN-M', quantity: 200 });
    expect(r.allocations.map((a) => [a.binCode, a.quantity])).toEqual([['KD-1', 50]]);
    expect(r).toMatchObject({ shortfall: 150, reserveHeld: 450, reserveCapped: 100 });
  });

  it('10/12/2026 — gợi ý chia ô: mã chưa có ô dự trữ cũ → phần dư vào Khu lưu trữ (không dùng ô dự trữ cũ trống)', async () => {
    const service = build([row(ka1, 20)]);
    const r = await service.suggestPutaway(warehouseId.toString(), { platform: 'lazada' as never, shop_id: 'shop-1', seller_sku: 'QUAN-01-DEN-M', quantity: 700 });
    expect(r.allocations.map((a) => [a.binCode, a.quantity])).toEqual([['LUU-TRU', 500]]);
    expect(r).toMatchObject({ shortfall: 200, reserveCapped: 200 });
  });
});
