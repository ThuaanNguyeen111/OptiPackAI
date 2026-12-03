import assert from 'node:assert/strict';
import mongoose, { type Types } from 'mongoose';

/**
 * ===================================================================
 * AOFP-393 (03/12/2026) — nạp catalog Chợ Phiên từ hàng AURELLE (CHUNG seller SKU).
 * ===================================================================
 * Chép 12 sản phẩm đang bán chạy nhất của AURELLE (+ danh mục, biến thể, tồn) sang shop
 * `chophien`: cùng SKU biến thể để OptiPack nối về cùng SKU nội bộ → đơn hai sàn gộp được.
 * Giá riêng của sàn: giá Chợ Phiên = 85% giá AURELLE (làm tròn xuống nghìn), giá gốc gạch ngang
 * = giá AURELLE. Chạy lại an toàn: chỉ tạo phần còn thiếu, không ghi đè giá/tồn Admin đã sửa.
 *
 * CẦN chạy `migrate-storefront-store-code.ts --apply` trước (index sku_1 cũ chặn trùng SKU).
 *
 * Chạy:  npx ts-node -r dotenv/config scripts/seed-chophien-catalog.ts           (chạy thử)
 *        npx ts-node -r dotenv/config scripts/seed-chophien-catalog.ts --apply   (ghi thật)
 * Hoàn tác: xoá document `store_code: 'chophien'` ở storefront_categories/products/
 * product_variants + dòng storefront_inventory_stocks có variant_id thuộc các biến thể đó.
 * ===================================================================
 */

const SOURCE = 'aurelle';
const TARGET = 'chophien';
const PRODUCT_COUNT = 12;
// Dữ liệu chưa migrate (thiếu store_code) là của AURELLE — để chạy thử được trước khi migrate.
const FROM_SOURCE = { $or: [{ store_code: SOURCE }, { store_code: { $exists: false } }] };

export const dealPrice = (price: number): number => Math.max(1000, Math.floor((price * 0.85) / 1000) * 1000);

function selfCheck(): void {
  assert.equal(dealPrice(459000), 390000);
  assert.equal(dealPrice(100000), 85000);
  assert.equal(dealPrice(500), 1000);
}

interface Doc { _id: Types.ObjectId; [key: string]: unknown }
const idOf = (value: unknown): string => (value instanceof mongoose.Types.ObjectId ? value.toHexString() : '');
const strip = ({ _id, created_at, updated_at, __v, ...rest }: Doc): Record<string, unknown> => {
  void _id; void created_at; void updated_at; void __v;
  return rest;
};

async function main(): Promise<void> {
  selfCheck();
  const apply = process.argv.includes('--apply');
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI');
  await mongoose.connect(uri);
  const db = mongoose.connection.db;
  if (!db) throw new Error('Không kết nối được DB');
  const categories = db.collection<Doc>('storefront_categories');
  const products = db.collection<Doc>('storefront_products');
  const variants = db.collection<Doc>('storefront_product_variants');
  const stocks = db.collection<Doc>('storefront_inventory_stocks');

  const notMigrated = (await variants.indexes()).some((i) => i.name === 'sku_1');
  const migrateHint = 'Còn index sku_1 cũ — chạy scripts/migrate-storefront-store-code.ts --apply trước.';
  if (notMigrated && apply) throw new Error(migrateHint);
  if (notMigrated) console.warn(`⚠ ${migrateHint}`);

  const picked = await products
    .find({ ...FROM_SOURCE, status: 'active', deleted_at: null })
    .sort({ sold_count: -1, created_at: -1 })
    .limit(PRODUCT_COUNT)
    .toArray();
  const pickedVariants = await variants.find({ ...FROM_SOURCE, product_id: { $in: picked.map((p) => p._id) }, is_active: true }).toArray();
  const usedCategoryIds = new Set(picked.map((p) => idOf(p.category_id)));
  const sourceCategories = (await categories.find(FROM_SOURCE).toArray())
    .filter((c) => usedCategoryIds.has(idOf(c._id)));
  // Danh mục cha của danh mục được dùng cũng phải sang để cây danh mục không gãy.
  const allSource = await categories.find(FROM_SOURCE).toArray();
  for (const category of [...sourceCategories]) {
    const parent = allSource.find((c) => idOf(c._id) === idOf(category.parent_id));
    if (parent && !sourceCategories.some((c) => c._id.equals(parent._id))) sourceCategories.push(parent);
  }

  console.log(apply ? '== GHI THẬT ==' : '== CHẠY THỬ (thêm --apply để ghi) ==');
  console.log(`Danh mục: ${String(sourceCategories.length)} | sản phẩm: ${String(picked.length)} | biến thể: ${String(pickedVariants.length)}`);
  for (const p of picked) {
    const own = pickedVariants.filter((v) => idOf(v.product_id) === idOf(p._id));
    const sample = own[0];
    console.log(`  ${String(p.slug)} — ${String(own.length)} biến thể${sample ? `, VD ${String(sample.sku)} ${String(sample.price)}đ → ${String(dealPrice(Number(sample.price)))}đ` : ''}`);
  }
  if (!apply) { await mongoose.disconnect(); return; }

  // Danh mục: cha trước con (parent_id trỏ về bản của Chợ Phiên).
  const categoryMap = new Map<string, Types.ObjectId>();
  const ordered = [...sourceCategories].sort((a, b) => Number(Boolean(a.parent_id)) - Number(Boolean(b.parent_id)));
  for (const c of ordered) {
    const parent = categoryMap.get(idOf(c.parent_id)) ?? null;
    const saved = await categories.findOneAndUpdate(
      { store_code: TARGET, slug: c.slug },
      { $setOnInsert: { ...strip(c), store_code: TARGET, parent_id: parent, created_at: new Date(), updated_at: new Date() } },
      { upsert: true, returnDocument: 'after' },
    );
    if (saved) categoryMap.set(idOf(c._id), saved._id);
  }

  let createdVariants = 0;
  for (const p of picked) {
    const saved = await products.findOneAndUpdate(
      { store_code: TARGET, slug: p.slug },
      {
        $setOnInsert: {
          ...strip(p),
          store_code: TARGET,
          category_id: categoryMap.get(idOf(p.category_id)) ?? null,
          view_count: 0,
          sold_count: 0,
          created_at: new Date(),
          updated_at: new Date(),
        },
      },
      { upsert: true, returnDocument: 'after' },
    );
    if (!saved) continue;
    for (const v of pickedVariants.filter((x) => idOf(x.product_id) === idOf(p._id))) {
      const price = Number(v.price);
      const result = await variants.findOneAndUpdate(
        { store_code: TARGET, sku: v.sku },
        {
          $setOnInsert: {
            ...strip(v),
            store_code: TARGET,
            product_id: saved._id,
            price: dealPrice(price),
            compare_at_price: price,
            stock_synced_at: null,
            created_at: new Date(),
            updated_at: new Date(),
          },
        },
        { upsert: true, returnDocument: 'after', includeResultMetadata: true },
      );
      const variant = result.value;
      if (!variant) continue;
      if (!result.lastErrorObject?.updatedExisting) createdVariants += 1;
      // Tồn ban đầu = tồn AURELLE hiện tại; nối kho OptiPack xong thì OptiPack đẩy tồn thật sang.
      for (const s of await stocks.find({ variant_id: v._id }).toArray()) {
        await stocks.updateOne(
          { variant_id: variant._id, warehouse_id: s.warehouse_id },
          { $setOnInsert: { ...strip(s), variant_id: variant._id, reserved_quantity: 0, created_at: new Date(), updated_at: new Date() } },
          { upsert: true },
        );
      }
    }
  }
  const total = await variants.countDocuments({ store_code: TARGET });
  console.log(`Xong: tạo mới ${String(createdVariants)} biến thể; Chợ Phiên hiện có ${String(total)} biến thể.`);
  await mongoose.disconnect();
}

if (require.main === module) {
  main().catch(async (error: unknown) => {
    console.error(error);
    await mongoose.disconnect();
    process.exit(1);
  });
}
