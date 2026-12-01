import { readFileSync } from 'fs';
import mongoose from 'mongoose';
import { join } from 'path';
import { ACCESSORY_FRAMES } from '../src/modules/product-models/accessory-frames';
import { inspectGlb } from '../src/modules/product-models/glb-inspect';

/**
 * 01/12/2026 — nạp 7 khung phụ kiện cụ thể (mũ lưỡi trai, mũ vành, dép, ví, thắt lưng, khăn, tất) vào thư viện.
 * File GLB: fe/public/models/accessories/ (dựng bằng fe/scripts/make-accessory-models.mjs).
 * SKU loại phụ kiện đang dùng khung chung "Phụ kiện trong hộp" hoặc hình đại diện mà tên khớp khung cụ thể
 * thì chuyển sang khung cụ thể. SKU đã gắn mô hình khác (tải lên riêng…) giữ nguyên.
 * Chạy lại an toàn: khung upsert theo tên.
 *
 * Chạy:  npx ts-node -r dotenv/config scripts/seed-accessory-models.ts           (chạy thử)
 *        npx ts-node -r dotenv/config scripts/seed-accessory-models.ts --apply   (ghi thật)
 */
const SKU_PREFIX_HINT: Record<string, string> = { MU: 'mũ', NON: 'nón', DEP: 'dép', VI: 'ví', TL: 'thắt lưng', KHAN: 'khăn', TAT: 'tất', VO: 'vớ' };
const FE_PUBLIC = join(__dirname, '..', '..', 'fe', 'public');

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI.');
  await mongoose.connect(uri);
  const db = mongoose.connection.db;
  if (!db) throw new Error('Không mở được DB.');
  const models = db.collection('product_models');
  const products = db.collection('product_master');
  const now = new Date();

  const idByName = new Map<string, mongoose.Types.ObjectId>();
  for (const f of ACCESSORY_FRAMES) {
    const inspected = inspectGlb(readFileSync(join(FE_PUBLIC, f.path)));
    if (!inspected.ok) throw new Error(`${f.path} không đọc được: ${inspected.reason}`);
    const existing = await models.findOne({ name: f.name, 'file.url': f.path });
    console.log(`${existing ? '=' : '+'} ${f.name.padEnd(20)} ${f.path}`);
    const _id = (existing?._id) ?? new mongoose.Types.ObjectId();
    idByName.set(f.name, _id);
    if (existing || !apply) continue;
    await models.insertOne({
      _id,
      name: f.name,
      source: 'upload',
      kind: 'rigid',
      category_key: null,
      used_for: 'product',
      material_kind: null,
      version: 1,
      file: { url: f.path, public_id: null, bytes: null, sha256: null },
      primitive: null,
      bbox_m: inspected.bbox,
      has_fold_rig: false,
      credit: { type: 'self_made', url: null, license: null },
      status: 'active',
      history: [],
      created_by: null,
      updated_by: null,
      created_at: now,
      updated_at: now,
    });
  }

  // Chỉ chuyển SKU đang dùng khung chung — không đè mô hình người dùng đã chọn.
  const generic = await models.find({ $or: [{ source: 'category', category_key: 'accessory' }, { source: 'primitive', 'primitive.shape': 'box', name: /^Hình đại diện/ }] }).project({ _id: 1 }).toArray();
  const genericIds = generic.map((g) => g._id as mongoose.Types.ObjectId);
  const skus = await products.find({ product_category: 'accessory', model_id: { $in: genericIds } }).project({ seller_sku: 1, product_name: 1, model_id: 1 }).toArray();
  let moved = 0;
  for (const p of skus) {
    const sku = typeof p.seller_sku === 'string' ? p.seller_sku : '';
    // SKU seed không có tên sản phẩm (VD MU-011-DEN-54) — đoán theo tiền tố mã.
    const name = typeof p.product_name === 'string' ? p.product_name : (SKU_PREFIX_HINT[sku.split('-')[0] ?? ''] ?? '');
    const frame = ACCESSORY_FRAMES.find((f) => f.match.test(name));
    const target = frame && idByName.get(frame.name);
    if (!target) continue;
    moved += 1;
    console.log(`  ${sku.padEnd(16)} ${name} → ${frame.name}`);
    if (apply) await products.updateOne({ _id: p._id as mongoose.Types.ObjectId, model_id: p.model_id as mongoose.Types.ObjectId }, { $set: { model_id: target } });
  }
  console.log(`SKU chuyển sang khung cụ thể: ${String(moved)}/${String(skus.length)}`);
  console.log(apply ? 'Đã ghi.' : 'Chạy thử — thêm --apply để ghi.');
  await mongoose.disconnect();
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
