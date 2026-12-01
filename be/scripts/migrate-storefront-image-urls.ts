import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';

/**
 * ===================================================================
 * Đổi link ảnh storefront tuyệt đối → tương đối (01/12/2026).
 * ===================================================================
 * Admin từng up ảnh từ storefront chạy local nên DB lưu
 * "http://localhost:3000/storefront/images/<id>" → web thật không tải được.
 * Thay mọi chuỗi đúng dạng "<host>/storefront/images/<id>" (kể cả lồng trong
 * mảng/object như items[].image_snapshot) bằng "/storefront/images/<id>".
 * Quét mọi collection storefront_* (trừ storefront_images).
 *
 * Chạy:  npx ts-node -r dotenv/config scripts/migrate-storefront-image-urls.ts           (chạy thử)
 *        npx ts-node -r dotenv/config scripts/migrate-storefront-image-urls.ts --apply   (ghi thật, sao lưu trước)
 * ===================================================================
 */

const ABSOLUTE_IMAGE = /^https?:\/\/[^/]+(\/storefront\/images\/[0-9a-f]{24})$/;

/** Trả bản đã đổi link (cùng tham chiếu nếu không đổi gì). */
export function relativizeImageUrls(value: unknown): unknown {
  if (typeof value === 'string') return ABSOLUTE_IMAGE.exec(value)?.[1] ?? value;
  if (Array.isArray(value)) {
    const next = value.map(relativizeImageUrls);
    return next.some((v, i) => v !== value[i]) ? next : value;
  }
  // Chỉ đi vào object thường — bỏ qua ObjectId, Date, Binary...
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const obj = value as Record<string, unknown>;
    let changed = false;
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      next[k] = relativizeImageUrls(v);
      if (next[k] !== v) changed = true;
    }
    return changed ? next : value;
  }
  return value;
}

function selfCheck(): void {
  const id = '6b0846d09367be57fe065a1e';
  assert.equal(relativizeImageUrls(`http://localhost:3000/storefront/images/${id}`), `/storefront/images/${id}`);
  assert.equal(relativizeImageUrls(`https://api.optipack.io.vn/storefront/images/${id}`), `/storefront/images/${id}`);
  assert.equal(relativizeImageUrls('/kaira-assets/images/a.jpg'), '/kaira-assets/images/a.jpg');
  assert.equal(relativizeImageUrls(`xem http://localhost:3000/storefront/images/${id}`), `xem http://localhost:3000/storefront/images/${id}`);
  const untouched = { a: ['x'] };
  assert.equal(relativizeImageUrls(untouched), untouched);
  assert.deepEqual(relativizeImageUrls({ items: [{ image_snapshot: `http://h/storefront/images/${id}` }] }), { items: [{ image_snapshot: `/storefront/images/${id}` }] });
}

async function main(): Promise<void> {
  selfCheck();
  const apply = process.argv.includes('--apply');
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI');
  await mongoose.connect(uri);
  const db = mongoose.connection.db;
  if (!db) throw new Error('Không kết nối được DB');

  const names = (await db.listCollections({}, { nameOnly: true }).toArray())
    .map((c) => c.name)
    .filter((n) => n.startsWith('storefront_') && n !== 'storefront_images');

  const backupDir = path.join(__dirname, 'data', `storefront-image-urls-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  let total = 0;
  for (const name of names) {
    const col = db.collection(name);
    const backup: unknown[] = [];
    const ops: { updateOne: { filter: Record<string, unknown>; update: { $set: Record<string, unknown> } } }[] = [];
    for await (const doc of col.find({})) {
      const next = relativizeImageUrls(doc) as Record<string, unknown>;
      if (next === doc) continue;
      backup.push(doc);
      // Chỉ $set field đổi, kèm điều kiện giá trị cũ → bản ghi vừa bị sửa giữa chừng thì bỏ qua, không ghi đè.
      const filter: Record<string, unknown> = { _id: doc._id };
      const $set: Record<string, unknown> = {};
      for (const key of Object.keys(next)) {
        if (next[key] === doc[key]) continue;
        filter[key] = doc[key];
        $set[key] = next[key];
      }
      ops.push({ updateOne: { filter, update: { $set } } });
    }
    if (!ops.length) continue;
    total += ops.length;
    console.log(`${name}: ${String(ops.length)} bản ghi cần đổi`);
    if (apply) {
      mkdirSync(backupDir, { recursive: true });
      writeFileSync(path.join(backupDir, `${name}.json`), JSON.stringify(backup, null, 2));
      const res = await col.bulkWrite(ops);
      console.log(`  → đã ghi ${String(res.modifiedCount)}`);
    }
  }
  console.log(total ? (apply ? `Xong. Sao lưu: ${backupDir}` : `Tổng ${String(total)} bản ghi. Chạy lại với --apply để ghi.`) : 'Không có link tuyệt đối nào.');
  await mongoose.disconnect();
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
