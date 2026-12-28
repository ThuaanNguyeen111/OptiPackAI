import mongoose from 'mongoose';
import { orderIdsOf, recipientIdentity } from '../src/modules/packing/utils/shared-parcel.util';

/**
 * ===================================================================
 * AOFP-768 (issue #657) — rà kiện đang chứa đơn của NHIỀU người nhận
 * ===================================================================
 * Từ 24/12/2026 (commit 5f244f5c) bộ giải không bao giờ xếp đơn của hai người nhận khác nhau vào chung kiện
 * (`bucketAllocations`: cùng khoá gộp VÀ cùng tên + SĐT đã chuẩn hoá mới giải chung). Kế hoạch tính TRƯỚC ngày đó
 * có thể còn kiện trộn (cùng SĐT khác tên, hoặc kiện xếp tay). Script này CHỈ ĐỌC: liệt kê các kiện đó theo trạng
 * thái kế hoạch để biết nhóm nào cần bấm «Tính lại». Không sửa gì — kiện đã niêm phong thì không tính lại được.
 *
 *   npx ts-node -r dotenv/config scripts/find-mixed-recipient-parcels.ts
 * ===================================================================
 */

interface PlanRow {
  status: string;
  order_group_id: mongoose.Types.ObjectId;
  parcels?: { parcel_no: number; status: string; order_id: mongoose.Types.ObjectId; order_ids?: mongoose.Types.ObjectId[] }[];
}
interface OrderRow {
  recipient?: { full_name?: string | null; phone?: string | null };
}
interface GroupRow {
  _id: mongoose.Types.ObjectId;
  group_code?: string;
}

/** Kế hoạch còn tính lại được (chưa bắt đầu đóng). */
const RECOMPUTABLE = new Set(['ready', 'failed', 'rejected']);

async function run(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI');
  await mongoose.connect(uri);
  const db = mongoose.connection.db;
  if (!db) throw new Error('Chưa kết nối được cơ sở dữ liệu');
  const plans = await db
    .collection('packing_plans')
    .find({ is_active: true })
    .project<PlanRow>({ status: 1, order_group_id: 1, 'parcels.parcel_no': 1, 'parcels.status': 1, 'parcels.order_id': 1, 'parcels.order_ids': 1 })
    .toArray();
  const rows: { group: string; status: string; parcelNo: number; parcelStatus: string; recipients: number; recomputable: boolean }[] = [];
  for (const plan of plans) {
    for (const parcel of plan.parcels ?? []) {
      const ids = orderIdsOf(parcel);
      if (ids.length < 2) continue;
      const orders = await db
        .collection('orders')
        .find({ _id: { $in: ids } })
        .project<OrderRow>({ 'recipient.full_name': 1, 'recipient.phone': 1 })
        .toArray();
      // Cùng định nghĩa "cùng người nhận" với bộ giải; không chắc là ai (tên / SĐT bị che) thì tính là người khác.
      const who = new Set(orders.map((o, i) => recipientIdentity(o.recipient?.full_name, o.recipient?.phone) ?? `không-rõ-${String(i)}`));
      if (who.size < 2) continue;
      const group = await db.collection<GroupRow>('order_groups').findOne({ _id: plan.order_group_id }, { projection: { group_code: 1 } });
      rows.push({ group: group?.group_code ?? plan.order_group_id.toString(), status: plan.status, parcelNo: parcel.parcel_no, parcelStatus: parcel.status, recipients: who.size, recomputable: RECOMPUTABLE.has(plan.status) });
    }
  }
  console.log(`Kế hoạch đang hoạt động: ${String(plans.length)}. Kiện trộn nhiều người nhận: ${String(rows.length)}.`);
  for (const r of rows) {
    console.log(`  ${r.group} · kế hoạch ${r.status} · kiện ${String(r.parcelNo)} (${r.parcelStatus}) · ${String(r.recipients)} người nhận → ${r.recomputable ? 'bấm «Tính lại» để tách kiện' : 'đã bắt đầu / đã đóng, không tính lại được'}`);
  }
  await mongoose.disconnect();
}

run().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
