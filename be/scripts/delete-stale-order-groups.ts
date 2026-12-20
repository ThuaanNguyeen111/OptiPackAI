import mongoose, { Types } from 'mongoose';
import { MarketplaceSkuMappingSchema } from '../src/modules/master-skus/schemas/marketplace-sku-mapping.schema';
import { resolveMasterSkus, stockFilterFor } from '../src/modules/master-skus/stock-key.util';
import type { MarketplacePlatform } from '../src/modules/marketplace-integration/enums/platform.enum';
import { InventoryMovementSchema } from '../src/modules/warehouse/schemas/inventory-movement.schema';
import { SkuBinAssignmentSchema } from '../src/modules/warehouse/schemas/sku-bin-assignment.schema';
import { StockLotSchema } from '../src/modules/warehouse/schemas/stock-lot.schema';
import { netLotsInHand, StockLotLedger } from '../src/modules/warehouse/stock-lot.ledger';
import { storeCollectionName } from '../src/modules/storefront/store-collections';

/**
 * ===================================================================
 * XOÁ NHÓM ĐƠN CŨ CHƯA ĐÓNG GÓI, theo MÃ NHÓM (19/12/2026, mở rộng 20/12/2026)
 * ===================================================================
 * Dùng cho nhóm cũ kẹt ở "Cần lấy" / "Đang lấy hàng" / "Thiếu hàng".
 *
 *   cd be
 *   npx ts-node -r dotenv/config scripts/delete-stale-order-groups.ts --group=NG-261025-2419C3BA04 --group=NG-261009-8EDEBC0EA2
 *   ... thêm --return-picked   nếu nhóm đã quét món (trả hàng đã lấy về đúng ô, đúng lô)
 *   ... thêm --apply           để ghi thật
 *
 * Không có --apply = CHẠY THỬ: chỉ in ra và đếm, không ghi gì.
 *
 * Tất cả trong 1 transaction — lỗi giữa chừng thì không đổi gì.
 *   1. Nhả giữ chỗ còn lại (như StockReservationService.releaseOne).
 *   2. (--return-picked) Hàng đã quét chưa trả: cộng lại đúng ô + đúng lô, ghi sổ kho `pick_cancel`
 *      (như OrderGroupPickingService.restockPickRound, khi kho từ chối lượt lấy).
 *   3. Xoá: pick_events, stock_reservations, packaging_recommendations, marketplace_status_outbox,
 *      activity_logs, notifications (gắn nhóm hoặc đơn), orders, order_groups.
 *
 * DỪNG, KHÔNG XOÁ GÌ khi bất kỳ nhóm nào:
 *   - không ở awaiting_packaging / picking / partial_needs_review / picked / canceled;
 *   - có kế hoạch đóng gói, vận đơn hoặc phiếu trả hàng;
 *   - đã quét món mà không có --return-picked;
 *   - (--return-picked) có lượt quét không biết kho, hoặc ô/dòng tồn đã bị xoá — phải đối soát tay.
 *
 * KHÔNG ĐỤNG: sổ kho cũ (chỉ thêm dòng mới), đơn trên website (storefront_orders), đơn trên sàn.
 * Nhóm khác đang thiếu cùng mã sẽ được hệ thống tính lại ở lượt dò thiếu hàng kế tiếp (≤ 5 phút).
 * ===================================================================
 */
const OPEN_STATUSES = ['awaiting_packaging', 'picking', 'partial_needs_review', 'picked', 'canceled'];

interface Args {
  codes: string[];
  apply: boolean;
  returnPicked: boolean;
}

function argsOf(): Args {
  const codes: string[] = [];
  let apply = false;
  let returnPicked = false;
  for (const arg of process.argv.slice(2)) {
    if (arg === '--apply') apply = true;
    else if (arg === '--return-picked') returnPicked = true;
    else if (arg.startsWith('--group=')) codes.push(arg.slice('--group='.length).trim().toUpperCase());
    else throw new Error(`Cờ không biết: ${arg}. Dùng --group=<mã nhóm> (nhiều lần), --return-picked, --apply.`);
  }
  if (codes.length === 0 || codes.some((c) => !/^NG-\d{6}-[0-9A-F]{10}$/.test(c))) {
    throw new Error('Cần ít nhất một --group=NG-yymmdd-XXXXXXXXXX (đúng định dạng mã nhóm).');
  }
  return { codes: [...new Set(codes)], apply, returnPicked };
}

/** Giống `reservationTotalId` trong be/src/modules/order-groups/reservation-key.util.ts. */
function totalIdOf(stockKey: string, warehouseId: Types.ObjectId | null | undefined): string {
  return warehouseId ? `${warehouseId.toString()}|${stockKey}` : stockKey;
}

interface PickEventRow {
  _id: Types.ObjectId;
  order_group_id: Types.ObjectId;
  seller_sku: string;
  scanned_quantity: number;
  warehouse_id?: Types.ObjectId | null;
  bin_location_id?: Types.ObjectId | null;
  lot_allocations?: { lot_id: Types.ObjectId; lot_code: string; received_at: Date; quantity: number }[] | null;
}

interface ReturnLine {
  groupId: Types.ObjectId;
  groupCode: string;
  platform: MarketplacePlatform;
  shopId: string;
  warehouse: Types.ObjectId;
  bin: Types.ObjectId | null;
  sku: string;
  qty: number;
  events: PickEventRow[];
}

async function main(): Promise<void> {
  const { codes, apply, returnPicked } = argsOf();
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI (chạy trong thư mục be/ để đọc be/.env).');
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
    const groups = await db.collection('order_groups').find({ group_code: { $in: codes } }).toArray();
    const found = new Set(groups.map((g) => String(g.group_code)));
    for (const code of codes) if (!found.has(code)) console.log(`• ${code}: không tìm thấy (đã xoá hoặc sai mã).`);
    if (groups.length === 0) {
      console.log('Không còn nhóm nào — không có gì để xoá.');
      return;
    }
    const groupIds = groups.map((g) => g._id);
    const byGroup = { order_group_id: { $in: groupIds } };
    const orders = await db.collection('orders').find({ consolidated_group_id: { $in: groupIds } }).toArray();
    const orderIds = orders.map((o) => o._id);
    const reservations = await db.collection('stock_reservations').find(byGroup).toArray();
    const events = (await db.collection('pick_events').find(byGroup).toArray()) as unknown as (PickEventRow & {
      restocked_at?: Date | null;
    })[];

    const problems: string[] = [];
    const returnLines: ReturnLine[] = [];
    for (const g of groups) {
      const code = String(g.group_code);
      const mine = orders.filter((o) => String(o.consolidated_group_id) === String(g._id));
      console.log(`\n• ${code} [${String(g.platform)} / shop ${String(g.shop_id)}] trạng thái ${String(g.fulfillment_status)}, tạo ${new Date(g.created_at as Date).toISOString().slice(0, 10)}`);
      for (const o of mine) {
        let web = '';
        if (o.platform === 'aurelle' || o.platform === 'chophien') {
          const so = await db
            .collection(storeCollectionName(String(o.platform), 'storefront_orders'))
            .findOne({ public_order_id: Number(o.platform_order_id) }, { projection: { status: 1, fulfillment_status: 1 } });
          web = so ? ` — trên website: ${String(so.status)} / ${String(so.fulfillment_status)}` : ' — không thấy trên website';
        }
        console.log(`    đơn ${String(o.platform)}:${String(o.platform_order_id)} (${String(o.status)})${web}`);
      }
      for (const r of reservations.filter((x) => String(x.order_group_id) === String(g._id))) {
        console.log(`    giữ chỗ ${String(r.seller_sku)}: đang giữ ${String(r.quantity_reserved)}, đã lấy ${String(r.quantity_picked)} (${String(r.status)})`);
      }
      if (!OPEN_STATUSES.includes(String(g.fulfillment_status))) {
        problems.push(`${code}: trạng thái ${String(g.fulfillment_status)} — chỉ xoá nhóm chưa đóng gói`);
      }

      // Hàng đã quét mà chưa trả kệ, gom theo kho + ô + SKU.
      const open = events.filter((e) => String(e.order_group_id) === String(g._id) && !e.restocked_at);
      const perLine = new Map<string, ReturnLine>();
      for (const e of open) {
        if (!e.warehouse_id) {
          problems.push(`${code}: lượt quét ${e.seller_sku} ×${String(e.scanned_quantity)} không ghi kho — đối soát tay`);
          continue;
        }
        const key = `${e.warehouse_id.toString()}|${e.bin_location_id?.toString() ?? '-'}|${e.seller_sku}`;
        const line = perLine.get(key) ?? {
          groupId: g._id,
          groupCode: code,
          platform: g.platform as MarketplacePlatform,
          shopId: String(g.shop_id),
          warehouse: e.warehouse_id,
          bin: e.bin_location_id ?? null,
          sku: e.seller_sku,
          qty: 0,
          events: [],
        };
        line.qty += e.scanned_quantity;
        line.events.push(e);
        perLine.set(key, line);
      }
      for (const line of perLine.values()) {
        if (line.qty <= 0) continue;
        returnLines.push(line);
        console.log(`    đã quét chưa trả kệ: ${line.sku} ×${String(line.qty)}`);
      }
      const shop = await db.collection('marketplace_shops').findOne({ platform: g.platform, shop_id: g.shop_id }, { projection: { is_active: 1 } });
      if (shop?.is_active === true) console.log('    ⚠ Shop vẫn kết nối — nếu đơn trên sàn/website còn đổi trạng thái, lần đồng bộ sau có thể kéo đơn về lại.');
    }

    for (const [name, label] of [
      ['packing_plans', 'kế hoạch đóng gói'],
      ['shipments', 'vận đơn'],
      ['return_requests', 'phiếu trả hàng'],
    ] as const) {
      const n = await db.collection(name).countDocuments(byGroup);
      if (n > 0) problems.push(`có ${String(n)} ${label}`);
    }
    if (returnLines.length > 0 && !returnPicked) {
      problems.push('có hàng đã quét chưa trả kệ — chạy lại với --return-picked để trả về đúng ô');
    }

    // Kiểm trước dòng tồn sẽ nhận lại hàng (không ghi gì).
    const masterCache = new Map<string, Map<string, string>>();
    const masterOf = async (line: ReturnLine): Promise<string | undefined> => {
      const k = `${line.platform}|${line.shopId}`;
      if (!masterCache.has(k)) {
        const skus = returnLines.filter((l) => `${l.platform}|${l.shopId}` === k).map((l) => l.sku);
        masterCache.set(k, await resolveMasterSkus(mappingModel as never, line.platform, line.shopId, skus));
      }
      return masterCache.get(k)?.get(line.sku);
    };
    const lineFilter = async (line: ReturnLine): Promise<Record<string, unknown>> => ({
      warehouse_id: line.warehouse,
      ...stockFilterFor(await masterOf(line), line.platform, line.shopId, line.sku),
      ...(line.bin ? { bin_location_id: line.bin } : {}),
    });
    if (returnPicked) {
      for (const line of returnLines) {
        const doc = await assignmentModel.findOne(await lineFilter(line)).select('_id').lean();
        if (!doc) problems.push(`${line.groupCode}: không còn dòng tồn để trả ${line.sku} ×${String(line.qty)} (ô đã xoá/bỏ gán) — đối soát tay`);
      }
    }

    if (problems.length > 0) {
      console.log('\n✖ DỪNG, không xoá gì:');
      for (const p of [...new Set(problems)]) console.log(`  - ${p}`);
      process.exitCode = 1;
      return;
    }

    const active = reservations.filter((r) => r.status === 'active');
    const steps: { name: string; filter: Record<string, unknown> }[] = [
      { name: 'pick_events', filter: byGroup },
      { name: 'stock_reservations', filter: byGroup },
      { name: 'packaging_recommendations', filter: byGroup },
      { name: 'marketplace_status_outbox', filter: byGroup },
      { name: 'activity_logs', filter: byGroup },
      { name: 'notifications', filter: { related_entity_id: { $in: [...groupIds, ...orderIds] } } },
      { name: 'orders', filter: { _id: { $in: orderIds } } },
      { name: 'order_groups', filter: { _id: { $in: groupIds } } },
    ];
    console.log(`\nSẽ nhả ${String(active.length)} giữ chỗ (tổng ${String(active.reduce((s, r) => s + Number(r.quantity_reserved ?? 0), 0))} cái).`);
    if (returnLines.length > 0) {
      console.log(`Sẽ trả về kệ ${String(returnLines.reduce((s, l) => s + l.qty, 0))} cái (${String(returnLines.length)} dòng), ghi sổ kho pick_cancel.`);
    }
    console.log('Rồi xoá:');
    for (const step of steps) console.log(`  ${step.name.padEnd(28)} ${String(await db.collection(step.name).countDocuments(step.filter))}`);

    if (!apply) {
      console.log('\nChưa ghi gì. Kiểm lại danh sách trên rồi thêm --apply để xoá thật.');
      return;
    }
    const session = await conn.startSession();
    try {
      await session.withTransaction(async () => {
        for (const r of active) {
          const qty = Number(r.quantity_reserved ?? 0);
          await db.collection('stock_reservations').updateOne({ _id: r._id, status: 'active' }, { $set: { status: 'released', quantity_reserved: 0 } }, { session });
          if (qty > 0) {
            const totalId = totalIdOf(String(r.stock_key), (r.warehouse_id as Types.ObjectId | null) ?? null);
            await db.collection<{ _id: string }>('stock_reservation_totals').updateOne({ _id: totalId }, { $inc: { reserved: -qty } }, { session });
            console.log(`  nhả ${String(qty).padStart(3)} ${String(r.seller_sku)} (${totalId})`);
          }
        }
        for (const line of returnLines) {
          const doc = await assignmentModel.findOneAndUpdate(await lineFilter(line), { $inc: { quantity_on_hand: line.qty } }, { returnDocument: 'after', session });
          if (!doc) throw new Error(`Không còn dòng tồn để trả ${line.sku} (${line.groupCode}) — huỷ toàn bộ.`);
          const before = doc.quantity_on_hand - line.qty;
          const restored = await lots.restore(doc, line.qty, netLotsInHand(line.events), before, session);
          await movementModel.create(
            [
              {
                warehouse_id: doc.warehouse_id,
                assignment_id: doc._id,
                bin_location_id: doc.bin_location_id,
                platform: doc.platform,
                shop_id: doc.shop_id,
                seller_sku: doc.seller_sku,
                master_sku: doc.master_sku ?? null,
                lot_allocations: restored,
                type: 'pick_cancel',
                delta: line.qty,
                quantity_before: before,
                quantity_after: doc.quantity_on_hand,
                reason_code: null,
                note: `Xoá nhóm cũ ${line.groupCode} — trả hàng đã lấy về kệ`,
                ref_type: 'order_group',
                ref_id: line.groupId.toString(),
                actor_id: 'script:delete-stale-order-groups',
                created_at: new Date(),
              },
            ],
            { session },
          );
          console.log(`  trả kệ ${String(line.qty).padStart(3)} ${line.sku} (${String(before)} → ${String(doc.quantity_on_hand)})`);
        }
        for (const step of steps) {
          const res = await db.collection(step.name).deleteMany(step.filter, { session });
          console.log(`  đã xoá ${String(res.deletedCount).padStart(3)} ${step.name}`);
        }
      });
    } finally {
      await session.endSession();
    }
    console.log('\nXong. Giữ chỗ đã nhả, hàng đã lấy (nếu có) đã về kệ; sổ kho cũ giữ nguyên.');
  } finally {
    await conn.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
