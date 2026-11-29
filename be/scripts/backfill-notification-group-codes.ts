import mongoose, { type Types } from 'mongoose';
import { groupCodeLabel } from '../src/modules/order-groups/utils/group-code.util';

/**
 * AOFP-354 — thông báo cũ ghi ID nhóm thô ("Đơn hàng #6abd0c4c…", "…5d8223c6") trong tiêu đề/nội dung.
 * Thay bằng mã nhóm nghiệp vụ (group_code). Mặc định chạy thử; `--apply` mới ghi (bulkWrite).
 *   cd be && npx ts-node -r dotenv/config scripts/backfill-notification-group-codes.ts [--apply]
 */
interface Row { _id: Types.ObjectId; title: string; message: string }

/** codeOf: mã nhóm; null = nhóm có nhưng chưa có mã; undefined = không phải nhóm / nhóm đã xoá. */
export function rewriteGroupRefs(text: string, codeOf: (hex: string) => string | null | undefined, tails: Map<string, string>): string {
  // Nhóm không còn trong DB (dữ liệu thử đã xoá) → "đã xoá", không để lại ID.
  const label = (hex: string): string => {
    const code = codeOf(hex);
    return code === undefined ? 'đã xoá' : groupCodeLabel(code);
  };
  return text
    .replace(/No matching document found for id "[0-9a-f]{24}" version \d+ modifiedPaths "[^"]*"/g, 'lỗi hệ thống, chi tiết trong nhật ký máy chủ')
    // Không dùng \b trước chữ có dấu: \b của JS chỉ hiểu ký tự ASCII.
    .replace(/(Đ|đ)ơn hàng #([0-9a-f]{24})\b/g, (_m, d: string, hex: string) => `${d === 'Đ' ? 'N' : 'n'}hóm đơn ${label(hex)}`)
    .replace(/cho đơn #([0-9a-f]{24})\b/g, (_m, hex: string) => `cho nhóm đơn ${label(hex)}`)
    .replace(/(nhóm|Nhóm đơn) #([0-9a-f]{24})\b/g, (_m, word: string, hex: string) => `${word} ${label(hex)}`)
    // ID 24 ký tự khác: chỉ thay khi đúng là nhóm đơn.
    .replace(/#?\b([0-9a-f]{24})\b/g, (m, hex: string) => (codeOf(hex) === undefined ? m : label(hex)))
    .replace(/…([0-9a-f]{8})\b/g, (m, tail: string) => tails.get(tail) ?? m)
    .replace('Packaging Staff đã từ chối', 'Nhân viên đóng gói đã từ chối');
}

async function main(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI.');
  const apply = process.argv.includes('--apply');
  const conn = await mongoose.createConnection(uri).asPromise();
  try {
    const db = conn.db;
    if (!db) throw new Error('Không mở được database.');
    const groups = await db.collection<{ _id: Types.ObjectId; group_code?: string | null }>('order_groups')
      .find({}, { projection: { group_code: 1 } }).toArray();
    const codes = new Map(groups.map((g) => [g._id.toHexString(), g.group_code ?? null]));
    const tails = new Map(groups.flatMap((g) => (g.group_code ? [[g._id.toHexString().slice(-8), g.group_code] as const] : [])));
    const rows = await db.collection<Row>('notifications')
      .find({ $or: [{ title: /[0-9a-f]{24}|…[0-9a-f]{8}|Packaging Staff/ }, { message: /[0-9a-f]{24}|…[0-9a-f]{8}|Packaging Staff/ }] }, { projection: { title: 1, message: 1 } })
      .toArray();
    const ops = rows.flatMap((row) => {
      const title = rewriteGroupRefs(row.title, (hex) => (codes.has(hex) ? codes.get(hex) ?? null : undefined), tails);
      const message = rewriteGroupRefs(row.message, (hex) => (codes.has(hex) ? codes.get(hex) ?? null : undefined), tails);
      return title === row.title && message === row.message ? [] : [{ updateOne: { filter: { _id: row._id }, update: { $set: { title, message } } } }];
    });
    console.log(`${String(ops.length)}/${String(rows.length)} thông báo sẽ đổi. Ví dụ:`);
    for (const op of ops.slice(0, 5)) console.log(`  ${op.updateOne.update.$set.title}`);
    if (!apply || ops.length === 0) return;
    const result = await db.collection<Row>('notifications').bulkWrite(ops);
    console.log(`Đã cập nhật ${String(result.modifiedCount)} thông báo.`);
  } finally {
    await conn.close();
  }
}

if (require.main === module) void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
