import mongoose, { type Types } from 'mongoose';

/**
 * 21/12/2026 — XEM NHANH 1 NHÓM ĐƠN (chỉ đọc, không ghi gì) để tìm vì sao nhóm không hiện ở bàn đóng gói.
 *   cd be
 *   npx ts-node -r dotenv/config scripts/inspect-order-group.ts --group=NG-261221-5E6166CA25
 * In: trạng thái nhóm, các đơn (sàn, trạng thái), kế hoạch đóng gói (trạng thái, còn hiệu lực, người đóng),
 * và vị trí của nhóm trong danh sách mà trang Đóng gói tải (100 nhóm mới nhất).
 */
async function main(): Promise<void> {
  const code = (process.argv.find((a) => a.startsWith('--group=')) ?? '').slice('--group='.length).trim().toUpperCase();
  if (!code) throw new Error('Cần --group=NG-…');
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI (chạy trong be/ với -r dotenv/config).');
  const conn = await mongoose.createConnection(uri).asPromise();
  const db = conn.db;
  if (!db) throw new Error('Không mở được database.');
  const g = await db.collection('order_groups').findOne({ group_code: code });
  if (!g) {
    console.log(`Không thấy nhóm ${code}.`);
    await conn.close();
    return;
  }
  const id = g._id as Types.ObjectId;
  console.log(`Nhóm ${code} (${String(id)})`);
  console.log(`  trạng thái: ${String(g.fulfillment_status)} · sàn nhóm: ${String(g.platform)} · shop: ${String(g.shop_id)} · kho: ${String(g.warehouse_id ?? '-')}`);
  console.log(`  tạo: ${String(g.created_at)} · ưu tiên: ${String(g.order_priority)} · is_demo: ${String(g.is_demo ?? '-')} · active_order_count lưu: ${String(g.active_order_count ?? '-')}`);
  const orders = await db.collection('orders').find({ consolidated_group_id: id }).project({ platform: 1, platform_order_id: 1, status: 1, is_active: 1 }).toArray();
  for (const o of orders) console.log(`  - đơn ${String(o.platform)} ${String(o.platform_order_id)} · ${String(o.status)} · is_active ${String(o.is_active)}`);
  const plans = await db.collection('packing_plans').find({ order_group_id: id }).project({ status: 1, is_active: 1, assigned_packer_id: 1, created_at: 1 }).sort({ created_at: 1 }).toArray();
  for (const p of plans) console.log(`  - kế hoạch ${String(p._id)} · ${String(p.status)} · còn hiệu lực ${String(p.is_active)} · người đóng ${String(p.assigned_packer_id ?? '-')}`);
  if (plans.length === 0) console.log('  - CHƯA có kế hoạch đóng gói');
  const newer = await db.collection('order_groups').countDocuments({ created_at: { $gt: g.created_at } });
  console.log(`  số nhóm tạo SAU nhóm này: ${String(newer)} (trang Đóng gói chỉ tải 100 nhóm mới nhất → ${newer >= 100 ? 'NHÓM NÀY BỊ CẮT KHỎI DANH SÁCH' : 'nằm trong danh sách'})`);
  await conn.close();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
