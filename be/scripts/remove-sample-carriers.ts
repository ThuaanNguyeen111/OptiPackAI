import mongoose from 'mongoose';

/**
 * ===================================================================
 * 01/12/2026 — bỏ 2 hãng MẪU SAMPLE-EXPRESS / SAMPLE-ECONOMY
 * ===================================================================
 * Hai hãng này do `scripts/seed-shipping-carriers.ts` (đã xoá) tạo với bảng cước số tự đặt, để
 * chạy thử luồng báo giá khi chưa có hãng thật. Nay đã có GHN (giao thường) và Ahamove (giao
 * hỏa tốc) nên bỏ hẳn: báo giá không còn ra số giả.
 *
 *   npx ts-node -r dotenv/config scripts/remove-sample-carriers.ts            (chạy thử, chỉ đếm)
 *   npx ts-node -r dotenv/config scripts/remove-sample-carriers.ts --apply
 *
 * Việc làm khi --apply:
 *  - xoá 2 hãng khỏi `shipping_carriers`;
 *  - cài đặt giao hàng đang chọn hãng mặc định là hãng mẫu → đổi sang GHN (nếu có), không thì bỏ trống.
 * Vận đơn cũ của hãng mẫu GIỮ NGUYÊN (lịch sử); vận đơn còn đang giao vẫn bấm tay được như trước.
 * Chạy lại an toàn.
 * ===================================================================
 */
export const SAMPLE_CARRIER_CODES = ['SAMPLE-EXPRESS', 'SAMPLE-ECONOMY'] as const;
const OPEN_STATUSES = ['awaiting_pickup', 'in_transit', 'out_for_delivery', 'delivery_failed', 'returning_to_warehouse'];

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI.');
  const conn = await mongoose.createConnection(uri).asPromise();
  const db = conn.db;
  if (!db) throw new Error('Không mở được database.');
  console.log(apply ? '== GHI THẬT ==' : '== CHẠY THỬ (thêm --apply để ghi) ==');

  const codes = [...SAMPLE_CARRIER_CODES];
  const carriers = db.collection('shipping_carriers');
  const settings = db.collection('shipping_settings');
  const shipments = db.collection('shipments');
  const [found, settingsUsing, openShipments, ghn] = await Promise.all([
    carriers.find({ code: { $in: codes } }).project({ code: 1 }).toArray(),
    settings.countDocuments({ default_carrier_code: { $in: codes } }),
    shipments.countDocuments({ carrier_code: { $in: codes }, status: { $in: OPEN_STATUSES } }),
    carriers.findOne({ code: 'GHN', is_active: true }, { projection: { code: 1 } }),
  ]);
  console.log(`Hãng mẫu còn trong DB: ${found.map((c) => String(c.code)).join(', ') || '(không có)'}`);
  console.log(`Cài đặt đang chọn hãng mẫu làm mặc định: ${String(settingsUsing)}`);
  console.log(`Vận đơn hãng mẫu còn đang giao (giữ nguyên, bấm tay như cũ): ${String(openShipments)}`);

  if (apply) {
    const del = await carriers.deleteMany({ code: { $in: codes } });
    const upd = await settings.updateMany(
      { default_carrier_code: { $in: codes } },
      { $set: { default_carrier_code: ghn ? 'GHN' : null } },
    );
    console.log(`Đã xoá ${String(del.deletedCount)} hãng mẫu; đổi hãng mặc định ở ${String(upd.modifiedCount)} cài đặt sang ${ghn ? 'GHN' : '(trống)'}.`);
  }
  await conn.close();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
