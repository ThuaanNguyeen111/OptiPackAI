import assert from 'node:assert/strict';
import mongoose, { type Types } from 'mongoose';
import { storeCollectionName, storeDb } from '../src/modules/storefront/store-collections';

/**
 * ===================================================================
 * AOFP-393 (03/12/2026) — nạp catalog Chợ Phiên từ hàng AURELLE (CHUNG seller SKU).
 * ===================================================================
 * Chép 12 sản phẩm đang bán chạy nhất của AURELLE (+ danh mục, biến thể, tồn, ảnh) sang các
 * collection `chophien_*` (cùng database), chỉ ĐỌC dữ liệu AURELLE. Cùng SKU biến thể để OptiPack nối về cùng SKU nội bộ → đơn hai sàn gộp được.
 * Giá riêng của sàn: giá Chợ Phiên = 85% giá AURELLE (làm tròn xuống nghìn), giá gốc gạch ngang
 * = giá AURELLE. Chạy lại an toàn: chỉ tạo phần còn thiếu, không ghi đè giá/tồn Admin đã sửa.
 *
 * Chạy:  npx ts-node -r dotenv/config scripts/seed-chophien-catalog.ts           (chạy thử)
 *        npx ts-node -r dotenv/config scripts/seed-chophien-catalog.ts --apply   (ghi thật)
 * Hoàn tác (khi shop chưa có đơn): xoá các collection `chophien_*`.
 * ===================================================================
 */

const TARGET = 'chophien';
const PRODUCT_COUNT = 12;

export const dealPrice = (price: number): number => Math.max(1000, Math.floor((price * 0.85) / 1000) * 1000);

function selfCheck(): void {
  assert.equal(storeCollectionName(TARGET, 'storefront_products'), 'chophien_products');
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
  const source = mongoose.connection;
  const target = storeDb(source, TARGET);
  const from = (name: string) => source.collection<Doc>(name);
  const to = (name: string) => target.collection<Doc>(name);
  const categories = to('storefront_categories');
  const products = to('storefront_products');
  const variants = to('storefront_product_variants');
  const stocks = to('storefront_inventory_stocks');

  const picked = await from('storefront_products')
    .find({ status: 'active', deleted_at: null })
    .sort({ sold_count: -1, created_at: -1 })
    .limit(PRODUCT_COUNT)
    .toArray();
  const pickedVariants = await from('storefront_product_variants').find({ product_id: { $in: picked.map((p) => p._id) }, is_active: true }).toArray();
  const usedCategoryIds = new Set(picked.map((p) => idOf(p.category_id)));
  const sourceCategories = (await from('storefront_categories').find().toArray())
    .filter((c) => usedCategoryIds.has(idOf(c._id)));
  // Danh mục cha của danh mục được dùng cũng phải sang để cây danh mục không gãy.
  const allSource = await from('storefront_categories').find().toArray();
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
  // Ảnh Admin tải lên nằm trong DB (/storefront/images/<id>): chép theo, giữ nguyên _id nên link không đổi.
  const imageIds = [...new Set([...JSON.stringify([picked, pickedVariants, sourceCategories]).matchAll(/storefront\/images\/([0-9a-f]{24})/g)].map((m) => String(m[1])))];
  console.log(`Ảnh: ${String(imageIds.length)} | ${source.name}: storefront_* → ${TARGET}_*`);
  if (!apply) { await mongoose.disconnect(); return; }

  for (const id of imageIds) {
    const image = await from('storefront_images').findOne({ _id: new mongoose.Types.ObjectId(id) });
    if (image) { const { _id, ...rest } = image; await to('storefront_images').updateOne({ _id }, { $setOnInsert: rest }, { upsert: true }); }
  }

  // Danh mục: cha trước con (parent_id trỏ về bản của Chợ Phiên).
  const categoryMap = new Map<string, Types.ObjectId>();
  const ordered = [...sourceCategories].sort((a, b) => Number(Boolean(a.parent_id)) - Number(Boolean(b.parent_id)));
  for (const c of ordered) {
    const parent = categoryMap.get(idOf(c.parent_id)) ?? null;
    const saved = await categories.findOneAndUpdate(
      { slug: c.slug },
      { $setOnInsert: { ...strip(c), parent_id: parent, created_at: new Date(), updated_at: new Date() } },
      { upsert: true, returnDocument: 'after' },
    );
    if (saved) categoryMap.set(idOf(c._id), saved._id);
  }

  let createdVariants = 0;
  for (const p of picked) {
    const saved = await products.findOneAndUpdate(
      { slug: p.slug },
      {
        $setOnInsert: {
          ...strip(p),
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
        { sku: v.sku },
        {
          $setOnInsert: {
            ...strip(v),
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
      for (const s of await from('storefront_inventory_stocks').find({ variant_id: v._id }).toArray()) {
        await stocks.updateOne(
          { variant_id: variant._id, warehouse_id: s.warehouse_id },
          { $setOnInsert: { ...strip(s), variant_id: variant._id, reserved_quantity: 0, created_at: new Date(), updated_at: new Date() } },
          { upsert: true },
        );
      }
    }
  }
  const total = await variants.countDocuments();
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
