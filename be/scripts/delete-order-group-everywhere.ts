import mongoose, { type ClientSession, type Types } from 'mongoose';
import { storeCollectionName } from '../src/modules/storefront/store-collections';

type Db = NonNullable<mongoose.Connection['db']>;
type Doc = Record<string, unknown> & { _id: Types.ObjectId };

/**
 * ===================================================================
 * XOÁ HẲN MỘT NHÓM ĐƠN Ở MỌI TRẠNG THÁI — CẢ OPTIPACK LẪN 2 WEBSITE (21/12/2026)
 * ===================================================================
 * Thuận yêu cầu (21/12 18:31): xoá nhóm NG-261220-B48DBBB401 (hỏa tốc AURELLE, vận đơn Ahamove 26119B5Y,
 * đã giao, "Quá hạn giao 23 giờ") khỏi DB, kể cả phía 2 website AURELLE / Chợ Phiên.
 * Khác `delete-stale-order-groups.ts` (chỉ nhóm CHƯA đóng gói): script này nhận cả nhóm đã đóng gói / đã giao /
 * đã trả, xoá luôn vận đơn, phiếu trả hàng.
 *
 *   cd be
 *   npx ts-node -r dotenv/config scripts/delete-order-group-everywhere.ts --group=NG-261220-B48DBBB401          # chạy thử
 *   npx ts-node -r dotenv/config scripts/delete-order-group-everywhere.ts --group=NG-261220-B48DBBB401 --apply  # xoá thật
 *
 * Mỗi nhóm 1 transaction: lỗi giữa chừng thì nhóm đó không đổi gì.
 *   1. Nhả giữ chỗ OptiPack còn active (như StockReservationService.releaseOne).
 *   2. Đơn website còn giữ tồn (stock_state reserved / null) → trả `reserved_quantity` (như releaseOrderStock), đúng shop.
 *   3. Xoá OptiPack: shipment_events, shipments, return_requests, packing_plans, packaging_recommendations, pick_events,
 *      stock_reservations, marketplace_status_outbox, activity_logs, notifications (gắn nhóm / đơn / vận đơn / phiếu),
 *      orders, order_groups.
 *   4. Xoá website (đúng bộ collection của từng shop: storefront_* cho AURELLE, chophien_* cho Chợ Phiên):
 *      order_events, return_requests, shipments, payments, order_items, orders.
 *
 * DỪNG, KHÔNG XOÁ GÌ khi: không tìm thấy nhóm; có phiếu trả hàng tạo ĐƠN ĐỔI (replacement) — đơn đổi nằm ở
 * nhóm khác, xoá một nửa sẽ để lại dữ liệu mồ côi.
 *
 * KHÔNG ĐỤNG: tồn trên kệ, sổ kho (inventory_movements, packaging_movements — hàng đã giao vẫn là đã xuất),
 *   tồn website quantity_on_hand, tài khoản khách, bộ nhớ AI đóng gói (packing_guide_*), vận đơn ở hãng
 *   GHN/Ahamove, đơn thật trên Lazada/Tiki (đơn sàn khác chỉ bị xoá khỏi OptiPack — script in cảnh báo).
 * ===================================================================
 */
const STOREFRONT = ['aurelle', 'chophien'];

function totalIdOf(stockKey: string, warehouseId: unknown): string {
  return warehouseId ? `${(warehouseId as Types.ObjectId).toString()}|${stockKey}` : stockKey;
}

interface Args { codes: string[]; apply: boolean }
function argsOf(): Args {
  const codes: string[] = [];
  let apply = false;
  for (const arg of process.argv.slice(2)) {
    if (arg === '--apply') apply = true;
    else if (arg.startsWith('--group=')) codes.push(arg.slice('--group='.length).trim().toUpperCase());
    else throw new Error(`Cờ không biết: ${arg}. Dùng --group=<mã nhóm> (nhiều lần) và --apply.`);
  }
  if (codes.length === 0 || codes.some((c) => !/^NG-\d{6}-[0-9A-F]{10}$/.test(c))) {
    throw new Error('Cần ít nhất một --group=NG-yymmdd-XXXXXXXXXX (đúng định dạng mã nhóm).');
  }
  return { codes, apply };
}

/** Đơn website của từng shop (platform_order_id OptiPack = public_order_id website). */
async function websiteOrders(db: Db, orders: Doc[]): Promise<Map<string, Doc[]>> {
  const out = new Map<string, Doc[]>();
  for (const store of STOREFRONT) {
    const ids = orders
      .filter((o) => o.platform === store)
      .map((o) => Number(o.platform_order_id))
      .filter((n) => Number.isFinite(n));
    if (ids.length === 0) continue;
    const found = (await db.collection(storeCollectionName(store, 'storefront_orders')).find({ public_order_id: { $in: ids } }).toArray()) as Doc[];
    out.set(store, found);
  }
  return out;
}

async function deleteGroup(db: Db, session: ClientSession, group: Doc, orders: Doc[], web: Map<string, Doc[]>): Promise<void> {
  const groupId = group._id;
  const byGroup = { order_group_id: groupId };
  // 1) nhả giữ chỗ OptiPack
  const active = (await db.collection('stock_reservations').find({ ...byGroup, status: 'active' }, { session }).toArray()) as Doc[];
  for (const r of active) {
    const qty = Number(r.quantity_reserved ?? 0);
    await db.collection('stock_reservations').updateOne({ _id: r._id, status: 'active' }, { $set: { status: 'released', quantity_reserved: 0 } }, { session });
    if (qty > 0) {
      await db.collection<{ _id: string }>('stock_reservation_totals').updateOne({ _id: totalIdOf(String(r.stock_key), r.warehouse_id) }, { $inc: { reserved: -qty } }, { session });
    }
  }
  // 2) nhả giữ tồn website (đúng shop)
  for (const [store, list] of web) {
    for (const so of list) {
      const flipped = await db.collection(storeCollectionName(store, 'storefront_orders')).updateOne(
        { _id: so._id, stock_state: { $in: ['reserved', null] } },
        { $set: { stock_state: 'released' } },
        { session },
      );
      if (flipped.modifiedCount !== 1) continue;
      const lines = await db.collection(storeCollectionName(store, 'storefront_order_items')).find({ order_id: so._id }, { session }).toArray();
      for (const line of lines) {
        const units = Math.max(0, Number(line.quantity ?? 0) - Number(line.short_quantity ?? 0));
        if (units === 0) continue;
        await db.collection(storeCollectionName(store, 'storefront_inventory_stocks')).updateOne(
          { variant_id: line.variant_id },
          [{ $set: { reserved_quantity: { $max: [0, { $subtract: ['$reserved_quantity', units] }] }, updated_at: new Date() } }],
          { session },
        );
      }
    }
  }
  // 3) xoá OptiPack
  const orderIds = orders.map((o) => o._id);
  const shipmentIds = (await db.collection('shipments').find(byGroup, { session, projection: { _id: 1 } }).toArray()).map((s) => s._id);
  const returnIds = (await db.collection('return_requests').find(byGroup, { session, projection: { _id: 1 } }).toArray()).map((r) => r._id);
  const related = [groupId, ...orderIds, ...shipmentIds, ...returnIds];
  const steps: [string, Record<string, unknown>][] = [
    ['shipment_events', { shipment_id: { $in: shipmentIds } }],
    ['shipments', { _id: { $in: shipmentIds } }],
    ['return_requests', { _id: { $in: returnIds } }],
    ['packing_plans', byGroup],
    ['packaging_recommendations', byGroup],
    ['pick_events', byGroup],
    ['stock_reservations', byGroup],
    ['marketplace_status_outbox', byGroup],
    ['activity_logs', byGroup],
    // related_entity_id có nơi lưu chuỗi, có nơi lưu ObjectId → xoá cả hai dạng.
    ['notifications', { related_entity_id: { $in: [...related, ...related.map(String)] } }],
    ['orders', { _id: { $in: orderIds } }],
    ['order_groups', { _id: groupId }],
  ];
  // 4) xoá website, đúng bộ collection của từng shop
  for (const [store, list] of web) {
    const ids = list.map((o) => o._id);
    for (const name of ['storefront_order_events', 'storefront_return_requests', 'storefront_shipments', 'storefront_payments', 'storefront_order_items']) {
      steps.push([storeCollectionName(store, name), { order_id: { $in: ids } }]);
    }
    steps.push([storeCollectionName(store, 'storefront_orders'), { _id: { $in: ids } }]);
  }
  for (const [name, filter] of steps) {
    const res = await db.collection(name).deleteMany(filter, { session });
    if (res.deletedCount > 0) console.log(`    xoá ${name}: ${String(res.deletedCount)}`);
  }
}

async function main(): Promise<void> {
  const { codes, apply } = argsOf();
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI (chạy trong thư mục be/ với -r dotenv/config).');
  const conn = await mongoose.createConnection(uri).asPromise();
  const db = conn.db;
  if (!db) throw new Error('Không mở được database.');
  console.log(apply ? '== GHI THẬT ==' : '== CHẠY THỬ (thêm --apply để xoá) ==');

  let failed = 0;
  for (const code of codes) {
    const group = (await db.collection('order_groups').findOne({ group_code: code }));
    if (!group) {
      console.log(`\n${code}: KHÔNG TÌM THẤY — bỏ qua.`);
      failed += 1;
      continue;
    }
    const orders = (await db.collection('orders').find({ consolidated_group_id: group._id }).toArray()) as Doc[];
    const web = await websiteOrders(db, orders);
    const shipments = await db.collection('shipments').find({ order_group_id: group._id }).project({ status: 1, carrier_code: 1, 'carrier_parcels.carrier_order_code': 1, tracking_code: 1 }).toArray();
    const returns = await db.collection('return_requests').find({ order_group_id: group._id }).project({ rma_code: 1, status: 1, replacement_group_id: 1, replacement_order_id: 1 }).toArray();

    console.log(`\n${code} · trạng thái ${String(group.fulfillment_status)} · ${String(orders.length)} đơn`);
    for (const o of orders) console.log(`  - đơn ${String(o.platform)} ${String(o.platform_order_id)} · ${String(o.status)}`);
    for (const [store, list] of web) console.log(`  - website ${store}: ${String(list.length)} đơn (${list.map((s) => `${String(s.public_order_id)}/${String(s.status)}`).join(', ')})`);
    for (const s of shipments) {
      const atCarrier = ((s.carrier_parcels ?? []) as { carrier_order_code?: string | null }[]).map((p) => p.carrier_order_code).filter(Boolean);
      console.log(`  - vận đơn ${String(s.tracking_code ?? s._id)} · ${String(s.status)} · hãng ${String(s.carrier_code ?? '-')}${atCarrier.length > 0 ? ` · mã hãng ${atCarrier.join(', ')} (KHÔNG huỷ ở hãng)` : ''}`);
    }
    for (const r of returns) console.log(`  - phiếu trả hàng ${String(r.rma_code)} · ${String(r.status)}`);
    const others = orders.filter((o) => !STOREFRONT.includes(String(o.platform)));
    if (others.length > 0) console.log(`  ⚠ ${String(others.length)} đơn sàn khác (${others.map((o) => String(o.platform)).join(', ')}) chỉ xoá khỏi OptiPack — đơn trên sàn vẫn còn.`);
    const missingWeb = orders.filter((o) => STOREFRONT.includes(String(o.platform))).length - [...web.values()].reduce((n, l) => n + l.length, 0);
    if (missingWeb > 0) console.log(`  ⚠ ${String(missingWeb)} đơn website không còn bản phía website (đã xoá trước đó?).`);
    if (returns.some((r) => Boolean(r.replacement_group_id ?? r.replacement_order_id))) {
      console.log('  ✖ DỪNG: có phiếu trả hàng đã tạo ĐƠN ĐỔI ở nhóm khác — xử lý tay, không xoá nhóm này.');
      failed += 1;
      continue;
    }
    if (!apply) continue;

    const session = await conn.startSession();
    try {
      await session.withTransaction(async () => {
        await deleteGroup(db, session, group, orders, web);
      });
      console.log(`  ✔ Đã xoá ${code}.`);
    } catch (error: unknown) {
      failed += 1;
      console.error(`  ✖ Lỗi, nhóm ${code} giữ nguyên: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      await session.endSession();
    }
  }
  if (!apply) console.log('\nChưa ghi gì. Kiểm tra danh sách trên rồi chạy lại với --apply.');
  await conn.close();
  if (failed > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
