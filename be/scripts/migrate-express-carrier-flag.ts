import mongoose from 'mongoose';

/**
 * ===================================================================
 * 01/12/2026 — bỏ shop tự giao: hỏa tốc giao qua Ahamove
 * ===================================================================
 * 1. order_groups: đổi tên trường `requires_self_delivery` → `requires_express_carrier`
 *    (nhóm hỏa tốc AURELLE nay chỉ giao qua Ahamove, không còn "shop tự giao").
 * 2. shipments: bỏ `shipper_id` (không còn gán nhân viên shop đi giao) và index "Việc của tôi"
 *    `shipper_id_1_status_1_updated_at_-1`. Giữ `shipper_name` / `shipper_phone` (nay là tài xế hãng).
 *
 * Chạy sau khi deploy BE (chạy lại an toàn):
 *   npx ts-node -r dotenv/config scripts/migrate-express-carrier-flag.ts           (chạy thử, chỉ đếm)
 *   npx ts-node -r dotenv/config scripts/migrate-express-carrier-flag.ts --apply
 * ===================================================================
 */
const SHIPPER_INDEX = 'shipper_id_1_status_1_updated_at_-1';

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI.');
  const conn = await mongoose.createConnection(uri).asPromise();
  const db = conn.db;
  if (!db) throw new Error('Không mở được database.');
  console.log(apply ? '== GHI THẬT ==' : '== CHẠY THỬ (thêm --apply để ghi) ==');

  const groups = db.collection('order_groups');
  const shipments = db.collection('shipments');
  const oldFlag = { requires_self_delivery: { $exists: true } };
  const withShipper = { shipper_id: { $exists: true } };
  const [groupCount, expressCount, shipmentCount] = await Promise.all([
    groups.countDocuments(oldFlag),
    groups.countDocuments({ requires_self_delivery: true }),
    shipments.countDocuments(withShipper),
  ]);
  const indexes = await shipments.indexes();
  const hasIndex = indexes.some((i) => i.name === SHIPPER_INDEX);
  console.log(`order_groups còn trường cũ: ${String(groupCount)} (hỏa tốc: ${String(expressCount)})`);
  console.log(`shipments có shipper_id: ${String(shipmentCount)}; index ${SHIPPER_INDEX}: ${hasIndex ? 'có' : 'không'}`);

  if (apply) {
    const g = await groups.updateMany(oldFlag, { $rename: { requires_self_delivery: 'requires_express_carrier' } });
    const s = await shipments.updateMany(withShipper, { $unset: { shipper_id: '' } });
    if (hasIndex) await shipments.dropIndex(SHIPPER_INDEX);
    console.log(`Đã đổi tên ${String(g.modifiedCount)} nhóm, bỏ shipper_id ở ${String(s.modifiedCount)} vận đơn${hasIndex ? ', xoá index' : ''}.`);
  }
  await conn.close();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
