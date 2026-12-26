import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import mongoose, { Types } from 'mongoose';

/**
 * ===================================================================
 * GHI GIÁ NHẬP CHO CÁC LÔ CŨ CHƯA CÓ GIÁ (Việt chốt 26/12/2026)
 * ===================================================================
 * Giá nhập = 50% giá đang bán trên AURELLE của đúng mã đó. Đây là số ƯỚC TÍNH nên lô
 * được đánh dấu `unit_cost_source: 'estimated'`; lô nhập sau này có giá thật trên phiếu.
 *
 * Tìm giá bán: SKU nội bộ của lô → SKU AURELLE đã nối, hoặc biến thể trùng đúng mã.
 * Ưu tiên biến thể đang bán; không có mới lấy biến thể đã tắt. Mã không có giá trên
 * AURELLE thì ĐỂ TRỐNG và liệt kê ra, không ghi 0.
 *
 * Chỉ ghi vào `stock_lots`, chỉ lô chưa có giá, nên chạy lại an toàn: máy còn chạy code
 * cũ vẫn tạo lô thiếu giá, chạy lại sau khi cập nhật. Không sửa phiếu nhập và lịch sử lấy hàng.
 * Danh sách lô đã ghi được lưu ở be/backups/ để đối chiếu hoặc hoàn tác.
 *
 * Mặc định CHẠY THỬ. Thêm --apply để ghi.
 *   cd be
 *   npx ts-node -r dotenv/config scripts/backfill-lot-unit-cost.ts
 *   npx ts-node -r dotenv/config scripts/backfill-lot-unit-cost.ts --apply
 * ===================================================================
 */
const APPLY = process.argv.includes('--apply');
const COST_RATE = 0.5;
// Khớp cả lô chưa có field. Tồn đầu kỳ (`opening`) không có phiếu nên để Admin nhập giá thật, không ước tính.
const NO_COST = { unit_cost_vnd: null, source: { $ne: 'opening' } };

interface LotRow {
  _id: Types.ObjectId;
  platform: string;
  shop_id: string;
  seller_sku: string;
  master_sku?: string | null;
  quantity_remaining: number;
}
interface VariantRow { sku: string; price: number; is_active?: boolean }
interface MappingRow { platform: string; shop_id: string; seller_sku: string; master_sku: string }

const norm = (sku: string): string => sku.trim().toUpperCase();
const money = (vnd: number): string => vnd.toLocaleString('en-US');

async function run(): Promise<void> {
  for (const arg of process.argv.slice(2)) {
    if (arg !== '--apply') throw new Error(`Không hiểu tham số "${arg}" (chỉ nhận --apply).`);
  }
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI (chạy trong thư mục be/ với -r dotenv/config).');
  await mongoose.connect(uri);
  const db = mongoose.connection.db;
  if (!db) throw new Error('Không lấy được kết nối database.');
  console.log(`Database: ${db.databaseName} — chế độ: ${APPLY ? 'GHI THẬT' : 'CHẠY THỬ (không ghi)'}\n`);

  const lotsCol = db.collection<LotRow>('stock_lots');
  const [lots, variants, mappings] = await Promise.all([
    lotsCol.find(NO_COST as never).toArray(),
    db.collection<VariantRow>('storefront_product_variants').find({}).toArray(),
    db.collection<MappingRow>('marketplace_sku_mappings').find({}).toArray(),
  ]);

  const masterOf = new Map(mappings.map((m) => [`${m.platform}|${m.shop_id}|${norm(m.seller_sku)}`, m.master_sku]));
  const aurelleSkusOf = new Map<string, Set<string>>();
  for (const m of mappings.filter((x) => x.platform === 'aurelle')) {
    aurelleSkusOf.set(m.master_sku, (aurelleSkusOf.get(m.master_sku) ?? new Set()).add(norm(m.seller_sku)));
  }
  const variantOf = new Map(variants.map((v) => [norm(v.sku), v]));

  const bySku = new Map<string, LotRow[]>();
  for (const lot of lots) {
    const master = lot.master_sku ?? masterOf.get(`${lot.platform}|${lot.shop_id}|${norm(lot.seller_sku)}`) ?? norm(lot.seller_sku);
    bySku.set(master, [...(bySku.get(master) ?? []), lot]);
  }

  const updates: { _id: Types.ObjectId; sku: string; cost: number }[] = [];
  const missing: string[] = [];
  let unpricedInStock = 0;
  console.log('SKU nội bộ                     | giá AURELLE | giá nhập | lô | còn trong kho');
  for (const [sku, rows] of [...bySku].sort(([a], [b]) => a.localeCompare(b))) {
    const left = rows.reduce((sum, lot) => sum + lot.quantity_remaining, 0);
    const found = [...new Set([norm(sku), ...(aurelleSkusOf.get(sku) ?? [])])]
      .flatMap((code) => variantOf.get(code) ?? [])
      .filter((v) => v.price > 0);
    const selling = found.filter((v) => v.is_active !== false);
    const prices = (selling.length > 0 ? selling : found).map((v) => v.price);
    if (prices.length === 0) {
      missing.push(`${sku}: ${String(rows.length)} lô, còn ${String(left)} cái`);
      if (left > 0) unpricedInStock += rows.filter((lot) => lot.quantity_remaining > 0).length;
      continue;
    }
    const price = Math.min(...prices);
    const cost = Math.max(1, Math.round(price * COST_RATE));
    updates.push(...rows.map((lot) => ({ _id: lot._id, sku, cost })));
    const notes = [selling.length === 0 ? 'biến thể đã ngừng bán' : '', new Set(prices).size > 1 ? `nhiều giá: ${prices.map(money).join(', ')}` : ''].filter(Boolean);
    console.log(`${sku.padEnd(30)} | ${money(price).padStart(11)} | ${money(cost).padStart(8)} | ${String(rows.length).padStart(2)} | ${String(left).padStart(4)}${notes.length > 0 ? `  ⚠ ${notes.join('; ')}` : ''}`);
  }

  console.log(`\nLô chưa có giá: ${String(lots.length)}. Ghi được giá: ${String(updates.length)} lô. Để trống: ${String(lots.length - updates.length)} lô (còn hàng: ${String(unpricedInStock)} lô).`);
  for (const line of missing) console.log(`  - không có giá trên AURELLE: ${line}`);

  if (APPLY && updates.length > 0) {
    const dir = join(__dirname, '..', 'backups');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `lot-unit-cost-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    writeFileSync(file, JSON.stringify(updates.map((u) => ({ lot_id: u._id.toString(), sku: u.sku, unit_cost_vnd: u.cost })), null, 1));
    const result = await lotsCol.bulkWrite(
      updates.map((u) => ({
        updateOne: { filter: { _id: u._id, ...NO_COST } as never, update: { $set: { unit_cost_vnd: u.cost, unit_cost_source: 'estimated' } } as never },
      })),
      { ordered: false },
    );
    const remaining = await lotsCol.countDocuments({ ...NO_COST, quantity_remaining: { $gt: 0 } });
    console.log(`\nĐã ghi giá cho ${String(result.modifiedCount)} lô. Lô còn hàng mà chưa có giá: ${String(remaining)}. Danh sách đã ghi: ${file}`);
  } else if (!APPLY) {
    console.log('\nChưa ghi gì. Kiểm lại bảng trên rồi chạy lại với --apply.');
  }

  // Tồn chưa có lô: lần xuất / nhập tới sổ lô tự tạo lô tồn đầu kỳ và lấy giá lô mới nhất cùng mã.
  const uncovered = await db.collection('sku_bin_assignments').aggregate<{ seller_sku: string; quantity_on_hand: number; inLots: number }>([
    { $match: { quantity_on_hand: { $gt: 0 } } },
    { $lookup: { from: 'stock_lots', localField: '_id', foreignField: 'assignment_id', as: 'lots' } },
    { $project: { seller_sku: 1, quantity_on_hand: 1, inLots: { $sum: '$lots.quantity_remaining' } } },
    { $match: { $expr: { $gt: ['$quantity_on_hand', '$inLots'] } } },
  ]).toArray();
  console.log(`Dòng tồn có hàng chưa thuộc lô nào: ${String(uncovered.length)}${uncovered.map((u) => `\n  - ${u.seller_sku}: ${String(u.quantity_on_hand - u.inLots)} cái`).join('')}`);
}

run()
  .catch((error: unknown) => {
    console.error('Lỗi:', error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  })
  .finally(() => {
    void mongoose.disconnect();
  });
