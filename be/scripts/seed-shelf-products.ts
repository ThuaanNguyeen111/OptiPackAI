import { mkdirSync, writeFileSync } from 'node:fs';
import { type ClientSession, type Connection, Types } from 'mongoose';
import { buildMasterSkuCode } from '../src/modules/master-skus/master-skus.service';
import { supplierDocumentKey } from '../src/modules/warehouse/supplier-document.util';
import { buildBinCodeV2, computePickSequence, type SideLabel } from '../src/modules/warehouse/warehouse-layout';
import { dealPrice, type Doc, fail, inTransaction, profileOf, runScript, shopIdOf, start, STORES, type Store, storeTable, WAREHOUSE_ID } from './shelf-seed/common';
import { SHELF_PRODUCTS, type ShelfProduct } from './shelf-seed/products';

/**
 * ===================================================================
 * 02/01/2027 — tạo 34 sản phẩm mẫu, lấp đầy kệ, lên 2 web ở trạng thái Nháp.
 * ===================================================================
 * Mỗi mã: 20 cái trên kệ + 50–150 cái ở Khu lưu trữ, 2 lô (28/11 và 15/12/2026) với giá nhập lệch ≤ 10%.
 * 2 phiếu nhập có nhà cung cấp, số phiếu và ghi chú "Dữ liệu mẫu" (không có ảnh phiếu).
 * Ô cũ và hàng cũ giữ nguyên, ô mới nối tiếp sau ô cũ. Chạy `fix-shelf-data.ts --apply` trước.
 * Ghi trong 1 transaction: lỗi giữa chừng thì không ghi gì. Chạy lần 2 thì dừng, không tạo trùng.
 *   npx ts-node --transpile-only -r tsconfig-paths/register -r dotenv/config scripts/seed-shelf-products.ts [--apply]
 * ===================================================================
 */
const ACTOR = 'system:du-lieu-mau';
const NOTE = 'Dữ liệu mẫu';
const SHELF_QUANTITY = 20;
const MAX_CELL = 8;
const LIST_FILE = 'backups/danh-sach-sku-moi.csv'; // be/backups không lên git
const RECEIPTS = [
  { code: 'PN-261128-MAU1', supplier: 'An Phú Đông', documentNo: 'APD-281126', at: new Date('2026-11-28T09:15:00+07:00') },
  { code: 'PN-261215-MAU2', supplier: 'An Xuân', documentNo: 'AX-151226', at: new Date('2026-12-15T14:30:00+07:00') },
];

interface Sku { code: string; product: ShelfProduct; color: string; size: string; bin: PlannedBin; storage: [number, number]; costs: [number, number] }
interface PlannedBin { id: Types.ObjectId; code: string; isNew: boolean; zoneId: Types.ObjectId; aisle: string; side: SideLabel; bay: number; tier: number; cell: number }

/** Số ngẫu nhiên cố định theo mã → chạy thử và ghi thật ra cùng một kết quả. */
function pick(seed: string, min: number, max: number): number {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return min + ((h ^ (h >>> 13)) >>> 0) % (max - min + 1);
}

/** Giá nhập theo lô: lệch tối đa 10% so với giá gốc, tròn 500 đồng, 2 lô luôn khác giá. */
function lotCosts(product: ShelfProduct): [number, number] {
  const base = product.price * 500;
  const steps = Math.floor((base * 0.1) / 500);
  const first = pick(`${product.name}|1`, -steps, steps);
  let second = pick(`${product.name}|2`, -steps, steps);
  if (second === first) second = first === steps ? first - 1 : first + 1;
  return [base + first * 500, base + second * 500];
}

const slugOf = (name: string): string =>
  name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function plan(c: Connection): Promise<{ skus: Sku[]; names: Map<string, string> }> {
  const table = storeTable(c, 'aurelle');
  const warehouse = (await table('warehouses').findOne({ _id: WAREHOUSE_ID, is_active: { $ne: false } })) ?? fail('Kho demo không tồn tại hoặc đang tắt.');
  console.log(`Kho: ${String(warehouse.warehouse_name)}`);
  const zones = await table('warehouse_zones').find({ warehouse_id: WAREHOUSE_ID, is_active: { $ne: false } }).toArray();
  const allBins = await table('bin_locations').find({ warehouse_id: WAREHOUSE_ID }).toArray();
  const rows = await table('sku_bin_assignments').find({ warehouse_id: WAREHOUSE_ID }).toArray();
  const categories = new Map((await table('categories').find({ level: 2, is_active: true }).toArray()).map((x) => [String(x.code), x]));
  const colors = new Map((await table('colors').find({ is_active: true }).toArray()).map((x) => [String(x.code), String(x.name)]));
  const names = new Map([...colors, ...[...categories].map(([k, v]): [string, string] => [k, String(v.name)])]);
  const occupied = new Set(rows.map((r) => String(r.bin_location_id)));

  const made = await table('master_skus').findOne({ $or: SHELF_PRODUCTS.map((x) => ({ category_code: x.category, model_no: x.model })) });
  if (made) fail(`Đã có mã ${String(made.master_sku)}: lệnh này đã chạy rồi, không tạo thêm.`);

  const skus: Sku[] = [];
  for (const product of SHELF_PRODUCTS) {
    const sizes = ((categories.get(product.category) ?? fail(`Danh mục ${product.category} không có hoặc đang tắt.`)).size_scale as string[]);
    const [zoneCode = '', aisle = '', rack = ''] = product.rack.split('-');
    const side = rack.slice(0, 1) as SideLabel;
    const bay = Number(rack.slice(1));
    const zone = zones.find((z) => z.zone_code === zoneCode) ?? fail(`Không thấy khu ${zoneCode}.`);
    const queue = [...product.colors];
    for (const tier of product.tiers) {
      const here = allBins.filter((b) => b.zone_id?.toString() === zone._id.toString() && b.aisle === aisle && b.side === side && b.rack === bay && b.level === tier);
      const used = here.filter((b) => occupied.has(String(b._id))).map((b) => Number(b.cell));
      let cell = Math.max(0, ...used) + 1;
      const fits = Math.floor((MAX_CELL - cell + 1) / sizes.length);
      for (const color of queue.splice(0, fits)) {
        if (!colors.has(color)) fail(`Màu ${color} không có hoặc đang tắt.`);
        for (const size of sizes) {
          const code = buildBinCodeV2({ zoneCode, aisle, side, bay, tier, cell });
          const existing = here.find((b) => b.cell === cell);
          if (existing?.is_active === false) fail(`Ô ${code} đang tắt.`);
          const sku = buildMasterSkuCode({ category_code: product.category, model_no: product.model, color_code: color, size });
          const reserve = pick(sku, 50, 150);
          const early = Math.round((reserve * pick(`${sku}|lô 1`, 30, 50)) / 100);
          skus.push({
            code: sku, product, color, size, storage: [early, reserve - early], costs: lotCosts(product),
            bin: { id: existing?._id ?? new Types.ObjectId(), code, isNew: !existing, zoneId: zone._id, aisle, side, bay, tier, cell },
          });
          cell += 1;
        }
      }
    }
    if (queue.length > 0) fail(`Kệ ${product.rack} không đủ chỗ cho "${product.name}" (còn ${String(queue.length)} màu). Đã chạy fix-shelf-data.ts --apply chưa?`);
  }

  const codes = skus.map((s) => s.code);
  if (new Set(codes).size !== codes.length || new Set(skus.map((s) => s.bin.code)).size !== skus.length) fail('Danh sách bị trùng mã hoặc trùng ô.');
  for (const store of STORES) {
    const clash = await storeTable(c, store)('storefront_product_variants').findOne({ sku: { $in: codes } });
    if (clash) fail(`Web ${store} đã có mã ${String(clash.sku)}.`);
  }
  return { skus, names };
}

async function write(c: Connection, session: ClientSession, skus: Sku[], names: Map<string, string>): Promise<void> {
  const table = storeTable(c, 'aurelle');
  const s = { session };
  const now = new Date();
  const stamps = { created_at: now, updated_at: now, __v: 0 };
  const insert = async (target: ReturnType<typeof table>, docs: Record<string, unknown>[]): Promise<void> => {
    if (docs.length > 0) await target.insertMany(docs as never, s);
  };
  const shops = { aurelle: await shopIdOf(table, 'aurelle'), chophien: await shopIdOf(table, 'chophien') };
  const storage = (await table('bin_locations').findOne({ warehouse_id: WAREHOUSE_ID, is_system: true }, s)) ?? fail('Không thấy Khu lưu trữ.');

  // Ô kệ: tạo ô còn thiếu, ô trống có sẵn thì khai lại đúng loại.
  await insert(table('bin_locations'), skus.filter((x) => x.bin.isNew).map(({ bin, product, color, size }) => ({
    _id: bin.id, warehouse_id: WAREHOUSE_ID, zone_id: bin.zoneId, bin_code: bin.code, aisle: bin.aisle, rack: bin.bay, level: bin.tier,
    side: bin.side, cell: bin.cell, capacity: SHELF_QUANTITY, is_active: true, is_system: false, layout_version: 2,
    designated: { category_code: product.category, size, color_code: color },
    pick_sequence: computePickSequence({ zoneCode: bin.code.slice(0, 2), aisle: bin.aisle, side: bin.side, bay: bin.bay, tier: bin.tier, cell: bin.cell }),
    ...stamps,
  })));
  for (const { bin, product, color, size } of skus.filter((x) => !x.bin.isNew)) {
    await table('bin_locations').updateOne({ _id: bin.id }, { $set: { capacity: SHELF_QUANTITY, designated: { category_code: product.category, size, color_code: color }, updated_at: now } }, s);
  }

  // SKU nội bộ, hồ sơ đo (chép từ mã cùng loại đã đo) và liên kết 2 sàn.
  const pm = table('product_master');
  const templates = new Map<string, Doc[]>();
  for (const category of new Set(skus.map((x) => x.product.category))) {
    const ready = await pm.find({ platform: 'aurelle', seller_sku: new RegExp(`^${category}-`), packaging_profile_status: 'ready', retired: { $ne: true } }, s).sort({ seller_sku: 1 }).toArray();
    if (ready.length === 0) fail(`Chưa có mã ${category} nào đã đo để chép số đo.`);
    templates.set(category, ready);
  }
  const templateOf = (x: Sku): Doc => {
    const list = templates.get(x.product.category) ?? [];
    return list.find((t) => String(t.seller_sku).endsWith(`-${x.size}`)) ?? list[0] ?? fail('Thiếu mã mẫu.');
  };
  const sizeOf = (x: Sku): Record<string, number | null> => {
    const d = (templateOf(x).dimension ?? {}) as Record<string, number | undefined>;
    return { length_cm: d.package_length_cm ?? null, width_cm: d.package_width_cm ?? null, height_cm: d.package_height_cm ?? null, weight_kg: d.package_weight_kg ?? null };
  };
  await insert(table('master_skus'), skus.map((x) => ({
    master_sku: x.code, category_code: x.product.category, model_no: x.product.model, color_code: x.color, size: x.size, name: x.product.name,
    gender: 'unisex', ...sizeOf(x), is_fragile: false, is_active: true, replaced_by: null, created_by: ACTOR, ...stamps,
  })));
  for (const store of STORES) {
    await insert(pm, skus.map((x) => ({
      ...profileOf(templateOf(x)), platform: store, shop_id: shops[store], seller_sku: x.code, product_name: x.product.name, is_demo: false,
      last_synced_at: now, marketplace_status: 'active', missing_on_marketplace_at: null, retired: false, retired_at: null, ...stamps,
    })));
    await insert(table('marketplace_sku_mappings'), skus.map((x) => ({
      platform: store, shop_id: shops[store], seller_sku: x.code, seller_sku_normalized: x.code, master_sku: x.code, created_by: ACTOR, created_at: now, __v: 0,
    })));
  }

  // Tồn, lô, sổ kho, phiếu nhập.
  const assignments: Record<string, unknown>[] = [];
  const lots: Record<string, unknown>[] = [];
  const movements: Record<string, unknown>[] = [];
  const lines: Record<string, unknown>[][] = [[], []];
  const receiptIds = RECEIPTS.map(() => new Types.ObjectId());
  for (const x of skus) {
    const identity = { platform: 'aurelle', shop_id: shops.aurelle, seller_sku: x.code, master_sku: x.code };
    const places = [
      { binId: x.bin.id, arrivals: [SHELF_QUANTITY, 0] },
      { binId: storage._id, arrivals: x.storage },
    ];
    for (const place of places) {
      const assignmentId = new Types.ObjectId();
      let onHand = 0;
      RECEIPTS.forEach((receipt, i) => {
        const quantity = place.arrivals[i] ?? 0;
        if (quantity === 0) return;
        const lotId = new Types.ObjectId();
        const where = { warehouse_id: WAREHOUSE_ID, assignment_id: assignmentId, bin_location_id: place.binId };
        const cost = { unit_cost_vnd: x.costs[i], unit_cost_source: 'entered' };
        lots.push({
          _id: lotId, ...where, ...identity, lot_code: receipt.code, received_at: receipt.at, quantity_received: quantity, quantity_remaining: quantity,
          source: 'receipt', receipt_id: receiptIds[i], note: NOTE, ...cost, root_lot_id: null, cost_history: [], origin_lots: [],
          created_at: receipt.at, updated_at: receipt.at, __v: 0,
        });
        movements.push({
          ...where, ...identity, type: 'receive', delta: quantity, quantity_before: onHand, quantity_after: onHand + quantity, reason_code: null, note: NOTE,
          ref_type: 'stock_receipt', ref_id: String(receiptIds[i]), lot_allocations: [{ lot_id: lotId, lot_code: receipt.code, received_at: receipt.at, quantity, ...cost }],
          client_event_id: null, actor_id: ACTOR, created_at: receipt.at, __v: 0,
        });
        lines[i]?.push({
          assignment_id: assignmentId, bin_location_id: place.binId, lot_id: lotId, ...identity, quantity, unit_cost_vnd: x.costs[i],
          previous_unit_cost_vnd: i > 0 ? x.costs[0] : null,
        });
        onHand += quantity;
      });
      assignments.push({
        _id: assignmentId, warehouse_id: WAREHOUSE_ID, bin_location_id: place.binId, ...identity, seller_sku_normalized: x.code, quantity_on_hand: onHand,
        min_quantity: null, replenish_notified_at: null, created_at: RECEIPTS[0]?.at, updated_at: now, __v: 0,
      });
    }
  }
  await insert(table('sku_bin_assignments'), assignments);
  await insert(table('stock_lots'), lots);
  await insert(table('inventory_movements'), movements);
  await insert(table('stock_receipts'), RECEIPTS.map((r, i) => ({
    _id: receiptIds[i], receipt_code: r.code, warehouse_id: WAREHOUSE_ID, lot_code: r.code, received_at: r.at, supplier: r.supplier, note: NOTE,
    lines: lines[i], total_quantity: (lines[i] ?? []).reduce((n, l) => n + Number(l.quantity), 0), created_by: ACTOR, document_photo_urls: [],
    ocr_status: 'not_checked', ocr_scan_id: null, ocr: null, ocr_checks: [], photo_suspect: false, client_event_id: `seed-shelf-products:${r.code}`,
    ocr_extra_line_indexes: [], ocr_partial_reason: null, no_photo_reason: NOTE, backdate_reason: NOTE, ai_unverified: false,
    supplier_document_no: r.documentNo, supplier_document_key: supplierDocumentKey(r.supplier, r.documentNo), document_no_missing: false, document_no_mismatch: false,
    over_capacity_bins: [], status: 'active', reviewed_at: null, reviewed_by: null, previous_photo_urls: [], created_at: r.at, __v: 0,
  })));

  for (const store of STORES) await writeStore(c, session, store, skus, names, templates, sizeOf);
}

async function writeStore(
  c: Connection, session: ClientSession, store: Store, skus: Sku[], names: Map<string, string>,
  templates: Map<string, Doc[]>, sizeOf: (x: Sku) => Record<string, number | null>,
): Promise<void> {
  const s = { session };
  const now = new Date();
  const stamps = { created_at: now, updated_at: now, __v: 0 };
  const table = storeTable(c, store);
  const categories = await table('storefront_categories').find({ is_active: true }, s).toArray();
  const samples = await table('storefront_products').find({ deleted_at: null, sku_category_code: { $in: [...templates.keys()] } }, s).toArray();
  const products: Record<string, unknown>[] = [];
  const variants: Record<string, unknown>[] = [];
  const stocks: Record<string, unknown>[] = [];
  for (const product of SHELF_PRODUCTS) {
    // Danh mục web, bảng size theo sản phẩm cùng loại đang bán.
    const sample = samples.find((x) => x.sku_category_code === product.category && categories.some((k) => k._id.equals(x.category_id as Types.ObjectId)))
      ?? fail(`Web ${store} chưa có sản phẩm ${product.category} nào để biết danh mục. Đã chạy fix-shelf-data.ts --apply chưa?`);
    const productId = new Types.ObjectId();
    products.push({
      _id: productId, name: product.name, slug: `${slugOf(product.name)}-${productId.toHexString()}`, description: product.description, category_id: sample.category_id,
      brand: sample.brand ?? '', thumbnail_url: '', gallery_images: [], size_chart: sample.size_chart ?? [], size_chart_type: sample.size_chart_type ?? 'apparel',
      size_guide_note: sample.size_guide_note ?? '', status: 'draft', is_featured: false, view_count: 0, sold_count: 0, deleted_at: null,
      sku_category_code: product.category, sku_model_no: product.model, ...stamps,
    });
    const price = product.price * 1000;
    skus.filter((x) => x.product === product).forEach((x, index) => {
      const variantId = new Types.ObjectId();
      const color = names.get(x.color) ?? x.color;
      variants.push({
        _id: variantId, product_id: productId, sku: x.code, barcode: '', variant_name: `${color} / ${x.size}`, color, size: x.size, image_url: null,
        price: store === 'aurelle' ? price : dealPrice(price), compare_at_price: store === 'aurelle' ? null : price, cost_price: null, markup_percent: null,
        ...sizeOf(x), is_default: index === 0, is_active: true, sku_color_code: x.color, stock_source: 'optipack', stock_synced_at: now, ...stamps,
      });
      stocks.push({ variant_id: variantId, warehouse_id: null, quantity_on_hand: SHELF_QUANTITY + x.storage[0] + x.storage[1], reserved_quantity: 0, reorder_level: 0, ...stamps });
    });
  }
  await table('storefront_products').insertMany(products as never, s);
  await table('storefront_product_variants').insertMany(variants as never, s);
  await table('storefront_inventory_stocks').insertMany(stocks as never, s);
}

function report(skus: Sku[], names: Map<string, string>): void {
  const vnd = (n: number): string => n.toLocaleString('vi-VN');
  for (const product of SHELF_PRODUCTS) {
    const own = skus.filter((x) => x.product === product);
    const first = own[0] ?? fail('Thiếu mã.');
    console.log(`\n${product.name} (${String(own.length)} mã) · bán ${vnd(product.price * 1000)} / ${vnd(dealPrice(product.price * 1000))} · nhập ${first.costs.map(vnd).join(' và ')}`);
    for (const tier of product.tiers) {
      const cells = own.filter((x) => x.bin.tier === tier);
      const from = cells[0]?.bin;
      const to = cells[cells.length - 1]?.bin;
      if (from && to) console.log(`   ${from.code} → ô ${String(to.cell)}: ${[...new Set(cells.map((x) => names.get(x.color)))].join(', ')} · size ${[...new Set(cells.map((x) => x.size))].join(', ')}`);
    }
  }
  const storage = skus.reduce((n, x) => n + x.storage[0] + x.storage[1], 0);
  console.log(`\nTổng: ${String(SHELF_PRODUCTS.length)} sản phẩm, ${String(skus.length)} mã, ${String(skus.filter((x) => x.bin.isNew).length)} ô mới, ${vnd(skus.length * SHELF_QUANTITY)} cái trên kệ, ${vnd(storage)} cái ở Khu lưu trữ.`);
  const csv = [
    ['Mã SKU', 'Tên sản phẩm', 'Màu', 'Size', 'Ô kệ', 'Trên kệ', 'Khu lưu trữ', 'Giá AURELLE', 'Giá Chợ Phiên', 'Giá nhập lô 28/11', 'Giá nhập lô 15/12'],
    ...skus.map((x) => [x.code, x.product.name, names.get(x.color), x.size, x.bin.code, SHELF_QUANTITY, x.storage[0] + x.storage[1], x.product.price * 1000, dealPrice(x.product.price * 1000), ...x.costs]),
  ].map((row) => row.map((v) => String(v)).join(',')).join('\r\n');
  mkdirSync('backups', { recursive: true });
  writeFileSync(LIST_FILE, `\uFEFF${csv}\r\n`);
  console.log(`Danh sách đủ ${String(skus.length)} mã: be/${LIST_FILE} (mở bằng WPS hoặc Excel).`);
}

start(runScript(async (c, apply) => {
  const { skus, names } = await plan(c);
  report(skus, names);
  if (!apply) { console.log('\nChạy thử xong, chưa ghi gì.'); return; }
  await inTransaction(c, (session) => write(c, session, skus, names));
  console.log('\nĐã ghi xong.');
}));
