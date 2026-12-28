import { ApiError } from '@/lib/api/api-error';
import { isId, readCount, readList, readRecord, readText } from '@/lib/api/response';

export type Occupancy = 'empty' | 'in_use' | 'full';
export type StockBin = {
  id: string;
  code: string;
  zoneId: string;
  capacity: number | null;
  active: boolean;
};
export type BinSummary = StockBin & { occupancy: Occupancy; quantity: number };
export type StockItem = {
  id: string;
  binId: string;
  binCode: string;
  sku: string;
  masterSku: string;
  platform: string;
  shop: string;
  quantity: number;
  minQuantity: number | null;
  /** AOFP-763 — tính chất đóng gói của SKU: có hộp hãng (đóng kiện riêng), ép được bao nhiêu % (null = không ép). */
  brandBox?: boolean;
  compressiblePct?: number | null;
};
export type Warehouse = { id: string; code: string; name: string };
export type StockZone = { id: string; code: string; reserve: boolean };
export type StockOverview = { warehouse: Warehouse; bins: BinSummary[]; items: StockItem[]; zones: StockZone[] };

function badStock() {
  return new ApiError('Máy chủ trả dữ liệu tồn kho không hợp lệ.', { status: 422 });
}

export function activeWarehouse(value: unknown): Warehouse | null {
  const warehouse = readList(value).map(readRecord).find((row) => row.isActive === true);
  if (!warehouse) return null;
  if (!isId(warehouse.id)) throw badStock();
  return { id: warehouse.id, code: readText(warehouse.warehouseCode), name: readText(warehouse.warehouseName) };
}

export function readZone(value: unknown): StockZone {
  const row = readRecord(value);
  if (!isId(row.id)) throw badStock();
  return { id: row.id, code: readText(row.zoneCode), reserve: row.zoneType === 'reserve' };
}

function readBin(row: Record<string, unknown>): StockBin {
  if (!isId(row.id) || !isId(row.zoneId)) throw badStock();
  return {
    id: row.id,
    code: readText(row.binCode),
    zoneId: row.zoneId,
    capacity: readCount(row.capacity),
    active: row.isActive !== false,
  };
}

export function readBinSummary(value: unknown): BinSummary {
  const row = readRecord(value);
  const quantity = readCount(row.quantityOnHandTotal);
  const { occupancy } = row;
  if (quantity === null || (occupancy !== 'empty' && occupancy !== 'in_use' && occupancy !== 'full')) throw badStock();
  return { ...readBin(row), occupancy, quantity };
}

export function readItem(value: unknown): StockItem {
  const row = readRecord(value);
  const quantity = readCount(row.quantityOnHand);
  const sku = readText(row.sellerSku);
  const masterSku = readText(row.masterSku);
  if (!isId(row.id) || !isId(row.binLocationId) || (!sku && !masterSku) || quantity === null) throw badStock();
  return {
    id: row.id,
    binId: row.binLocationId,
    binCode: readText(row.binCode),
    sku,
    masterSku,
    platform: readText(row.platform),
    shop: readText(row.shopId),
    quantity,
    minQuantity: readCount(row.minQuantity),
    brandBox: row.hasBrandBox === true,
    compressiblePct: readCount(row.compressiblePct),
  };
}

export function readBinDetail(value: unknown) {
  const row = readRecord(value);
  const bin = readBin(readRecord(row.bin));
  const items = readList(row.assignments).map(readItem);
  if (items.some((item) => item.binId !== bin.id)) throw badStock();
  return {
    bin,
    items,
    zone: [readText(row.zoneCode), readText(row.zoneName)].filter(Boolean).join(' · '),
    quantity: items.reduce((total, item) => total + item.quantity, 0),
  };
}

export function stockTotals({ bins, items }: StockOverview) {
  return {
    bins: bins.length,
    empty: bins.filter((bin) => bin.occupancy === 'empty').length,
    full: bins.filter((bin) => bin.occupancy === 'full').length,
    zeroStock: items.filter((item) => item.quantity === 0).length,
  };
}

export function cleanBinCode(value: unknown): string | null {
  const code = readText(value);
  return code.length > 0 && code.length <= 64 ? code : null;
}
