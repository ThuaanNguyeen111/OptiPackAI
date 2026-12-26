import mongoose, { type ClientSession, Types } from 'mongoose';
import { MarketplaceSkuMappingSchema } from '../src/modules/master-skus/schemas/marketplace-sku-mapping.schema';
import { resolveMasterSkus, stockFilterFor } from '../src/modules/master-skus/stock-key.util';
import type { MarketplacePlatform } from '../src/modules/marketplace-integration/enums/platform.enum';
import { InventoryMovement, InventoryMovementSchema } from '../src/modules/warehouse/schemas/inventory-movement.schema';
import { SkuBinAssignment, SkuBinAssignmentSchema } from '../src/modules/warehouse/schemas/sku-bin-assignment.schema';
import { StockLotSchema, type LotAllocation } from '../src/modules/warehouse/schemas/stock-lot.schema';
import { netLotsInHand, StockLotLedger, unitCostOf } from '../src/modules/warehouse/stock-lot.ledger';
import { storeCollectionName } from '../src/modules/storefront/store-collections';

type Db = NonNullable<mongoose.Connection['db']>;
type Doc = Record<string, unknown> & { _id: Types.ObjectId };

/**
 * ===================================================================
 * XOÁ ĐƠN THEO MÃ ĐƠN (KA-…) + TRẢ HÀNG ĐÃ LẤY VỀ KHU LƯU TRỮ — CẢ OPTIPACK LẪN WEBSITE
 * ===================================================================
 * Dùng cho đơn đã lấy hàng (kho đã trừ tồn ô lấy hàng) nhưng CHƯA đóng gói, khi ô lấy hàng đã được bổ sung lại
 * nên hàng đã lấy phải về Khu lưu trữ (ô hệ thống LUU-TRU của kho, mỗi mã 1 dòng), không về ô kệ.
 *
 *   cd be
 *   npx ts-node -r dotenv/config scripts/delete-orders-return-to-storage.ts --order=KA-MXXRFD7Q --order=KA-MXXR9EWR   # chạy thử
 *   ... thêm --apply để ghi thật
 *
 * Không có --apply = CHẠY THỬ: chỉ in, không ghi gì. Mỗi nhóm 1 transaction: lỗi giữa chừng thì nhóm đó không đổi gì.
 *   1. Nhả giữ chỗ OptiPack còn active (như StockReservationService.releaseOne).
 *   2. Hàng đã quét chưa trả (pick_events chưa restocked): cộng vào dòng Khu lưu trữ của đúng mã, GIỮ mã lô + ngày nhập
 *      gốc (StockLotLedger.deposit, như "Chuyển ô"); phần không rõ lô → lô cũ nhất của dòng. Ghi sổ kho `pick_cancel`.
 *   3. Đơn website còn giữ tồn → trả `reserved_quantity` (như delete-order-group-everywhere.ts).
 *   4. Xoá OptiPack: packing_plans, packaging_recommendations, pick_events, stock_reservations, marketplace_status_outbox,
 *      activity_logs, notifications (gắn nhóm / đơn), orders, order_groups.
 *   5. Xoá website (storefront_* / chophien_*): order_events, return_requests, shipments, payments, order_items, orders.
 *
 * DỪNG, KHÔNG XOÁ GÌ khi bất kỳ nhóm nào: không tìm thấy đơn; nhóm còn đơn KHÁC không nằm trong danh sách; nhóm đã
 * đóng gói / giao / trả (có vận đơn, phiếu trả hàng, kế hoạch đang đóng / đã đóng); lượt quét không ghi kho; mã chưa có
 * dòng ở Khu lưu trữ của kho; trả vào sẽ vượt 500 / mã (RESERVE_MAX_PER_SKU trong warehouse.service.ts).
 *
 * KHÔNG ĐỤNG: sổ kho cũ (chỉ thêm dòng mới), ô lấy hàng, tồn website quantity_on_hand, tài khoản khách,
 *   bộ nhớ AI đóng gói (packing_guide_*), đơn trên Lazada/Tiki (đơn sàn khác chỉ xoá khỏi OptiPack).
 * ===================================================================
 */
const STOREFRONT = ['aurelle', 'chophien'];
const STORAGE_BIN_CODE = 'LUU-TRU'; // = STORAGE_BIN_CODE trong warehouse.service.ts
const STORAGE_MAX_PER_SKU = 500; // = RESERVE_MAX_PER_SKU trong warehouse.service.ts
const BLOCKED_STATUSES = ['packed', 'shipped', 'delivered', 'returning', 'returned'];
const BLOCKED_PLAN_STATUSES = ['packing', 'packed'];

interface Args { orderCodes: string[]; apply: boolean }
function argsOf(): Args {
  const orderCodes: string[] = [];
  let apply = false;
  for (const arg of process.argv.slice(2)) {
    if (arg === '--apply') apply = true;
    else if (arg.startsWith('--order=')) orderCodes.push(arg.slice('--order='.length).trim().toUpperCase());
    else throw new Error(`Cờ không biết: ${arg}. Dùng --order=<mã đơn, VD KA-MXXRFD7Q> (nhiều lần) và --apply.`);
  }
  if (orderCodes.length === 0 || orderCodes.some((c) => c.length < 4)) throw new Error('Cần ít nhất một --order=<mã đơn>.');
  return { orderCodes: [...new Set(orderCodes)], apply };
}

function totalIdOf(stockKey: string, warehouseId: unknown): string {
  return warehouseId ? `${(warehouseId as Types.ObjectId).toString()}|${stockKey}` : stockKey;
}

interface PickEventRow {
  _id: Types.ObjectId;
  seller_sku: string;
  scanned_quantity: number;
  warehouse_id?: Types.ObjectId | null;
  restocked_at?: Date | null;
  lot_allocations?: LotAllocation[] | null;
}

interface ReturnLine {
  warehouse: Types.ObjectId;
  storageBin: Types.ObjectId;
  sku: string;
  qty: number;
  filter: Record<string, unknown>;
  lots: LotAllocation[];
}

interface Plan {
  code: string;
  group: Doc;
  orders: Doc[];
  web: Map<string, Doc[]>;
  lines: ReturnLine[];
}

async function websiteOrders(db: Db, orders: Doc[]): Promise<Map<string, Doc[]>> {
  const out = new Map<string, Doc[]>();
  for (const store of STOREFRONT) {
    const ids = orders.filter((o) => o.platform === store).map((o) => Number(o.platform_order_id)).filter((n) => Number.isFinite(n));
    if (ids.length === 0) continue;
    out.set(store, (await db.collection(storeCollectionName(store, 'storefront_orders')).find({ public_order_id: { $in: ids } }).toArray()));
  }
  return out;
}

/** Lô cần đưa vào Khu lưu trữ: lô thật còn trong giỏ (tối đa qty); phần còn lại không rõ lô. */
function lotsFor(events: PickEventRow[], qty: number): LotAllocation[] {
  const out: LotAllocation[] = [];
  let left = qty;
  for (const lot of netLotsInHand(events)) {
    if (left <= 0) break;
    const take = Math.min(left, lot.quantity);
    out.push({ lot_id: lot.lot_id, lot_code: lot.lot_code, received_at: lot.received_at, quantity: take, ...unitCostOf(lot) });
    left -= take;
  }
  return out;
}

async function main(): Promise<void> {
  const { orderCodes, apply } = argsOf();
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI (chạy trong thư mục be/ với -r dotenv/config).');
  const conn = await mongoose.createConnection(uri).asPromise();
  const db = conn.db;
  if (!db) throw new Error('Không mở được database.');
  const assignmentModel = conn.model('SkuBinAssignment', SkuBinAssignmentSchema);
  const lotModel = conn.model('StockLot', StockLotSchema);
  const movementModel = conn.model('InventoryMovement', InventoryMovementSchema);
  const mappingModel = conn.model('MarketplaceSkuMapping', MarketplaceSkuMappingSchema);
  const lots = new StockLotLedger(lotModel as never);
  console.log(apply ? '== GHI THẬT ==' : '== CHẠY THỬ (thêm --apply để xoá) ==');

  try {
    const found = (await db.collection('orders').find({
      $or: [{ platform_order_number: { $in: orderCodes } }, { platform_order_id: { $in: orderCodes } }],
    }).toArray()) as Doc[];
    const problems: string[] = [];
    const codeOf = (o: Doc): string => String(o.platform_order_number ?? o.platform_order_id).toUpperCase();
    for (const code of orderCodes) if (!found.some((o) => codeOf(o) === code)) problems.push(`${code}: không tìm thấy đơn`);

    const groupIds = [...new Set(found.map((o) => (o.consolidated_group_id instanceof Types.ObjectId ? o.consolidated_group_id.toString() : '')).filter(Boolean))];
    for (const o of found) if (!o.consolidated_group_id) problems.push(`${codeOf(o)}: đơn chưa có nhóm — xử lý tay`);
    const plans: Plan[] = [];
    // Kiểm trước dòng Khu lưu trữ sẽ nhận hàng, theo kho + mã (nhiều nhóm cùng mã thì cộng dồn để kiểm giới hạn 500).
    const incoming = new Map<string, { onHand: number; qty: number; sku: string }>();

    for (const gid of groupIds) {
      const group = (await db.collection('order_groups').findOne({ _id: new Types.ObjectId(gid) }));
      if (!group) { problems.push(`nhóm ${gid}: không tìm thấy`); continue; }
      const code = String(group.group_code);
      const orders = (await db.collection('orders').find({ consolidated_group_id: group._id }).toArray()) as Doc[];
      const web = await websiteOrders(db, orders);
      console.log(`\n• ${code} [${String(group.platform)} / shop ${String(group.shop_id)}] trạng thái ${String(group.fulfillment_status)} · ${String(orders.length)} đơn`);
      for (const o of orders) console.log(`    đơn ${codeOf(o)} (${String(o.platform)}:${String(o.platform_order_id)}, ${String(o.status)})`);
      for (const [store, list] of web) console.log(`    website ${store}: ${list.map((s) => `${String(s.order_number ?? s.public_order_id)}/${String(s.status)}`).join(', ') || 'không còn'}`);

      const others = orders.filter((o) => !orderCodes.includes(codeOf(o)));
      if (others.length > 0) problems.push(`${code}: còn đơn khác không nằm trong danh sách (${others.map(codeOf).join(', ')})`);
      if (BLOCKED_STATUSES.includes(String(group.fulfillment_status))) problems.push(`${code}: đã ${String(group.fulfillment_status)} — script chỉ xoá nhóm chưa đóng gói`);
      const byGroup = { order_group_id: group._id };
      if ((await db.collection('shipments').countDocuments(byGroup)) > 0) problems.push(`${code}: có vận đơn`);
      if ((await db.collection('return_requests').countDocuments(byGroup)) > 0) problems.push(`${code}: có phiếu trả hàng`);
      const busyPlans = await db.collection('packing_plans').countDocuments({ ...byGroup, status: { $in: BLOCKED_PLAN_STATUSES } });
      if (busyPlans > 0) problems.push(`${code}: kế hoạch đóng gói đã bắt đầu đóng / đã đóng`);

      // Hàng đã quét chưa trả, gom theo kho + SKU (lượt âm = đã trả/bỏ bớt).
      const events = (await db.collection('pick_events').find({ ...byGroup, restocked_at: null }).toArray()) as unknown as PickEventRow[];
      const perKey = new Map<string, { warehouse: Types.ObjectId; sku: string; events: PickEventRow[]; qty: number }>();
      for (const e of events) {
        if (!e.warehouse_id) { problems.push(`${code}: lượt quét ${e.seller_sku} ×${String(e.scanned_quantity)} không ghi kho — đối soát tay`); continue; }
        const key = `${e.warehouse_id.toString()}|${e.seller_sku}`;
        const cur = perKey.get(key) ?? { warehouse: e.warehouse_id, sku: e.seller_sku, events: [], qty: 0 };
        cur.qty += e.scanned_quantity;
        cur.events.push(e);
        perKey.set(key, cur);
      }
      const platform = group.platform as MarketplacePlatform;
      const shopId = String(group.shop_id);
      const masters = await resolveMasterSkus(mappingModel as never, platform, shopId, [...perKey.values()].map((v) => v.sku));
      const lines: ReturnLine[] = [];
      for (const v of perKey.values()) {
        if (v.qty <= 0) continue;
        const bin = await db.collection('bin_locations').findOne({ warehouse_id: v.warehouse, bin_code: STORAGE_BIN_CODE }, { projection: { _id: 1 } });
        if (!bin) { problems.push(`${code}: kho ${v.warehouse.toString()} chưa có Khu lưu trữ — không trả được ${v.sku} ×${String(v.qty)}`); continue; }
        const filter = { warehouse_id: v.warehouse, bin_location_id: bin._id, ...stockFilterFor(masters.get(v.sku), platform, shopId, v.sku) };
        const row = await assignmentModel.findOne(filter).select('quantity_on_hand').lean();
        if (!row) { problems.push(`${code}: mã ${v.sku} chưa có dòng ở Khu lưu trữ — không trả được ×${String(v.qty)}, đối soát tay`); continue; }
        const key = row._id.toString();
        const acc = incoming.get(key) ?? { onHand: row.quantity_on_hand, qty: 0, sku: v.sku };
        acc.qty += v.qty;
        incoming.set(key, acc);
        const lotList = lotsFor(v.events, v.qty);
        const known = lotList.reduce((s, l) => s + l.quantity, 0);
        console.log(`    đã quét chưa trả: ${v.sku} ×${String(v.qty)} → Khu lưu trữ (đang ${String(row.quantity_on_hand)})` +
          `${lotList.length > 0 ? ` · lô ${lotList.map((l) => `${l.lot_code}×${String(l.quantity)}`).join(', ')}` : ''}${v.qty > known ? ` · ${String(v.qty - known)} không rõ lô` : ''}`);
        lines.push({ warehouse: v.warehouse, storageBin: bin._id, sku: v.sku, qty: v.qty, filter, lots: lotList });
      }
      plans.push({ code, group, orders, web, lines });
    }
    for (const acc of incoming.values()) {
      if (acc.onHand + acc.qty > STORAGE_MAX_PER_SKU) {
        problems.push(`mã ${acc.sku}: Khu lưu trữ đang ${String(acc.onHand)}, trả thêm ${String(acc.qty)} sẽ vượt ${String(STORAGE_MAX_PER_SKU)}`);
      }
    }

    if (problems.length > 0) {
      console.log('\n✖ DỪNG, không xoá gì:');
      for (const p of [...new Set(problems)]) console.log(`  - ${p}`);
      process.exitCode = 1;
      return;
    }
    if (!apply) {
      console.log('\nChưa ghi gì. Kiểm lại danh sách trên rồi chạy lại với --apply.');
      return;
    }

    for (const plan of plans) {
      const session = await conn.startSession();
      try {
        await session.withTransaction(async () => {
          await deletePlan(db, session, plan, { assignmentModel, movementModel, lots });
        });
        console.log(`  ✔ Đã xoá ${plan.code}.`);
      } catch (error: unknown) {
        process.exitCode = 1;
        console.error(`  ✖ Lỗi, nhóm ${plan.code} giữ nguyên: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        await session.endSession();
      }
    }
  } finally {
    await conn.close();
  }
}

async function deletePlan(
  db: Db,
  session: ClientSession,
  plan: Plan,
  deps: {
    assignmentModel: mongoose.Model<SkuBinAssignment>;
    movementModel: mongoose.Model<InventoryMovement>;
    lots: StockLotLedger;
  },
): Promise<void> {
  const { group, orders, web, lines, code } = plan;
  const byGroup = { order_group_id: group._id };
  // 1) nhả giữ chỗ OptiPack
  const active = (await db.collection('stock_reservations').find({ ...byGroup, status: 'active' }, { session }).toArray()) as Doc[];
  for (const r of active) {
    const qty = Number(r.quantity_reserved ?? 0);
    await db.collection('stock_reservations').updateOne({ _id: r._id, status: 'active' }, { $set: { status: 'released', quantity_reserved: 0 } }, { session });
    if (qty > 0) await db.collection<{ _id: string }>('stock_reservation_totals').updateOne({ _id: totalIdOf(String(r.stock_key), r.warehouse_id) }, { $inc: { reserved: -qty } }, { session });
  }
  // 2) hàng đã lấy → Khu lưu trữ, giữ lô gốc
  for (const line of lines) {
    const doc = await deps.assignmentModel.findOneAndUpdate(line.filter, { $inc: { quantity_on_hand: line.qty } }, { returnDocument: 'after', session });
    if (!doc) throw new Error(`Không còn dòng Khu lưu trữ cho ${line.sku} — huỷ nhóm này.`);
    const before = doc.quantity_on_hand - line.qty;
    const deposited = await deps.lots.deposit(doc, line.lots, before, session);
    const known = deposited.reduce((s, l) => s + l.quantity, 0);
    const rest = line.qty > known ? await deps.lots.restore(doc, line.qty - known, [], before + known, session) : [];
    await deps.movementModel.create(
      [{
        warehouse_id: doc.warehouse_id,
        assignment_id: doc._id,
        bin_location_id: doc.bin_location_id,
        platform: doc.platform,
        shop_id: doc.shop_id,
        seller_sku: doc.seller_sku,
        master_sku: doc.master_sku ?? null,
        lot_allocations: [...deposited, ...rest],
        type: 'pick_cancel',
        delta: line.qty,
        quantity_before: before,
        quantity_after: doc.quantity_on_hand,
        reason_code: null,
        note: `Xoá đơn của nhóm ${code} — trả hàng đã lấy về Khu lưu trữ`,
        ref_type: 'order_group',
        ref_id: group._id.toString(),
        actor_id: 'script:delete-orders-return-to-storage',
        created_at: new Date(),
      }],
      { session },
    );
    console.log(`    Khu lưu trữ ${line.sku}: ${String(before)} → ${String(doc.quantity_on_hand)}`);
  }
  // 3) nhả giữ tồn website
  for (const [store, list] of web) {
    for (const so of list) {
      const flipped = await db.collection(storeCollectionName(store, 'storefront_orders')).updateOne(
        { _id: so._id, stock_state: { $in: ['reserved', null] } },
        { $set: { stock_state: 'released' } },
        { session },
      );
      if (flipped.modifiedCount !== 1) continue;
      const items = await db.collection(storeCollectionName(store, 'storefront_order_items')).find({ order_id: so._id }, { session }).toArray();
      for (const item of items) {
        const units = Math.max(0, Number(item.quantity ?? 0) - Number(item.short_quantity ?? 0));
        if (units === 0) continue;
        await db.collection(storeCollectionName(store, 'storefront_inventory_stocks')).updateOne(
          { variant_id: item.variant_id },
          [{ $set: { reserved_quantity: { $max: [0, { $subtract: ['$reserved_quantity', units] }] }, updated_at: new Date() } }],
          { session },
        );
      }
    }
  }
  // 4) + 5) xoá
  const orderIds = orders.map((o) => o._id);
  const related = [group._id, ...orderIds];
  const steps: [string, Record<string, unknown>][] = [
    ['packing_plans', byGroup],
    ['packaging_recommendations', byGroup],
    ['pick_events', byGroup],
    ['stock_reservations', byGroup],
    ['marketplace_status_outbox', byGroup],
    ['activity_logs', byGroup],
    // related_entity_id có nơi lưu chuỗi, có nơi lưu ObjectId → xoá cả hai dạng.
    ['notifications', { related_entity_id: { $in: [...related, ...related.map(String)] } }],
    ['orders', { _id: { $in: orderIds } }],
    ['order_groups', { _id: group._id }],
  ];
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

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
