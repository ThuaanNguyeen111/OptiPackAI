import mongoose from 'mongoose';

/**
 * 21/12/2026 — ĐẾM ĐƠN THEO TRẠNG THÁI (chỉ đọc). Để chọn trạng thái nào giữ lại trong ô lọc "Trạng thái" ở trang
 * Đơn hàng, và xem các đơn "Hoàn về OK" (shipped_back_success) trước khi xoá.
 *   cd be
 *   npx ts-node -r dotenv/config scripts/count-order-statuses.ts
 */
async function main(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI (chạy trong be/ với -r dotenv/config).');
  const conn = await mongoose.createConnection(uri).asPromise();
  const db = conn.db;
  if (!db) throw new Error('Không mở được database.');
  const rows = await db.collection('orders').aggregate<{ _id: { status: string; platform: string }; n: number }>([
    { $group: { _id: { status: '$status', platform: '$platform' }, n: { $sum: 1 } } },
    { $sort: { '_id.status': 1, '_id.platform': 1 } },
  ]).toArray();
  const byStatus = new Map<string, string[]>();
  for (const r of rows) byStatus.set(r._id.status, [...(byStatus.get(r._id.status) ?? []), `${r._id.platform} ${String(r.n)}`]);
  console.log('Số đơn theo trạng thái (theo sàn):');
  for (const [status, parts] of byStatus) console.log(`  ${status.padEnd(22)} ${parts.join(' · ')}`);
  const back = await db.collection('orders').find({ status: 'shipped_back_success' })
    .project({ platform: 1, shop_id: 1, platform_order_id: 1, consolidated_group_id: 1, is_demo: 1, updated_at: 1 }).toArray();
  console.log(`\nĐơn "Hoàn về OK" (shipped_back_success): ${String(back.length)}`);
  for (const o of back) {
    const g = o.consolidated_group_id ? await db.collection('order_groups').findOne({ _id: o.consolidated_group_id }, { projection: { group_code: 1, fulfillment_status: 1 } }) : null;
    console.log(`  - ${String(o.platform)} shop ${String(o.shop_id)} đơn ${String(o.platform_order_id)} · nhóm ${String(g?.group_code ?? '-')} (${String(g?.fulfillment_status ?? '-')}) · demo ${String(o.is_demo ?? false)}`);
  }
  await conn.close();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
