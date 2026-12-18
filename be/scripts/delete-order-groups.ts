import mongoose, { type Types } from 'mongoose';

/**
 * ===================================================================
 * 18/12/2026 — xoá nhóm đơn (và dữ liệu OptiPack gắn với nó) theo MÃ NHÓM
 * ===================================================================
 * Dùng để dọn đơn demo / đơn kẹt trên màn hình (vd vận đơn "Đang giao / Quá hạn" không có mã hãng,
 * hoặc nhóm "Chờ giao" của đơn đã huỷ trên sàn).
 *
 *   npx ts-node -r dotenv/config scripts/delete-order-groups.ts --group=NG-261005-FCCE11A2D0
 *   npx ts-node -r dotenv/config scripts/delete-order-groups.ts --group=NG-A --group=NG-B --apply
 *
 * Không có --apply = chạy thử: chỉ liệt kê và đếm, KHÔNG xoá gì. Có thể truyền nhiều --group.
 *
 * XOÁ (theo đúng các nhóm được chọn, trong 1 transaction):
 *   shipment_events, shipments, packing_plans, pick_events, stock_reservations,
 *   marketplace_status_outbox, activity_logs, notifications (gắn với nhóm hoặc đơn), orders, order_groups.
 *
 * KHÔNG XOÁ (cố ý):
 *   - inventory_movements, packaging_movements: sổ cái chỉ-thêm. Hàng và thùng đã trừ thật, xoá sổ sẽ
 *     làm sổ lệch với tồn thực tế.
 *   - stock_reservation_totals: số giữ chỗ tổng. Script dừng nếu nhóm còn giữ chỗ chưa `released`.
 *   - return_requests: nhóm đã có phiếu trả thì dừng (phiếu trả gắn tồn kho / hoàn tiền).
 *   - storefront_orders (đơn trên website AURELLE / Chợ Phiên): chỉ dọn phía OptiPack.
 *
 * Lưu ý: nếu shop sàn của đơn VẪN đang kết nối, lần đồng bộ sau có thể kéo đơn về lại (script báo cảnh
 * báo). Chạy lại sau khi đã xoá chỉ báo "không còn nhóm nào".
 * ===================================================================
 */
function groupCodesFromArgs(): { codes: string[]; apply: boolean } {
  const args = process.argv.slice(2);
  const codes: string[] = [];
  let apply = false;
  for (const arg of args) {
    if (arg === '--apply') apply = true;
    else if (arg.startsWith('--group=')) codes.push(arg.slice('--group='.length).trim());
    else throw new Error(`Cờ không biết: ${arg}. Dùng --group=<mã nhóm> (nhiều lần được) và --apply.`);
  }
  if (codes.length === 0 || codes.some((c) => !/^NG-\d{6}-[0-9A-F]{10}$/i.test(c))) {
    throw new Error('Cần ít nhất một --group=NG-yymmdd-XXXXXXXXXX (đúng định dạng mã nhóm).');
  }
  return { codes: codes.map((c) => c.toUpperCase()), apply };
}

async function main(): Promise<void> {
  const { codes, apply } = groupCodesFromArgs();
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI.');
  const conn = await mongoose.createConnection(uri).asPromise();
  const db = conn.db;
  if (!db) throw new Error('Không mở được database.');
  console.log(apply ? '== GHI THẬT ==' : '== CHẠY THỬ (thêm --apply để xoá) ==');

  const groups = await db
    .collection('order_groups')
    .find({ group_code: { $in: codes } })
    .project({ group_code: 1, fulfillment_status: 1, platform: 1, shop_id: 1 })
    .toArray();
  const found = new Set(groups.map((g) => String(g.group_code)));
  for (const code of codes) if (!found.has(code)) console.log(`• ${code}: không tìm thấy (đã xoá hoặc sai mã).`);
  if (groups.length === 0) {
    console.log('Không còn nhóm nào — không có gì để xoá.');
    await conn.close();
    return;
  }
  const groupIds = groups.map((g) => g._id as Types.ObjectId);
  const orders = await db
    .collection('orders')
    .find({ consolidated_group_id: { $in: groupIds } })
    .project({ platform: 1, platform_order_id: 1, status: 1 })
    .toArray();
  const orderIds = orders.map((o) => o._id as Types.ObjectId);
  const shipments = await db
    .collection('shipments')
    .find({ order_group_id: { $in: groupIds } })
    .project({ shipment_code: 1, tracking_code: 1, status: 1 })
    .toArray();
  const shipmentIds = shipments.map((s) => s._id as Types.ObjectId);

  for (const group of groups) {
    const ship = shipments.find((s) => String(s.order_group_id) === String(group._id));
    console.log(
      `• ${String(group.group_code)} [${String(group.platform)} / shop ${String(group.shop_id)}] trạng thái ${String(group.fulfillment_status)}` +
        (ship ? ` · vận đơn ${String(ship.shipment_code)} (${String(ship.status)})` : ' · chưa có vận đơn'),
    );
    const shop = await db
      .collection('marketplace_shops')
      .findOne({ platform: group.platform, shop_id: group.shop_id }, { projection: { is_active: 1 } });
    if (shop?.is_active === true) {
      console.log('  ⚠ Shop sàn của nhóm này VẪN đang kết nối — đơn có thể bị đồng bộ về lại.');
    }
  }
  console.log(`Đơn sàn: ${orders.map((o) => `${String(o.platform)}:${String(o.platform_order_id)} (${String(o.status)})`).join(', ')}`);

  const byGroup = { order_group_id: { $in: groupIds } };
  const returns = await db.collection('return_requests').countDocuments(byGroup);
  if (returns > 0) throw new Error(`Có ${String(returns)} phiếu trả hàng gắn với nhóm — dừng, không xoá gì.`);
  const reservations = await db.collection('stock_reservations').find(byGroup).project({ status: 1 }).toArray();
  if (reservations.some((r) => r.status !== 'released')) {
    throw new Error('Có giữ chỗ chưa ở trạng thái released — xoá sẽ làm lệch số giữ chỗ. Dừng.');
  }

  const steps: { name: string; filter: Record<string, unknown> }[] = [
    { name: 'shipment_events', filter: { shipment_id: { $in: shipmentIds } } },
    { name: 'shipments', filter: { _id: { $in: shipmentIds } } },
    { name: 'packing_plans', filter: byGroup },
    { name: 'pick_events', filter: byGroup },
    { name: 'stock_reservations', filter: byGroup },
    { name: 'marketplace_status_outbox', filter: byGroup },
    { name: 'activity_logs', filter: byGroup },
    { name: 'notifications', filter: { related_entity_id: { $in: [...groupIds, ...orderIds] } } },
    { name: 'orders', filter: { _id: { $in: orderIds } } },
    { name: 'order_groups', filter: { _id: { $in: groupIds } } },
  ];
  console.log('\nSẽ xoá:');
  for (const step of steps) {
    const n = await db.collection(step.name).countDocuments(step.filter);
    console.log(`  ${step.name.padEnd(28)} ${String(n)}`);
  }

  if (!apply) {
    console.log('\nChưa xoá gì. Thêm --apply để xoá thật.');
    await conn.close();
    return;
  }
  const session = await conn.startSession();
  try {
    await session.withTransaction(async () => {
      for (const step of steps) {
        const res = await db.collection(step.name).deleteMany(step.filter, { session });
        console.log(`  đã xoá ${String(res.deletedCount).padStart(3)} ${step.name}`);
      }
    });
  } finally {
    await session.endSession();
  }
  console.log('\nXong. Sổ cái kho / vật liệu được giữ nguyên.');
  await conn.close();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
