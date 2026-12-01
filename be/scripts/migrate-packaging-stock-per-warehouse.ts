import mongoose from 'mongoose';

/**
 * ===================================================================
 * AOFP-373 (01/12/2026) — tồn vật tư đóng gói theo kho
 * ===================================================================
 * Trước đây tồn vật tư chỉ là 1 số chung trên `packaging_materials.qty_*`. Nay tồn thật
 * nằm ở `packaging_stocks` (vật tư × kho), `qty_*` trên danh mục là TỔNG mọi kho.
 *
 * Túi zip (`packaging_bags.quantity_on_hand`) cũng vậy: dòng kho chỉ dùng ngăn mới.
 *
 * Script dồn toàn bộ tồn chung hiện có vào 1 kho (mặc định: kho duy nhất đang dùng),
 * gán kho đó cho các dòng sổ cũ chưa có kho, rồi kiểm tổng trước = tổng sau.
 * Vật tư đã có dòng tồn theo kho thì bỏ qua (chạy lại không cộng 2 lần).
 *
 * Chạy NGAY SAU khi deploy BE AOFP-373 (trước đó engine thấy mọi kho tồn 0):
 *   npx ts-node -r dotenv/config scripts/migrate-packaging-stock-per-warehouse.ts                      (chạy thử)
 *   npx ts-node -r dotenv/config scripts/migrate-packaging-stock-per-warehouse.ts --warehouse WH-01 --apply
 * ===================================================================
 */

const POOLS = ['qty_new', 'qty_reused', 'qty_internal'] as const;
type Counts = Record<(typeof POOLS)[number], number>;

export interface MaterialTotals extends Partial<Counts> {
  code: string;
}

/** Dòng tồn cần tạo: mọi vật tư chưa có dòng nào, số = tổng hiện có trên danh mục. */
export function planStockRows(
  materials: MaterialTotals[],
  codesWithRows: Set<string>,
  warehouseId: mongoose.Types.ObjectId,
): ({ material_code: string; warehouse_id: mongoose.Types.ObjectId } & Counts)[] {
  return materials
    .filter((m) => !codesWithRows.has(m.code))
    .map((m) => ({
      material_code: m.code,
      warehouse_id: warehouseId,
      qty_new: m.qty_new ?? 0,
      qty_reused: m.qty_reused ?? 0,
      qty_internal: m.qty_internal ?? 0,
    }));
}

/** Mã có tổng trên danh mục khác tổng các dòng theo kho. */
export function findMismatches(materials: MaterialTotals[], rows: ({ material_code: string } & Partial<Counts>)[]): string[] {
  const sums = new Map<string, Counts>();
  for (const r of rows) {
    const s = sums.get(r.material_code) ?? { qty_new: 0, qty_reused: 0, qty_internal: 0 };
    for (const p of POOLS) s[p] += r[p] ?? 0;
    sums.set(r.material_code, s);
  }
  return materials
    .filter((m) => {
      const s = sums.get(m.code) ?? { qty_new: 0, qty_reused: 0, qty_internal: 0 };
      return POOLS.some((p) => (m[p] ?? 0) !== s[p]);
    })
    .map((m) => m.code);
}

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const whArg = process.argv.includes('--warehouse') ? process.argv[process.argv.indexOf('--warehouse') + 1] : undefined;
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI.');
  const conn = await mongoose.createConnection(uri).asPromise();
  const db = conn.db;
  if (!db) throw new Error('Không mở được database.');
  console.log(apply ? '== GHI THẬT ==' : '== CHẠY THỬ (thêm --apply để ghi) ==');

  const warehouses = await db.collection('warehouses').find({ is_active: { $ne: false } }).project({ warehouse_code: 1, warehouse_name: 1 }).toArray();
  const target = whArg ? warehouses.find((w) => w.warehouse_code === whArg) : warehouses.length === 1 ? warehouses[0] : undefined;
  if (!target) {
    console.log('Kho đang dùng:', warehouses.map((w) => `${String(w.warehouse_code)} (${String(w.warehouse_name)})`).join(', ') || '(không có)');
    throw new Error(whArg ? `Không thấy kho "${whArg}".` : 'Có nhiều kho (hoặc không có kho) — chọn bằng --warehouse <mã kho>.');
  }
  const warehouseId = target._id as mongoose.Types.ObjectId;
  console.log(`Dồn tồn vào kho ${String(target.warehouse_code)} (${String(target.warehouse_name)})`);

  const onlyMaterials = (await db.collection('packaging_materials').find({}).project({ code: 1, qty_new: 1, qty_reused: 1, qty_internal: 1 }).toArray()) as unknown as MaterialTotals[];
  const bags = (await db.collection('packaging_bags').find({}).project({ code: 1, quantity_on_hand: 1 }).toArray())
    .map((b) => ({ code: String(b.code), qty_new: Number(b.quantity_on_hand) || 0, qty_reused: 0, qty_internal: 0 }));
  // Tồn theo kho khoá bằng mã — túi và vật tư trùng mã thì không tách được.
  const clash = bags.filter((b) => onlyMaterials.some((m) => m.code === b.code)).map((b) => b.code);
  if (clash.length) throw new Error(`Mã vừa là vật tư vừa là túi zip: ${clash.join(', ')} — đổi mã trước khi migrate.`);
  const materials: MaterialTotals[] = [...onlyMaterials, ...bags];
  const stocks = db.collection('packaging_stocks');
  const existing = await stocks.find({}).toArray();
  const toInsert = planStockRows(materials, new Set(existing.map((r) => String(r.material_code))), warehouseId);
  const movesWithoutWarehouse = await db.collection('packaging_movements').countDocuments({ warehouse_id: null });
  console.log(`Vật tư + túi zip: ${String(materials.length)} · đã có dòng theo kho: ${String(materials.length - toInsert.length)} · tạo mới: ${String(toInsert.length)}`);
  for (const r of toInsert) console.log(`  ${r.material_code}: mới ${String(r.qty_new)} · tái sử dụng ${String(r.qty_reused)} · nội bộ ${String(r.qty_internal)}`);
  console.log(`Dòng sổ chưa có kho → gán kho trên: ${String(movesWithoutWarehouse)}`);

  if (apply) {
    const session = await conn.startSession();
    try {
      await session.withTransaction(async () => {
        if (toInsert.length) await stocks.insertMany(toInsert.map((r) => ({ ...r, created_at: new Date(), updated_at: new Date() })), { session });
        await db.collection('packaging_movements').updateMany({ warehouse_id: null }, { $set: { warehouse_id: warehouseId } }, { session });
      });
    } finally {
      await session.endSession();
    }
  }

  const rowsAfter = apply ? await stocks.find({}).toArray() : [...existing, ...toInsert];
  const mismatches = findMismatches(materials, rowsAfter as unknown as ({ material_code: string } & Partial<Counts>)[]);
  if (mismatches.length) {
    console.log(`LỆCH tổng danh mục ≠ tổng theo kho: ${mismatches.join(', ')} — kiểm tay trước khi đóng gói.`);
    process.exitCode = 1;
  } else {
    console.log('Tổng danh mục = tổng theo kho cho mọi vật tư.');
  }
  await conn.close();
}

if (require.main === module) {
  main().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
