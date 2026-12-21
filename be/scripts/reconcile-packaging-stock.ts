import mongoose from 'mongoose';
import { findMismatches, type MaterialTotals } from './migrate-packaging-stock-per-warehouse';

/**
 * ===================================================================
 * AOFP-678 (21/12/2026) — cân lại tồn vật tư / túi zip theo kho
 * ===================================================================
 * Lúc deploy AOFP-373 (01/12), pod BE cũ còn niêm phong vài kiện SAU khi migrate đã chép tổng
 * sang `packaging_stocks`: nó trừ tổng (`packaging_materials.qty_*`, `packaging_bags.quantity_on_hand`)
 * mà không trừ dòng kho, và ghi sổ `packaging_movements` với `warehouse_id: null`.
 * Hậu quả: tổng < tồn kho → `PackagingStockLedger.take` từ chối trừ → niêm phong lỗi.
 *
 * Sổ là nguồn đúng (hàng đã dùng thật). Script gán kho của nhóm đơn cho các dòng sổ chưa có kho,
 * trừ đúng số đó ở dòng kho, và CHỈ ghi những mã mà sau khi trừ thì tổng = tổng theo kho.
 *
 *   npx ts-node -r dotenv/config scripts/reconcile-packaging-stock.ts          (chạy thử)
 *   npx ts-node -r dotenv/config scripts/reconcile-packaging-stock.ts --apply
 * ===================================================================
 */

type Pool = 'qty_new' | 'qty_reused' | 'qty_internal';
const POOL_OF: Record<string, Pool | undefined> = { new: 'qty_new', reused: 'qty_reused', internal: 'qty_internal' };

export interface OrphanMove {
  id: string;
  code: string;
  condition: string;
  delta: number;
  /** Kho của nhóm đơn mà dòng sổ trỏ tới; null = không tìm được. */
  warehouseId: string | null;
}

export interface StockRow {
  material_code: string;
  warehouse_id: string;
  qty_new?: number;
  qty_reused?: number;
  qty_internal?: number;
}

export interface Fix {
  code: string;
  warehouseId: string;
  pool: Pool;
  delta: number;
  moveIds: string[];
}

/**
 * Gom dòng sổ chưa có kho thành các lần sửa dòng kho; chỉ giữ mã lệch mà sau khi sửa thì khớp tổng
 * (và không dòng kho nào âm). Mã còn lệch trả về `unresolved` để kiểm tay.
 */
export function planReconcile(
  totals: MaterialTotals[],
  rows: StockRow[],
  orphans: OrphanMove[],
): { fixes: Fix[]; unresolved: string[] } {
  const drifted = new Set(findMismatches(totals, rows));
  const byKey = new Map<string, Fix>();
  for (const move of orphans) {
    const pool = POOL_OF[move.condition];
    if (!drifted.has(move.code) || !pool || !move.warehouseId) continue;
    const key = `${move.code}|${move.warehouseId}|${pool}`;
    const fix = byKey.get(key) ?? { code: move.code, warehouseId: move.warehouseId, pool, delta: 0, moveIds: [] };
    fix.delta += move.delta;
    fix.moveIds.push(move.id);
    byKey.set(key, fix);
  }
  const after = rows.map((r) => ({ ...r }));
  const fixes: Fix[] = [];
  for (const code of drifted) {
    const mine = [...byKey.values()].filter((f) => f.code === code);
    const trial = after.map((r) => ({ ...r }));
    let ok = mine.length > 0;
    for (const f of mine) {
      const row = trial.find((r) => r.material_code === code && r.warehouse_id === f.warehouseId);
      if (!row || (row[f.pool] ?? 0) + f.delta < 0) ok = false;
      else row[f.pool] = (row[f.pool] ?? 0) + f.delta;
    }
    const total = totals.filter((t) => t.code === code);
    if (ok && findMismatches(total, trial).length === 0) {
      fixes.push(...mine);
      after.splice(0, after.length, ...trial);
    }
  }
  const fixed = new Set(fixes.map((f) => f.code));
  return { fixes, unresolved: [...drifted].filter((code) => !fixed.has(code)).sort() };
}

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI.');
  const conn = await mongoose.createConnection(uri).asPromise();
  const db = conn.db;
  if (!db) throw new Error('Không mở được database.');
  console.log(apply ? '== GHI THẬT ==' : '== CHẠY THỬ (thêm --apply để ghi) ==');

  const materials = (await db.collection('packaging_materials').find({}).project({ code: 1, qty_new: 1, qty_reused: 1, qty_internal: 1 }).toArray()) as unknown as MaterialTotals[];
  const bags = (await db.collection('packaging_bags').find({}).project({ code: 1, quantity_on_hand: 1 }).toArray())
    .map((b) => ({ code: String(b.code), qty_new: Number(b.quantity_on_hand) || 0, qty_reused: 0, qty_internal: 0 }));
  const totals = [...materials, ...bags];
  const rows = (await db.collection('packaging_stocks').find({}).toArray()).map((r) => ({
    material_code: String(r.material_code),
    warehouse_id: String(r.warehouse_id),
    qty_new: Number(r.qty_new) || 0,
    qty_reused: Number(r.qty_reused) || 0,
    qty_internal: Number(r.qty_internal) || 0,
  }));
  const moves = await db.collection('packaging_movements').find({ warehouse_id: null }).toArray();
  const groupIds = [...new Set(moves.filter((m) => m.ref_type === 'order_group' && m.ref_id).map((m) => String(m.ref_id)))];
  const groups = await db.collection('order_groups')
    .find({ _id: { $in: groupIds.map((id) => new mongoose.Types.ObjectId(id)) } })
    .project({ warehouse_id: 1 })
    .toArray();
  const warehouseOf = new Map(groups.map((g) => [String(g._id), g.warehouse_id ? String(g.warehouse_id) : null]));
  const orphans: OrphanMove[] = moves.map((m) => ({
    id: String(m._id),
    code: String(m.material_code),
    condition: String(m.condition),
    delta: Number(m.delta) || 0,
    warehouseId: m.ref_type === 'order_group' && m.ref_id ? (warehouseOf.get(String(m.ref_id)) ?? null) : null,
  }));

  const { fixes, unresolved } = planReconcile(totals, rows, orphans);
  console.log(`Dòng sổ chưa có kho: ${String(orphans.length)} · mã lệch sửa được: ${String(new Set(fixes.map((f) => f.code)).size)}`);
  for (const f of fixes) {
    const row = rows.find((r) => r.material_code === f.code && r.warehouse_id === f.warehouseId);
    const before = row?.[f.pool] ?? 0;
    console.log(`  ${f.code} @ kho ${f.warehouseId} ${f.pool}: ${String(before)} → ${String(before + f.delta)} (${String(f.moveIds.length)} dòng sổ)`);
  }
  if (unresolved.length) {
    console.log(`Còn lệch, không tự sửa được — kiểm tay: ${unresolved.join(', ')}`);
    process.exitCode = 1;
  }

  if (apply && fixes.length) {
    const session = await conn.startSession();
    try {
      await session.withTransaction(async () => {
        for (const f of fixes) {
          const warehouseId = new mongoose.Types.ObjectId(f.warehouseId);
          await db.collection('packaging_stocks').updateOne(
            { material_code: f.code, warehouse_id: warehouseId },
            { $inc: { [f.pool]: f.delta }, $set: { updated_at: new Date() } },
            { session },
          );
          await db.collection('packaging_movements').updateMany(
            { _id: { $in: f.moveIds.map((id) => new mongoose.Types.ObjectId(id)) }, warehouse_id: null },
            { $set: { warehouse_id: warehouseId } },
            { session },
          );
        }
      });
    } finally {
      await session.endSession();
    }
    const rowsAfter = (await db.collection('packaging_stocks').find({}).toArray()) as unknown as StockRow[];
    const left = findMismatches(totals, rowsAfter);
    console.log(left.length ? `Sau khi ghi vẫn lệch: ${left.join(', ')}` : 'Tổng danh mục = tổng theo kho cho mọi mã.');
  }
  await conn.close();
}

if (require.main === module) {
  main().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
