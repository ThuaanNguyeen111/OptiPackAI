import mongoose from 'mongoose';

/**
 * ===================================================================
 * AOFP-368 — chạy 1 lần: đánh dấu danh mục hàng cứng + rà ô đang lẫn mã
 * ===================================================================
 * 1. Danh mục cấp 2 là giày, dép, túi xách → `allow_over_capacity: false`
 *    (xếp vượt sức chứa ô bị chặn cứng, force không có tác dụng).
 *    Mã danh mục do người dùng tự đặt nên script nhận diện theo TÊN danh mục cấp 2
 *    (giày / dép / sandal / guốc / túi xách), hoặc danh mục con của nhóm "Giày dép" —
 *    hoặc truyền mã cụ thể: `--codes=GIAY,DEP,TUI` (khi đó KHÔNG đoán theo tên).
 *    30/11/2026 (user chốt): túi mềm — Tote, Hobo, túi vải/canvas — KHÔNG phải hàng
 *    cứng (gấp, xếp chồng được), nên bị loại dù nằm dưới nhóm "Túi xách".
 *    Danh mục khác giữ nguyên (thiếu field = cho vượt như cũ).
 *    Sau này Admin bật/tắt cờ qua PATCH /categories/:code { allow_over_capacity }.
 * 2. Liệt kê các ô ĐANG chứa hàng của từ 2 mã trở lên (dữ liệu trước luật
 *    "1 ô 1 mã"). Script KHÔNG tự dời hàng — ô lẫn mã sẽ bị chặn nhập thêm
 *    cho tới khi chuyển bớt mã sang ô khác (thao tác "Chuyển ô").
 *
 * Chạy:  npx ts-node -r dotenv/config scripts/apply-category-capacity-rules.ts                 (chạy thử)
 *        npx ts-node -r dotenv/config scripts/apply-category-capacity-rules.ts --apply         (ghi thật)
 *        npx ts-node -r dotenv/config scripts/apply-category-capacity-rules.ts --codes=GIAY,DEP --apply
 * ===================================================================
 */

/** Tên danh mục cấp 2 là hàng cứng. Chỉ "túi xách" (có form) — không phải mọi loại túi. */
const HARD_NAME = /gi[aà]y|d[eé]p|sandal|gu[oố]c|t[uú]i x[aá]ch/i;
/** Nhóm cấp 1 mà mọi con đều là hàng cứng (giày dép). Nhóm "Túi" KHÔNG nằm đây. */
const HARD_PARENT_NAME = /gi[aà]y|d[eé]p/i;
/** Túi mềm — loại trừ dù khớp các mẫu trên. */
const SOFT_NAME = /tote|hobo|canvas|v[aả]i/i;

interface CategoryRow {
  code: string;
  name: string;
  level: 1 | 2;
  parent_code: string | null;
  allow_over_capacity?: boolean;
}

function parseCodes(): string[] | null {
  const arg = process.argv.find((a) => a.startsWith('--codes='));
  if (!arg) return null;
  return arg
    .slice('--codes='.length)
    .split(',')
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);
}

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI.');
  await mongoose.connect(uri);
  console.log(apply ? '== GHI THẬT ==' : '== CHẠY THỬ (thêm --apply để ghi) ==');

  // 1. Danh mục hàng cứng
  const categories = mongoose.connection.collection<CategoryRow>('categories');
  const all = await categories.find({}, { projection: { code: 1, name: 1, level: 1, parent_code: 1, allow_over_capacity: 1 } }).toArray();
  const byCode = new Map(all.map((c) => [c.code, c]));
  const codes = parseCodes();
  const targets = codes
    ? all.filter((c) => codes.includes(c.code))
    : all.filter(
        (c) =>
          c.level === 2 &&
          !SOFT_NAME.test(c.name) &&
          (HARD_NAME.test(c.name) || HARD_PARENT_NAME.test(byCode.get(c.parent_code ?? '')?.name ?? '')),
      );
  if (codes) {
    const missing = codes.filter((c) => !byCode.has(c));
    if (missing.length > 0) console.log(`Không tìm thấy danh mục: ${missing.join(', ')}`);
  }
  const toSet = targets.filter((c) => c.allow_over_capacity !== false);
  console.log(`\nDanh mục hàng cứng (${String(targets.length)}):`);
  for (const c of targets) {
    const note = c.level !== 2 ? ' — CẤP 1, cờ không có tác dụng' : '';
    console.log(`  ${c.code.padEnd(12)} ${c.name}${c.allow_over_capacity === false ? ' (đã đặt)' : ''}${note}`);
  }
  if (apply && toSet.length > 0) {
    const res = await categories.updateMany({ code: { $in: toSet.map((c) => c.code) } }, { $set: { allow_over_capacity: false } });
    console.log(`→ Đã đặt allow_over_capacity=false cho ${String(res.modifiedCount)} danh mục.`);
  }

  // 2. Ô đang lẫn mã (chỉ báo cáo)
  const mixed = await mongoose.connection
    .collection('sku_bin_assignments')
    .aggregate<{ _id: mongoose.Types.ObjectId; skus: string[]; units: number }>([
      { $match: { quantity_on_hand: { $gt: 0 } } },
      {
        $group: {
          _id: '$bin_location_id',
          skus: { $addToSet: { $ifNull: ['$master_sku', { $concat: ['$platform', '|', '$shop_id', '|', { $toUpper: '$seller_sku' }] }] } },
          units: { $sum: '$quantity_on_hand' },
        },
      },
      { $match: { 'skus.1': { $exists: true } } },
    ])
    .toArray();
  const binCodes = new Map(
    (await mongoose.connection.collection('bin_locations').find({ _id: { $in: mixed.map((m) => m._id) } }, { projection: { bin_code: 1 } }).toArray()).map((b) => [
      String(b._id),
      String(b.bin_code),
    ]),
  );
  console.log(`\nÔ đang chứa từ 2 mã trở lên (${String(mixed.length)}) — cần "Chuyển ô" bớt mã trước khi nhập thêm:`);
  for (const m of mixed) console.log(`  ${binCodes.get(String(m._id)) ?? String(m._id)}: ${m.skus.join(', ')} (${String(m.units)} cái)`);

  await mongoose.disconnect();
}

main().catch(async (error: unknown) => {
  console.error(error);
  await mongoose.disconnect();
  process.exit(1);
});
