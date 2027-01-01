import { mkdirSync, writeFileSync } from 'node:fs';
import { type ClientSession, type Connection, mongo, type Types } from 'mongoose';
import { CategoriesService } from '../src/modules/categories/categories.service';
import { Category, CategorySchema } from '../src/modules/categories/schemas/category.schema';
import { MarketplaceSkuMapping, MarketplaceSkuMappingSchema } from '../src/modules/master-skus/schemas/marketplace-sku-mapping.schema';
import { MasterSku, MasterSkuSchema } from '../src/modules/master-skus/schemas/master-sku.schema';
import { moveReservations } from '../src/modules/order-groups/reservation-key.util';
import {
  StockReservation, StockReservationSchema, StockReservationTotal, StockReservationTotalSchema,
} from '../src/modules/order-groups/schemas/stock-reservation.schema';
import { BinLocation, BinLocationSchema } from '../src/modules/warehouse/schemas/bin-location.schema';
import { InventoryMovement, InventoryMovementSchema } from '../src/modules/warehouse/schemas/inventory-movement.schema';
import { SkuBinAssignment, SkuBinAssignmentSchema } from '../src/modules/warehouse/schemas/sku-bin-assignment.schema';
import { StockLot, StockLotSchema } from '../src/modules/warehouse/schemas/stock-lot.schema';
import { WarehouseZone, WarehouseZoneSchema } from '../src/modules/warehouse/schemas/warehouse-zone.schema';
import { Warehouse, WarehouseSchema } from '../src/modules/warehouse/schemas/warehouse.schema';
import { WarehouseService } from '../src/modules/warehouse/warehouse.service';
import { dealPrice, type Doc, fail, inTransaction, profileOf, runScript, shopIdOf, start, storeTable, WAREHOUSE_ID } from './shelf-seed/common';

/**
 * ===================================================================
 * 02/01/2027 — sửa dữ liệu kệ và 2 web đang lệch (Thuận duyệt từng mục).
 * ===================================================================
 *  1. Túi TUIXACH-009 nằm trong 2 ô Áo → đưa về khu Túi xách, phần dư vào Khu lưu trữ (qua Chuyển ô, giữ lô + sổ kho).
 *  2. Quần thun 014, 015: web bán màu Vàng, kho ghi Xanh dương → đổi nhãn kho sang Vàng.
 *  3. Quần đi biển SHORT-017-XANHDUONG-L: giá bán 30.000 → 80.000, giá nhập 15.000 → 40.000.
 *     Ô KB-D2-P02-T02-2 chứa mã này nhưng ghi màu Xanh lá → ghi lại Xanh dương.
 *  4. Chợ Phiên thiếu sản phẩm / biến thể AURELLE đang bán → bổ sung, giá 85%, chung ảnh.
 * Trước khi ghi, bản gốc của mọi dòng sẽ sửa được lưu vào be/backups (không lên git).
 * Chạy lại an toàn: phần đã đúng thì bỏ qua.
 *   npx ts-node --transpile-only -r tsconfig-paths/register -r dotenv/config scripts/fix-shelf-data.ts [--apply]
 * ===================================================================
 */
const ACTOR = 'system:sua-du-lieu-ke';
const BAG = 'TUIXACH-009-XANHDUONG-18';
const WRONG_BAG_BINS = ['KA-D1-P05-T01-1', 'KA-D1-T04-T01-4'];
const RECOLOR = [
  { from: 'QUANTHUN-014-XANHDUONG-M', to: 'QUANTHUN-014-VANG-M' },
  { from: 'QUANTHUN-015-XANHDUONG-L', to: 'QUANTHUN-015-VANG-L' },
];
const PRICE = { sku: 'SHORT-017-XANHDUONG-L', wrongSale: 30000, sale: 80000, wrongCost: 15000, cost: 40000 };
const BIN_COLOR = { code: 'KB-D2-P02-T02-2', wrong: 'XANHLA', right: 'XANHDUONG' };

function warehouseService(c: Connection): WarehouseService {
  const bins = c.model(BinLocation.name, BinLocationSchema);
  return new WarehouseService(
    c.model(Warehouse.name, WarehouseSchema) as never,
    c.model(WarehouseZone.name, WarehouseZoneSchema) as never,
    bins as never,
    c.model(SkuBinAssignment.name, SkuBinAssignmentSchema) as never,
    undefined as never,
    undefined as never,
    c,
    new CategoriesService(c.model(Category.name, CategorySchema) as never, bins as never),
    c.model(InventoryMovement.name, InventoryMovementSchema) as never,
    c.model(MarketplaceSkuMapping.name, MarketplaceSkuMappingSchema) as never,
    c.model(StockLot.name, StockLotSchema) as never,
    undefined,
    c.model(MasterSku.name, MasterSkuSchema) as never,
  );
}

async function moveBags(c: Connection, apply: boolean): Promise<void> {
  console.log('\n1. Túi xách nằm nhầm khu Áo');
  const table = storeTable(c, 'aurelle');
  const bins = await table('bin_locations').find({ warehouse_id: WAREHOUSE_ID, is_active: { $ne: false } }).toArray();
  const rows = await table('sku_bin_assignments').find({ warehouse_id: WAREHOUSE_ID, master_sku: BAG }).toArray();
  const heldIn = (bin: Doc): number => rows.filter((r) => r.bin_location_id?.toString() === bin._id.toString()).reduce((n, r) => n + Number(r.quantity_on_hand), 0);
  const own = bins.filter((b) => (b.designated as { category_code?: string } | undefined)?.category_code === 'TUIXACH');
  const room = new Map(own.map((b) => [b._id.toString(), Math.max(0, Number(b.capacity) - heldIn(b))]));
  const storage = bins.find((b) => b.is_system === true) ?? fail('Không thấy Khu lưu trữ.');
  const service = warehouseService(c);
  let found = false;
  for (const code of WRONG_BAG_BINS) {
    const bin = bins.find((b) => b.bin_code === code);
    const row = bin && rows.find((r) => r.bin_location_id?.toString() === bin._id.toString());
    if (!row) continue;
    found = true;
    let left = Number(row.quantity_on_hand);
    const moves: { to: Doc; quantity: number }[] = [];
    for (const target of own) {
      const take = Math.min(left, room.get(target._id.toString()) ?? 0);
      if (take <= 0) continue;
      moves.push({ to: target, quantity: take });
      room.set(target._id.toString(), (room.get(target._id.toString()) ?? 0) - take);
      left -= take;
    }
    if (left > 0) moves.push({ to: storage, quantity: left });
    for (const m of moves) {
      console.log(`   ${code} → ${String(m.to.bin_code)}: ${String(m.quantity)} cái`);
      if (apply) {
        await service.transferStock(WAREHOUSE_ID.toString(), row._id.toString(), { to_bin_location_id: m.to._id.toString(), quantity: m.quantity, note: 'Chuyển về đúng khu' }, ACTOR);
      }
    }
    if (apply) await service.unassign(WAREHOUSE_ID.toString(), row._id.toString());
  }
  if (!found) console.log('   Đã đúng.');
}

async function recolor(c: Connection, apply: boolean): Promise<void> {
  console.log('\n2. Quần thun: nhãn kho theo đúng màu Vàng trên web');
  const table = storeTable(c, 'aurelle');
  const reservationModel = c.model(StockReservation.name, StockReservationSchema);
  const totalModel = c.model(StockReservationTotal.name, StockReservationTotalSchema);
  for (const { from, to } of RECOLOR) {
    const target = (await table('master_skus').findOne({ master_sku: to })) ?? fail(`Không có SKU nội bộ ${to}.`);
    const clash = await table('sku_bin_assignments').countDocuments({ master_sku: to });
    const rows = await table('sku_bin_assignments').find({ master_sku: from }).toArray();
    const links = await table('marketplace_sku_mappings').countDocuments({ master_sku: from });
    const source = await table('master_skus').findOne({ master_sku: from });
    if (rows.length === 0 && links === 0 && source?.is_active !== true) { console.log(`   ${to}: đã đúng.`); continue; }
    if (clash > 0) fail(`${to} đã có dòng tồn riêng, không gộp tự động.`);
    console.log(`   ${from} → ${to}: ${String(rows.reduce((n, r) => n + Number(r.quantity_on_hand), 0))} cái, ${String(links)} liên kết sàn`);
    if (!apply) continue;
    await inTransaction(c, async (session) => {
      const s = { session };
      const now = new Date();
      await table('master_skus').updateOne({ _id: target._id }, { $set: { is_active: true, replaced_by: null, updated_at: now } }, s);
      await table('master_skus').updateOne({ master_sku: from }, { $set: { is_active: false, replaced_by: to, updated_at: now } }, s);
      await table('marketplace_sku_mappings').updateMany({ master_sku: from }, { $set: { master_sku: to } }, s);
      await table('sku_bin_assignments').updateMany({ master_sku: from }, { $set: { master_sku: to, updated_at: now } }, s);
      await table('stock_lots').updateMany({ master_sku: from }, { $set: { master_sku: to, updated_at: now } }, s);
      await moveReservations({ reservationModel, totalModel } as unknown as Parameters<typeof moveReservations>[0], (await reservationModel.find({ stock_key: `M:${from}` }).session(session)), `M:${to}`, to, session);
    });
  }
  // 015 đang bị đánh dấu "ngừng dùng" + chưa đo nên web không nhận được tồn.
  const pm = table('product_master');
  const stale = await pm.find({ platform: 'aurelle', seller_sku: { $in: RECOLOR.map((r) => r.to) }, retired: true }).toArray();
  for (const row of stale) {
    const template = (await pm.findOne({ platform: 'aurelle', seller_sku: /^QUANTHUN-/, packaging_profile_status: 'ready' })) ?? fail('Không có quần thun nào đã đo để chép số đo.');
    console.log(`   ${String(row.seller_sku)}: bỏ "ngừng dùng", chép số đo từ ${String(template.seller_sku)}`);
    const { marketplace_dimension: _keep, ...profile } = profileOf(template);
    void _keep;
    if (apply) await pm.updateOne({ _id: row._id }, { $set: { ...(row.packaging_profile_status === 'ready' ? {} : profile), retired: false, retired_at: null } });
  }
}

async function fixPrice(c: Connection, apply: boolean): Promise<void> {
  console.log(`\n3. Giá ${PRICE.sku}`);
  const table = storeTable(c, 'aurelle');
  const variant = await table('storefront_product_variants').findOne({ sku: PRICE.sku, price: PRICE.wrongSale });
  const lots = await table('stock_lots').find({ master_sku: PRICE.sku, unit_cost_vnd: PRICE.wrongCost }).toArray();
  if (!variant && lots.length === 0) { console.log('   Đã đúng.'); return; }
  if (variant) console.log('   Giá bán 30.000 → 80.000');
  if (lots.length > 0) console.log(`   Giá nhập 15.000 → 40.000 (${String(lots.length)} lô)`);
  if (!apply) return;
  await inTransaction(c, async (session) => {
    const at = new Date();
    if (variant) await table('storefront_product_variants').updateOne({ _id: variant._id }, { $set: { price: PRICE.sale, updated_at: at } }, { session });
    const ids = lots.map((l) => l._id);
    for (const lot of lots) {
      await table('stock_lots').updateOne(
        { _id: lot._id },
        {
          $set: { unit_cost_vnd: PRICE.cost, unit_cost_source: 'entered', updated_at: at },
          $push: { cost_history: { from_vnd: PRICE.wrongCost, to_vnd: PRICE.cost, from_source: lot.unit_cost_source ?? null, reason: 'Nhập nhầm giá', auto: false, by: ACTOR, at } },
        } as never,
        { session },
      );
    }
    await table('stock_receipts').updateMany(
      { 'lines.lot_id': { $in: ids } },
      { $set: { 'lines.$[line].unit_cost_vnd': PRICE.cost } },
      { arrayFilters: [{ 'line.lot_id': { $in: ids } }], session },
    );
  });
}

async function fixBinColor(c: Connection, apply: boolean): Promise<void> {
  const bins = storeTable(c, 'aurelle')('bin_locations');
  const filter = { warehouse_id: WAREHOUSE_ID, bin_code: BIN_COLOR.code, 'designated.color_code': BIN_COLOR.wrong };
  if (!(await bins.findOne(filter))) return;
  console.log(`   Ô ${BIN_COLOR.code}: màu ghi trên ô Xanh lá → Xanh dương`);
  if (apply) await bins.updateOne(filter, { $set: { 'designated.color_code': BIN_COLOR.right, updated_at: new Date() } });
}

/** Lưu bản gốc các dòng sắp bị sửa; không lưu được thì dừng, chưa ghi gì. */
async function backup(c: Connection): Promise<void> {
  const table = storeTable(c, 'aurelle');
  const skus = [BAG, PRICE.sku, ...RECOLOR.flatMap((r) => [r.from, r.to])];
  const bySku = { $or: [{ master_sku: { $in: skus } }, { seller_sku: { $in: skus } }] };
  const filters: Record<string, Record<string, unknown>> = {
    master_skus: bySku, marketplace_sku_mappings: bySku, product_master: bySku, sku_bin_assignments: bySku, stock_lots: bySku, stock_reservations: bySku,
    stock_reservation_totals: { stock_key: { $in: skus.map((x) => `M:${x}`) } },
    stock_receipts: { $or: [{ 'lines.master_sku': { $in: skus } }, { 'lines.seller_sku': { $in: skus } }] },
    bin_locations: { warehouse_id: WAREHOUSE_ID },
    storefront_product_variants: { sku: { $in: skus } },
  };
  const saved: Record<string, Doc[]> = {};
  for (const [name, filter] of Object.entries(filters)) saved[name] = await table(name).find(filter).toArray();
  mkdirSync('backups', { recursive: true });
  const file = `backups/truoc-khi-sua-ke-${String(Date.now())}.json`;
  writeFileSync(file, mongo.BSON.EJSON.stringify(saved, { relaxed: false }));
  console.log(`Đã lưu bản gốc: be/${file}`);
}

const bare = ({ _id, created_at, updated_at, __v, ...rest }: Doc): Record<string, unknown> => {
  void _id; void created_at; void updated_at; void __v;
  return rest;
};

async function syncChoPhien(c: Connection, apply: boolean): Promise<void> {
  console.log('\n4. Chợ Phiên bổ sung cho bằng AURELLE');
  const from = storeTable(c, 'aurelle');
  const to = storeTable(c, 'chophien');
  const shopId = await shopIdOf(from, 'chophien');
  const products = await from('storefront_products').find({ status: 'active', deleted_at: null }).toArray();
  const variants = await from('storefront_product_variants').find({ product_id: { $in: products.map((p) => p._id) }, is_active: true }).toArray();
  for (const v of variants) if (v.sku === PRICE.sku && v.price === PRICE.wrongSale) v.price = PRICE.sale; // chạy thử: mục 3 chưa ghi
  const have = new Set((await to('storefront_product_variants').find({ is_active: true }).toArray()).map((v) => String(v.sku)));
  const missing = variants.filter((v) => !have.has(String(v.sku)));
  if (missing.length === 0) { console.log('   Đã đủ.'); return; }
  const fromCategories = await from('storefront_categories').find().toArray();
  const toCategories = await to('storefront_categories').find({ is_active: true }).toArray();

  const write = async (session?: ClientSession): Promise<void> => {
    const s = session ? { session } : {};
    for (const product of products) {
      const own = missing.filter((v) => v.product_id?.toString() === product._id.toString());
      if (own.length === 0) continue;
      const existing = await to('storefront_products').findOne({ slug: product.slug }, s);
      const categoryName = fromCategories.find((x) => x._id.toString() === product.category_id?.toString())?.name;
      const category = toCategories.find((x) => x.name === categoryName) ?? fail(`Chợ Phiên chưa có danh mục "${String(categoryName)}".`);
      if (!session) console.log(`   ${existing ? 'Thêm mã vào' : 'Sản phẩm mới'} "${String(product.name)}": ${own.map((v) => `${String(v.sku)} ${String(dealPrice(Number(v.price)))}đ`).join(', ')}`);
      if (!session) continue;
      const now = new Date();
      const stamps = { created_at: now, updated_at: now };
      let productId: Types.ObjectId;
      if (existing) productId = existing._id;
      else {
        const saved = await to('storefront_products').insertOne({ ...bare(product), category_id: category._id, view_count: 0, sold_count: 0, ...stamps } as never, s);
        productId = saved.insertedId;
      }
      for (const v of own) {
        const price = Number(v.price);
        const saved = await to('storefront_product_variants').insertOne({ ...bare(v), product_id: productId, price: dealPrice(price), compare_at_price: price, is_default: existing ? false : v.is_default, ...stamps } as never, s);
        const stock = await from('storefront_inventory_stocks').findOne({ variant_id: v._id }, s);
        await to('storefront_inventory_stocks').insertOne({
          variant_id: saved.insertedId, warehouse_id: null, quantity_on_hand: Math.max(0, Number(stock?.quantity_on_hand ?? 0) - Number(stock?.reserved_quantity ?? 0)), reserved_quantity: 0, reorder_level: 0, ...stamps,
        } as never, s);
        const pm = await from('product_master').findOne({ platform: 'aurelle', seller_sku: v.sku }, s);
        if (pm) {
          await from('product_master').updateOne({ platform: 'chophien', shop_id: shopId, seller_sku: v.sku }, { $setOnInsert: { ...bare(pm), platform: 'chophien', shop_id: shopId, last_synced_at: now, ...stamps } }, { upsert: true, ...s });
        }
        const link = await from('marketplace_sku_mappings').findOne({ platform: 'aurelle', seller_sku_normalized: String(v.sku) }, s);
        if (link) {
          await from('marketplace_sku_mappings').updateOne(
            { platform: 'chophien', shop_id: shopId, seller_sku_normalized: String(v.sku) },
            { $setOnInsert: { ...bare(link), platform: 'chophien', shop_id: shopId, created_by: ACTOR, created_at: now } },
            { upsert: true, ...s },
          );
        }
      }
    }
  };
  await write();
  if (apply) await inTransaction(c, write);
}

start(runScript(async (c, apply) => {
  if (apply) await backup(c);
  await moveBags(c, apply);
  await recolor(c, apply);
  await fixPrice(c, apply);
  await fixBinColor(c, apply);
  await syncChoPhien(c, apply);
  console.log(apply ? '\nXong.' : '\nChạy thử xong, chưa ghi gì.');
}));
