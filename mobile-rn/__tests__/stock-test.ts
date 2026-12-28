import { createStockRepository } from '@/features/stock/stock-repository';
import { readItem, stockTotals } from '@/features/stock/stock-model';

const id = (n: number) => n.toString(16).padStart(24, '0');
const warehouse = id(1);
const zoneId = id(2);
const aisle = [
  { id: id(3), zoneId, binCode: 'A01', capacity: 12, occupancy: 'empty', quantityOnHandTotal: 0 },
  { id: id(4), zoneId, binCode: 'A02', capacity: 12, occupancy: 'empty', quantityOnHandTotal: 0 },
  { id: id(5), zoneId, binCode: 'A03', capacity: 12, occupancy: 'in_use', quantityOnHandTotal: 5 },
];
const row = (bin: string, sku: string, quantityOnHand: number, n: number) => ({
  id: id(n), binLocationId: bin, sellerSku: sku, quantityOnHand,
});

it('lọc theo cả ô, giữ ô chưa gán SKU, đếm từ danh sách chưa lọc', async () => {
  const get = jest.fn(async (path: string, opts?: { query: { occupancy: string } }) => {
    if (path === '/warehouse/warehouses') return [
      { id: id(9), isActive: false }, { id: warehouse, isActive: true, warehouseCode: 'HCM' },
    ];
    if (path.endsWith('/zones')) return [{ id: zoneId, zoneCode: 'A', zoneType: 'reserve' }];
    if (path.endsWith('/sku-bin-assignments')) return [
      row(aisle[1].id, 'AO-M', 0, 21), row(aisle[2].id, 'AO-L', 0, 22), row(aisle[2].id, 'AO-S', 5, 23),
    ];
    return opts ? aisle.filter((bin) => bin.occupancy === opts.query.occupancy) : aisle;
  });
  const repo = createStockRepository({ get });
  const overview = await repo.overview();
  if (!overview) throw new Error('Thiếu kho đang hoạt động');

  expect(overview.warehouse.id).toBe(warehouse);
  expect(overview.zones[0]?.reserve).toBe(true);
  expect(stockTotals(overview)).toEqual({ bins: 3, empty: 2, full: 0, zeroStock: 2 });
  expect((await repo.bins(warehouse, 'empty')).map((bin) => bin.code)).toEqual(['A01', 'A02']);
  expect(get).toHaveBeenCalledWith(`/warehouse/warehouses/${warehouse}/bin-locations`, { query: { occupancy: 'empty' } });
});

it('tra theo mã ô đã mã hóa, đọc tổng và sức chứa từ chi tiết', async () => {
  const get = jest.fn(async () => ({
    bin: { id: id(3), zoneId, binCode: 'A/01', capacity: 12, isActive: false },
    zoneCode: 'A',
    zoneName: 'Dự trữ',
    assignments: [row(id(3), 'AO-M', 3, 24), row(id(3), 'AO-L', 1, 25)],
  }));
  const repo = createStockRepository({ get });
  const detail = await repo.bin(warehouse, ' A/01 ');
  expect(get).toHaveBeenCalledWith(`/warehouse/warehouses/${warehouse}/bins/by-code/A%2F01`);
  expect(detail).toMatchObject({ bin: { code: 'A/01', capacity: 12, active: false }, quantity: 4, zone: 'A · Dự trữ' });
  await expect(repo.bin(warehouse, ' '.repeat(65))).rejects.toMatchObject({ status: 400 });
  await expect(repo.bin('invalid-warehouse', 'A/01')).rejects.toMatchObject({ status: 400 });
  expect(get).toHaveBeenCalledTimes(1);
});

it('không báo ô trống khi máy chủ thiếu dữ liệu trạng thái', async () => {
  const get = jest.fn(async () => [{ ...aisle[0], occupancy: undefined }]);
  await expect(createStockRepository({ get }).bins(warehouse, 'empty')).rejects.toMatchObject({ status: 422 });
});

describe('readItem — tính chất đóng gói của SKU (AOFP-763)', () => {
  const row = { id: 'a'.repeat(24), binLocationId: 'b'.repeat(24), sellerSku: 'TUI-01', quantityOnHand: 3 };

  it('đọc hộp hãng và % ép; BE cũ không trả thì là không', () => {
    expect(readItem({ ...row, hasBrandBox: true, compressiblePct: 30 })).toMatchObject({ brandBox: true, compressiblePct: 30 });
    expect(readItem(row)).toMatchObject({ brandBox: false, compressiblePct: null });
  });
});
