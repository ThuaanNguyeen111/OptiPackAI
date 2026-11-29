import { createHash } from 'node:crypto';
import maps from './data/demo-rename-map.json';

export const demoShops: Readonly<Record<string, { id: string; name: string }>> = maps.shops;
export const demoProducts: Readonly<Record<string, { sku: string; name: string }>> = maps.products;
export const demoMaterials: Readonly<Record<string, string>> = maps.materials;
export const demoOrders: readonly string[] = maps.orders;

export function demoShop(old: string): { id: string; name: string } {
  const shop = demoShops[old];
  if (!shop) throw new Error(`Thiếu ánh xạ shop mẫu ${old}`);
  return shop;
}

export function demoProduct(old: string): { sku: string; name: string } {
  const product = demoProducts[old];
  if (!product) throw new Error(`Thiếu ánh xạ sản phẩm mẫu ${old}`);
  return product;
}

export function demoOrderCode(old: string): string {
  if (!demoOrders.includes(old)) throw new Error(`Thiếu ánh xạ đơn mẫu ${old}`);
  const hash = createHash('sha256').update(old).digest().readBigUInt64BE();
  return `2099${String(hash % 100_000_000_000n).padStart(11, '0')}`;
}

export function assertDemoSeedAllowed(): void {
  if (process.env.NODE_ENV?.toLowerCase() === 'production' || process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error('Seed dữ liệu mẫu chỉ chạy ngoài production với ALLOW_DEMO_SEED=true.');
  }
}
