import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import mongoose, { type mongo, type Types } from 'mongoose';
import { demoMaterials, demoOrderCode, demoOrders, demoProduct, demoProducts, demoShops } from './demo-identifiers';
import { reservationTotalId } from '../src/modules/order-groups/reservation-key.util';

/**
 * Dọn dữ liệu mẫu trên DB (AOFP-354 mục 4.5):
 *  1. Xoá nhóm đơn của kênh website nội bộ đã gỡ (`storefront-main`) kèm bản ghi tham chiếu, trả giữ chỗ.
 *  2. Đổi mã mẫu DEMO-/DEMO3D-/RULE- sang mã giống vận hành (bảng scripts/data/demo-rename-map.json), gắn is_demo.
 * Mặc định chạy thử. `--apply` sao lưu bản ghi gốc rồi ghi trong một transaction.
 *   cd be && npx ts-node -r dotenv/config scripts/rename-demo-data.ts [--apply]
 */

type Row = Record<string, unknown> & { _id: Types.ObjectId | string };
interface Change { before: Row; after: Row }
type Plan = Map<string, Change[]>;

const primary = ['orders', 'order_groups', 'product_master'] as const;
const references = [
  'pick_events', 'packing_plans', 'packing_guide_logs', 'packing_guide_examples',
  'shipments', 'shipment_events', 'return_requests', 'activity_logs', 'notifications',
  'packaging_recommendations', 'packaging_movements', 'inventory_movements',
  'stock_lots', 'stock_reservations', 'stock_reservation_totals', 'sku_bin_assignments',
  'marketplace_status_outbox', 'marketplace_sku_mappings', 'order_sync_settings',
] as const;
const legacyShops = Object.keys(demoShops);
const newShops = Object.values(demoShops).map(({ id }) => id);
const newOrders = demoOrders.map(demoOrderCode);
const newProducts = Object.values(demoProducts).map(({ sku }) => sku);
const codes = new Map<string, string>([
  ...Object.entries(demoShops).map(([old, { id }]): [string, string] => [old, id]),
  ...Object.entries(demoProducts).map(([old, { sku }]): [string, string] => [old, sku]),
  ...demoOrders.map((old): [string, string] => [old, demoOrderCode(old)]),
  ...Object.entries(demoMaterials),
  ['Giày Nike Air Force 1 size 42 (hộp)', demoProduct('DEMO-GIAY-NIKE-42').name],
  ['Giày Adidas Ultraboost size 40 (hộp)', demoProduct('DEMO-GIAY-ADIDAS-40').name],
]);
const escaped = [...codes.keys()].sort((a, b) => b.length - a.length)
  .map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const token = new RegExp(`(?<![A-Z0-9])(?:${escaped.join('|')})(?![A-Z0-9])`, 'g');

function renameText(value: string): string {
  return value.replace(token, (key) => codes.get(key) ?? key);
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
}

export function renameDemoValue(value: unknown): unknown {
  if (typeof value === 'string') return renameText(value);
  if (Array.isArray(value)) {
    const updated = value.map(renameDemoValue);
    return updated.some((row, index) => row !== value[index]) ? updated : value;
  }
  if (!record(value)) return value;

  const entries = Object.entries(value).map(([key, item]) => [renameText(key), renameDemoValue(item)] as const);
  if (new Set(entries.map(([key]) => key)).size !== entries.length) throw new Error('Trùng khóa sau khi đổi mã mẫu.');
  return entries.some(([key, item]) => !Object.hasOwn(value, key) || value[key] !== item)
    ? Object.fromEntries(entries)
    : value;
}

const balance = [
  ['sku_bin_assignments', 'quantity_on_hand'], ['stock_lots', 'quantity_remaining'],
  ['stock_reservations', 'quantity_reserved'], ['stock_reservation_totals', 'reserved'],
] as const;

/** Kênh website nội bộ đã gỡ ngày 04/10: nhóm đơn còn sót bị xoá kèm bản ghi tham chiếu. */
export const LEGACY_CHANNEL = 'storefront-main';
const GROUP_REF_COLLECTIONS = [
  'stock_reservations', 'pick_events', 'packing_plans', 'packing_guide_logs', 'packaging_recommendations',
  'shipments', 'shipment_events', 'return_requests', 'activity_logs', 'marketplace_status_outbox',
] as const;

export interface Purge {
  groupIds: Types.ObjectId[];
  counts: Map<string, number>;
  /** Số giữ chỗ trả lại theo id tổng giữ chỗ. */
  release: Map<string, number>;
  /** Tổng quantity_reserved của các dòng giữ chỗ bị xoá. */
  reservedRows: number;
}

function purgeFilters(ids: Types.ObjectId[]): [string, mongo.Filter<Row>][] {
  return [
    ['orders', { $or: [{ consolidated_group_id: { $in: ids } }, { shop_id: LEGACY_CHANNEL }] }],
    ...GROUP_REF_COLLECTIONS.map((name): [string, mongo.Filter<Row>] => [name, { order_group_id: { $in: ids } }]),
    ['notifications', { related_entity_id: { $in: ids } }],
    ['order_groups', { _id: { $in: ids } }],
    // Dòng tồn của kênh cũ: chỉ xoá khi số lượng đã về 0 (kiểm ở assertLegacyStockEmpty).
    ...LEGACY_SHOP_COLLECTIONS.map((name): [string, mongo.Filter<Row>] => [name, { shop_id: LEGACY_CHANNEL }]),
    ['stock_reservation_totals', { stock_key: { $regex: LEGACY_STOCK_KEY } }],
  ];
}

const LEGACY_SHOP_COLLECTIONS = ['product_master', 'sku_bin_assignments', 'stock_lots', 'inventory_movements'] as const;
const LEGACY_STOCK_KEY = `\\|${LEGACY_CHANNEL}\\|`;

/** Không xoá dòng tồn còn hàng / còn giữ chỗ — tổng tồn phải giữ nguyên. */
async function assertLegacyStockEmpty(db: mongo.Db, session: mongo.ClientSession, release: Map<string, number>): Promise<void> {
  const stocked = await db.collection<Row>('sku_bin_assignments').countDocuments({ shop_id: LEGACY_CHANNEL, quantity_on_hand: { $gt: 0 } }, { session });
  const lots = await db.collection<Row>('stock_lots').countDocuments({ shop_id: LEGACY_CHANNEL, quantity_remaining: { $gt: 0 } }, { session });
  if (stocked || lots) throw new Error(`Kênh ${LEGACY_CHANNEL} còn tồn trên kệ hoặc lô hàng, dừng để không mất tồn.`);
  const totals = await db.collection<{ _id: string; reserved?: number }>('stock_reservation_totals')
    .find({ stock_key: { $regex: LEGACY_STOCK_KEY } }, { session, projection: { reserved: 1 } })
    .toArray();
  for (const total of totals) {
    if ((total.reserved ?? 0) - (release.get(total._id) ?? 0) !== 0) {
      throw new Error(`Tổng giữ chỗ ${total._id} còn giữ hàng của nhóm khác, dừng.`);
    }
  }
}

export async function planLegacyPurge(db: mongo.Db, session: mongo.ClientSession): Promise<Purge> {
  const groupIds = (await db.collection<Row>('order_groups').distinct('_id', { shop_id: LEGACY_CHANNEL }, { session })) as Types.ObjectId[];
  const rows = await db.collection<Row>('stock_reservations')
    .find({ order_group_id: { $in: groupIds } }, { session, projection: { stock_key: 1, warehouse_id: 1, quantity_reserved: 1, status: 1 } })
    .toArray();
  const release = new Map<string, number>();
  let reservedRows = 0;
  for (const row of rows) {
    const qty = Number(row.quantity_reserved ?? 0);
    reservedRows += qty;
    if (row.status !== 'active' || qty <= 0) continue;
    const id = reservationTotalId(String(row.stock_key), row.warehouse_id as Types.ObjectId | null);
    release.set(id, (release.get(id) ?? 0) + qty);
  }
  await assertLegacyStockEmpty(db, session, release);
  const counts = new Map<string, number>();
  for (const [name, filter] of purgeFilters(groupIds)) {
    const n = await db.collection<Row>(name).countDocuments(filter, { session });
    if (n) counts.set(name, n);
  }
  return { groupIds, counts, release, reservedRows };
}

export async function applyLegacyPurge(db: mongo.Db, session: mongo.ClientSession, purge: Purge): Promise<void> {
  if (purge.counts.size === 0) return;
  const totals = db.collection<{ _id: string; reserved: number; touched_at: Date }>('stock_reservation_totals');
  for (const [id, qty] of purge.release) {
    await totals.updateOne({ _id: id }, { $inc: { reserved: -qty }, $set: { touched_at: new Date() } }, { session });
  }
  for (const [name, filter] of purgeFilters(purge.groupIds)) {
    const { deletedCount } = await db.collection<Row>(name).deleteMany(filter, { session });
    assert.equal(deletedCount, purge.counts.get(name) ?? 0, `Số bản ghi xoá ở ${name} khác lúc kiểm tra.`);
  }
}

export async function stockBalance(db: mongo.Db, session: mongo.ClientSession): Promise<number[]> {
  const sums: number[] = [];
  for (const [collection, field] of balance) {
    const rows = await db.collection(collection)
      .aggregate<{ total: number }>([{ $group: { _id: null, total: { $sum: `$${field}` } } }], { session })
      .toArray();
    sums.push(rows[0]?.total ?? 0);
  }
  return sums;
}

export async function planDemoRename(db: mongo.Db, session: mongo.ClientSession): Promise<Plan> {
  for (const values of [newShops, newOrders, newProducts]) assert.equal(new Set(values).size, values.length);
  if (await db.collection('marketplace_shops').findOne({ shop_id: { $in: newShops } }, { session, projection: { _id: 1 } })) {
    throw new Error('Mã shop mẫu đích đang được dùng trong danh sách kết nối sàn.');
  }
  for (const name of primary) {
    const used: mongo.Filter<Row>[] = [{ shop_id: { $in: newShops } }];
    if (name === 'orders') used.push({ platform_order_id: { $in: newOrders } });
    if (name === 'product_master') used.push({ seller_sku: { $in: newProducts } });
    const collision = await db.collection<Row>(name).findOne({
      is_demo: { $ne: true }, shop_id: { $nin: legacyShops }, $or: used,
    }, { session, projection: { _id: 1 } });
    if (collision) throw new Error(`Mã mẫu đích đã tồn tại trong ${name}.`);
  }

  const plan: Plan = new Map();
  for (const name of [...primary, ...references]) {
    const core = primary.some((item) => item === name);
    const source = db.collection<Row>(name).find(core ? { shop_id: { $in: legacyShops } } : {}, { session });
    const changes: Change[] = [];
    for await (const before of source) {
      let after = renameDemoValue(before) as Row;
      if (core) {
        const shop = demoShops[String(before.shop_id)];
        assert.ok(shop, 'Shop mẫu phải nằm trong bảng ánh xạ.');
        after = { ...after, is_demo: true };
        if (name === 'order_groups') after.shop_name_snapshot = shop.name;
        if (name === 'product_master') {
          const product = demoProducts[String(before.seller_sku)];
          if (!product) throw new Error('Có SKU mẫu chưa được ánh xạ.');
          after.product_name = product.name;
        }
        if (name === 'orders') {
          if (!demoOrders.includes(String(before.platform_order_id))) throw new Error('Có đơn mẫu chưa được ánh xạ.');
          if (Array.isArray(before.items) && Array.isArray(after.items)) {
            const prior: unknown[] = before.items;
            after.items = (after.items as unknown[]).map((item, index) => {
              const old = prior[index];
              const product = record(old) ? demoProducts[String(old.sku)] : undefined;
              return product && record(item) ? { ...item, name: product.name } : item;
            });
          }
        }
      }
      if (before !== after) changes.push({ before, after });
    }
    if (changes.length) plan.set(name, changes);
  }
  return plan;
}

export async function applyDemoRename(db: mongo.Db, session: mongo.ClientSession, plan: Plan): Promise<void> {
  for (const [name, changes] of plan) {
    const operations: mongo.AnyBulkWriteOperation<Row>[] = [];
    for (const change of changes) {
      if (String(change.before._id) !== String(change.after._id)) {
        assert.equal(name, 'stock_reservation_totals', 'Chỉ được đổi khóa tổng giữ chỗ.');
        operations.push({ insertOne: { document: change.after } });
        operations.push({ deleteOne: { filter: { _id: change.before._id } } });
      } else {
        operations.push({ replaceOne: { filter: { _id: change.before._id }, replacement: change.after } });
      }
    }
    const result = await db.collection<Row>(name).bulkWrite(operations, { session });
    assert.equal(result.matchedCount + result.deletedCount, changes.length);
  }
}

/** Xoá kênh cũ rồi đổi mã mẫu; tổng tồn giữ nguyên, giữ chỗ chỉ giảm đúng phần của kênh cũ. */
export async function runDemoCleanup(db: mongo.Db, session: mongo.ClientSession): Promise<{ purge: Purge; plan: Plan }> {
  const before = await stockBalance(db, session);
  const purge = await planLegacyPurge(db, session);
  await applyLegacyPurge(db, session, purge);
  const plan = await planDemoRename(db, session);
  await applyDemoRename(db, session, plan);
  const released = [...purge.release.values()].reduce((sum, qty) => sum + qty, 0);
  const [onHand = 0, lots = 0, reserved = 0, totals = 0] = before;
  assert.deepEqual(
    await stockBalance(db, session),
    [onHand, lots, reserved - purge.reservedRows, totals - released],
    'Tổng tồn hoặc giữ chỗ lệch sau khi dọn dữ liệu mẫu.',
  );
  return { purge, plan };
}

function logPurge(purge: Purge): void {
  console.log(`Kênh ${LEGACY_CHANNEL}: ${String(purge.groupIds.length)} nhóm đơn sẽ bị xoá.`);
  for (const [name, n] of purge.counts) console.log(`  ${name}: xoá ${String(n)} bản ghi.`);
  for (const [id, qty] of purge.release) console.log(`  Trả ${String(qty)} giữ chỗ ở ${id}.`);
}

function logPlan(plan: Plan): void {
  for (const [old, { id }] of Object.entries(demoShops)) console.log(`Kho mẫu ${old} → ${id}`);
  for (const old of demoOrders) console.log(`Đơn ${old} → ${demoOrderCode(old)}`);
  for (const [old, { sku, name }] of Object.entries(demoProducts)) console.log(`SKU ${old} → ${sku} (${name})`);
  for (const [old, code] of Object.entries(demoMaterials)) console.log(`Vật tư ${old} → ${code}`);
  for (const [name, rows] of plan) console.log(`${name}: ${String(rows.length)} bản ghi sẽ cập nhật.`);
  console.log(`Tổng: ${String([...plan.values()].reduce((sum, rows) => sum + rows.length, 0))} bản ghi.`);
}

async function backup(plan: Plan, purge: Purge, db: mongo.Db, session: mongo.ClientSession): Promise<string> {
  const base = join(homedir(), 'optipackai-backup');
  mkdirSync(base, { recursive: true });
  const folder = mkdtempSync(join(base, `${new Date().toISOString().replace(/[:.]/g, '-')}-rename-demo-`));
  const write = (file: string, rows: Row[]): void => {
    const lines = rows.map((row) => mongoose.mongo.BSON.EJSON.stringify(row, { relaxed: false }));
    writeFileSync(join(folder, file), lines.join('\n') + '\n', { flag: 'wx' });
  };
  for (const [name, rows] of plan) write(`${name}.jsonl`, rows.map(({ before }) => before));
  for (const [name, filter] of purgeFilters(purge.groupIds)) {
    if (purge.counts.has(name)) write(`deleted-${name}.jsonl`, await db.collection<Row>(name).find(filter, { session }).toArray());
  }
  const totals = await db.collection<Row>('stock_reservation_totals').find({ _id: { $in: [...purge.release.keys()] } }, { session }).toArray();
  if (totals.length) write('released-stock_reservation_totals.jsonl', totals);
  return folder;
}

async function main(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI.');
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--apply')) throw new Error('Chỉ nhận tùy chọn --apply.');
  const apply = args.includes('--apply');
  const client = new mongoose.mongo.MongoClient(uri);
  await client.connect();
  const session = client.startSession();
  try {
    const db = client.db();
    console.log(`Database ${db.databaseName}. ${apply ? 'Cập nhật' : 'Chạy thử'}.`);
    if (!apply) {
      logPurge(await planLegacyPurge(db, session));
      logPlan(await planDemoRename(db, session));
      return;
    }
    await session.withTransaction(async () => {
      const purge = await planLegacyPurge(db, session);
      const plan = await planDemoRename(db, session);
      logPurge(purge);
      logPlan(plan);
      if (!plan.size && !purge.counts.size) return;
      console.log(`Đã sao lưu bản ghi gốc: ${await backup(plan, purge, db, session)}`);
      await runDemoCleanup(db, session);
    });
    console.log('Đã đối soát tổng tồn và giữ chỗ trong giao dịch.');
  } finally {
    await session.endSession();
    await client.close();
  }
}

if (require.main === module) void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
