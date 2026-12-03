import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';

/**
 * ===================================================================
 * AOFP-392 (03/12/2026) — storefront nhiều shop: gán `store_code` cho dữ liệu cũ.
 * ===================================================================
 * 1. Document chưa có `store_code` ở 6 collection gốc → `aurelle`.
 * 2. Tạo index unique ghép theo shop (slug, SKU, email) + index lọc theo shop.
 * 3. Bỏ index unique cũ toàn cục (slug_1, sku_1, email_1) — để hai shop dùng chung SKU/email.
 *
 * Chạy lại được nhiều lần (chỉ đụng chỗ còn thiếu). CHẠY LẠI SAU KHI DEPLOY BE MỚI: bản BE cũ
 * còn chạy có thể tạo document thiếu `store_code` hoặc dựng lại index cũ khi khởi động.
 *
 * Chạy:  npx ts-node -r dotenv/config scripts/migrate-storefront-store-code.ts           (chạy thử)
 *        npx ts-node -r dotenv/config scripts/migrate-storefront-store-code.ts --apply   (ghi thật)
 * Hoàn tác: file backup ghi _id đã gán + định nghĩa index đã bỏ → $unset store_code theo _id,
 * tạo lại index cũ từ `dropped_indexes`.
 * ===================================================================
 */

const STORE = 'aurelle';
const COLLECTIONS = ['storefront_categories', 'storefront_products', 'storefront_product_variants', 'customers', 'storefront_orders', 'storefront_return_requests'];

interface IndexPlan { collection: string; key: Record<string, 1 | -1>; unique?: boolean }
const NEW_INDEXES: IndexPlan[] = [
  { collection: 'storefront_categories', key: { store_code: 1, slug: 1 }, unique: true },
  { collection: 'storefront_products', key: { store_code: 1, slug: 1 }, unique: true },
  { collection: 'storefront_products', key: { store_code: 1, status: 1, is_featured: 1, created_at: -1 } },
  { collection: 'storefront_product_variants', key: { store_code: 1, sku: 1 }, unique: true },
  { collection: 'customers', key: { store_code: 1, email: 1 }, unique: true },
  { collection: 'storefront_orders', key: { store_code: 1, updated_at: 1 } },
  { collection: 'storefront_return_requests', key: { store_code: 1, updated_at: 1 } },
];
/** Index unique toàn cục cũ (tên mặc định mongoose tạo từ `unique: true`). */
const OLD_INDEXES: { collection: string; name: string }[] = [
  { collection: 'storefront_categories', name: 'slug_1' },
  { collection: 'storefront_products', name: 'slug_1' },
  { collection: 'storefront_product_variants', name: 'sku_1' },
  { collection: 'customers', name: 'email_1' },
];

export const indexName = (key: Record<string, number>): string => Object.entries(key).map(([k, v]) => `${k}_${String(v)}`).join('_');

function selfCheck(): void {
  assert.equal(indexName({ store_code: 1, slug: 1 }), 'store_code_1_slug_1');
  assert.equal(indexName({ store_code: 1, created_at: -1 }), 'store_code_1_created_at_-1');
  // Mỗi index cũ bị bỏ phải có index ghép theo shop thay thế (không để mất ràng buộc unique).
  for (const old of OLD_INDEXES) {
    const field = old.name.replace(/_1$/, '');
    assert.ok(NEW_INDEXES.some((i) => i.collection === old.collection && i.unique && indexName(i.key) === `store_code_1_${field}_1`), old.name);
  }
}

async function main(): Promise<void> {
  selfCheck();
  const apply = process.argv.includes('--apply');
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI');
  await mongoose.connect(uri);
  const db = mongoose.connection.db;
  if (!db) throw new Error('Không kết nối được DB');
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));

  const backup: { assigned: Record<string, mongoose.mongo.ObjectId[]>; dropped_indexes: unknown[] } = { assigned: {}, dropped_indexes: [] };
  const missing = { store_code: { $exists: false } };

  console.log(apply ? '== GHI THẬT ==' : '== CHẠY THỬ (thêm --apply để ghi) ==');
  for (const name of COLLECTIONS.filter((n) => existing.has(n))) {
    const col = db.collection(name);
    const ids = (await col.find(missing, { projection: { _id: 1 } }).toArray()).map((d) => d._id as mongoose.mongo.ObjectId);
    const byStore = await col.aggregate<{ _id: unknown; n: number }>([{ $group: { _id: '$store_code', n: { $sum: 1 } } }]).toArray();
    console.log(`${name}: thiếu store_code ${String(ids.length)} | hiện có ${JSON.stringify(byStore)}`);
    backup.assigned[name] = ids;
  }

  for (const plan of NEW_INDEXES.filter((i) => existing.has(i.collection))) {
    const has = (await db.collection(plan.collection).indexes()).some((i) => i.name === indexName(plan.key));
    console.log(`${has ? '  có sẵn' : '  sẽ tạo'} ${plan.collection}.${indexName(plan.key)}${plan.unique ? ' (unique)' : ''}`);
  }
  for (const old of OLD_INDEXES.filter((i) => existing.has(i.collection))) {
    const spec = (await db.collection(old.collection).indexes()).find((i) => i.name === old.name);
    console.log(`${spec ? '  sẽ bỏ' : '  đã bỏ'} ${old.collection}.${old.name}`);
    if (spec) backup.dropped_indexes.push({ collection: old.collection, ...spec });
  }

  if (!apply) { await mongoose.disconnect(); return; }

  const dir = path.join(__dirname, 'data', `storefront-store-code-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'backup.json'), JSON.stringify(backup, null, 2));
  console.log(`Sao lưu: ${dir}`);

  // Thứ tự an toàn: gán shop → tạo unique ghép (lỗi = dừng, chưa bỏ gì) → bỏ unique cũ.
  for (const [name, ids] of Object.entries(backup.assigned)) {
    if (ids.length === 0) continue;
    const res = await db.collection(name).updateMany({ _id: { $in: ids }, ...missing }, { $set: { store_code: STORE } });
    console.log(`${name}: gán ${String(res.modifiedCount)}`);
  }
  for (const plan of NEW_INDEXES.filter((i) => existing.has(i.collection))) {
    await db.collection(plan.collection).createIndex(plan.key, { name: indexName(plan.key), ...(plan.unique ? { unique: true } : {}) });
  }
  for (const old of backup.dropped_indexes as { collection: string; name: string }[]) {
    await db.collection(old.collection).dropIndex(old.name);
    console.log(`Đã bỏ ${old.collection}.${old.name}`);
  }
  for (const name of COLLECTIONS.filter((n) => existing.has(n))) {
    const left = await db.collection(name).countDocuments(missing);
    assert.equal(left, 0, `${name} còn ${String(left)} document thiếu store_code`);
  }
  console.log('Xong.');
  await mongoose.disconnect();
}

if (require.main === module) {
  main().catch(async (error: unknown) => {
    console.error(error);
    await mongoose.disconnect();
    process.exit(1);
  });
}
