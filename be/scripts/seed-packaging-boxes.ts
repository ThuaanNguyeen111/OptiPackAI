import { readFileSync } from 'fs';
import mongoose, { Model } from 'mongoose';
// Kho vật tư CHUNG (gộp main + thi_dev 04/10/2026) — thùng = kind 'box'.
import {
  PackagingMaterial,
  PackagingMaterialDocument,
  PackagingMaterialSchema,
} from '../src/modules/packaging-materials/schemas/packaging-material.schema';
import { PackagingMovement, PackagingMovementDocument, PackagingMovementSchema } from '../src/modules/packaging-materials/schemas/packaging-movement.schema';
import { PackagingStock, PackagingStockDocument, PackagingStockSchema } from '../src/modules/packaging-materials/schemas/packaging-stock.schema';
import { PackagingStockLedger } from '../src/modules/packaging-materials/packaging-stock.ledger';
import { PackagingMaterialsService } from '../src/modules/packaging-materials/packaging-materials.service';

/**
 * ===================================================================
 * Seed / import danh mục thùng carton (21/09/2026, Bước 0 engine 3D)
 * ===================================================================
 * 1) Không tham số — seed 3 thùng MẪU S/M/L (is_sample: true, số giả
 *    lập), mỗi thùng mới nhập 50 qua stock-in (có dòng sổ). Chỉ tạo nếu mã
 *    chưa tồn tại, không ghi đè thùng thật. CSV không nhập tồn — dùng
 *    POST /packaging/boxes/:id/stock-in (22/09/2026).
 *      npx ts-node -r dotenv/config scripts/seed-packaging-boxes.ts           (chạy thử, không ghi)
 *      npx ts-node -r dotenv/config scripts/seed-packaging-boxes.ts --apply   (ghi thật)
 *    21/12/2026: không boot AppModule (be/.env trỏ DB prod, boot sẽ chạy cron trên prod) —
 *    nối mongoose rồi dựng PackagingMaterialsService + ledger tay, nhập tồn vào kho duy nhất.
 *
 * 2) Có file CSV — nhập/cập nhật thùng THẬT (is_sample: false). Đơn vị
 *    trong CSV là cm và g cho dễ đo; script đổi sang mm (lòng thùng làm
 *    tròn XUỐNG, ngoài thùng làm tròn LÊN — an toàn cho việc xếp).
 *      npx ts-node -r dotenv/config scripts/seed-packaging-boxes.ts ./boxes.csv --apply
 *    Header bắt buộc (đúng thứ tự):
 *      code,name,inner_l_cm,inner_w_cm,inner_h_cm,outer_l_cm,outer_w_cm,outer_h_cm,tare_g,max_load_g,price_vnd
 * ===================================================================
 */

/** 21/12/2026: thêm 45 cỡ phổ biến (10×10×10 … 60×40×40) cho danh mục 60 thùng; mã CTN-016… theo thể tích lòng tăng dần. */
const EXTRA_INNER_MM: [number, number, number][] = [
  [100, 100, 100], [150, 100, 100], [150, 150, 100], [150, 150, 150], [200, 100, 100],
  [200, 150, 100], [200, 150, 150], [200, 200, 100], [200, 200, 150], [200, 200, 200],
  [220, 160, 60], [250, 150, 100], [250, 180, 80], [250, 200, 100], [250, 200, 150],
  [250, 200, 200], [250, 250, 150], [250, 250, 250], [300, 150, 100], [300, 200, 100],
  [300, 220, 60], [300, 250, 100], [300, 250, 150], [300, 250, 250], [300, 300, 200],
  [300, 300, 300], [330, 220, 130], [350, 250, 100], [350, 250, 150], [350, 250, 250],
  [350, 300, 200], [400, 250, 100], [400, 200, 150], [400, 250, 150], [400, 300, 150],
  [400, 300, 200], [400, 300, 300], [400, 400, 300], [450, 350, 250], [450, 350, 350],
  [500, 300, 200], [500, 300, 300], [500, 400, 300], [600, 400, 300], [600, 400, 400],
];

/**
 * (21/12/2026) Đợt 2 → CTN-061 trở đi: cỡ lòng (dài × rộng × cao, cao = trục đứng, bội cm) chọn tham lam
 * từ kiện vẫn < 80% khi cấm cắt hạ (106 đơn thật + 300 đơn sinh, danh mục 60 thùng): mỗi cỡ là
 * thùng nhỏ nhất phủ nhiều kiện chưa có thùng nguyên ≥ 80% nhất. Bỏ cỡ trùng khi xoay.
 */
const EXTRA2_INNER_MM: [number, number, number][] = [
  [420, 330, 150], [350, 280, 200], [420, 330, 160], [170, 80, 60], [280, 120, 80],
  [500, 330, 150], [280, 240, 80], [180, 60, 100], [170, 160, 60], [280, 240, 120],
  [260, 200, 160], [300, 260, 160], [450, 280, 200], [220, 200, 150], [500, 330, 160],
  [350, 280, 300], [340, 290, 120], [490, 260, 120], [450, 280, 160], [440, 350, 240],
  [180, 170, 80], [300, 230, 120], [390, 210, 120], [280, 240, 200], [480, 280, 200],
  [500, 390, 150], [490, 400, 150], [480, 400, 170], [380, 350, 290], [350, 300, 430],
  [560, 350, 280], [180, 80, 100], [180, 80, 110], [180, 100, 110], [180, 170, 110],
  [240, 230, 80], [190, 160, 200], [380, 200, 130], [290, 200, 190], [260, 200, 220],
  [320, 200, 180], [340, 240, 150], [350, 300, 120], [390, 290, 120], [350, 190, 220],
  [280, 280, 200], [330, 210, 240], [350, 300, 160], [350, 300, 190], [340, 300, 200],
  [470, 280, 160], [400, 300, 180], [480, 280, 190], [490, 280, 200], [500, 390, 170],
  [350, 300, 320], [500, 350, 200], [480, 390, 190], [500, 400, 180], [450, 280, 300],
  [490, 300, 280], [440, 350, 330], [350, 300, 640], [560, 350, 400], [600, 380, 400],
];

/** (22/12/2026, user chốt, AOFP-752) Đợt 3 → CTN-126 trở đi: cỡ sát chồng hàng của các kiện thật còn < 80% sau khi bỏ cắt hạ. */
const EXTRA3_INNER_MM: [number, number, number][] = [
  [180, 170, 100], [300, 230, 70], [560, 340, 150],
];

/**
 * Bì/giá/tải ước như AOFP-347 (diện tích lòng 2(LW+LH+WH) cm²): 3 lớp giá ≈ 1.150 + 0,807·S, bì ≈ 0,0515·S;
 * cạnh dài ≥ 45 cm dùng 5 lớp, khớp theo CTN-010/011 (giá ≈ 370 + 0,741·S, bì ≈ 0,0444·S − 78).
 * shortcut: số ước theo diện tích giấy, thay bằng báo giá + cân thật của NCC khi có.
 */
function extraCartons(list: [number, number, number][], firstNo: number): {
  code: string; name: string; inner: number[]; outer: number[]; tare_g: number; max_load_g: number; price_vnd: number; ply: number;
}[] {
  const vol = ([l, w, h]: number[]): number => (l ?? 0) * (w ?? 0) * (h ?? 0);
  return [...list].sort((a, b) => vol(a) - vol(b)).map((inner, i) => {
    const [l, w, h] = inner.map((mm) => mm / 10) as [number, number, number];
    const s = 2 * (l * w + l * h + w * h);
    const ply = Math.max(...inner) >= 450 ? 5 : 3;
    const litres = vol(inner) / 1e6;
    return {
      code: `CTN-${String(firstNo + i).padStart(3, '0')}`,
      name: `Thùng carton 0201 · ${inner.join('×')} mm lọt lòng · ${String(ply)} lớp`,
      inner,
      outer: inner.map((mm) => mm + 6),
      tare_g: Math.round((ply === 5 ? 0.0444 * s - 78 : 0.0515 * s) / 10) * 10,
      max_load_g: ply === 5 ? (litres <= 50 ? 15000 : 20000) : litres < 9 ? 5000 : 10000,
      price_vnd: Math.round((ply === 5 ? 370 + 0.741 * s : 1150 + 0.807 * s) / 100) * 100,
      ply,
    };
  });
}

const SAMPLE_BOXES = [
  // AOFP-346: mã CTN-xxx theo thể tích lòng nhỏ → lớn; thùng mới lấy số tiếp theo. FEFCO 0201.
  { code: 'CTN-001', name: 'Thùng carton 0201 · 240×230×100 mm lọt lòng · 3 lớp', inner: [240, 230, 100], outer: [246, 236, 106], tare_g: 110, max_load_g: 5000, price_vnd: 2800, ply: 3 }, // AOFP-344: đơn nhỏ ít khoảng trống
  { code: 'CTN-002', name: 'Thùng carton 0201 · 200×100×400 mm lọt lòng · 3 lớp', inner: [200, 100, 400], outer: [206, 106, 406], tare_g: 140, max_load_g: 10000, price_vnd: 3400, ply: 3 },
  { code: 'CTN-003', name: 'Thùng carton 0201 · 310×230×120 mm lọt lòng · 3 lớp', inner: [310, 230, 120], outer: [316, 236, 126], tare_g: 140, max_load_g: 5000, price_vnd: 3200, ply: 3 }, // AOFP-343: vừa khuôn gấp 30×22
  { code: 'CTN-004', name: 'Thùng carton 0201 · 300×200×150 mm lọt lòng · 3 lớp', inner: [300, 200, 150], outer: [306, 206, 156], tare_g: 140, max_load_g: 10000, price_vnd: 3300, ply: 3 }, // AOFP-345: 6 cỡ chuẩn phủ nhiều đơn ≥ 70% nhất
  { code: 'CTN-005', name: 'Thùng carton 0201 · 350×200×150 mm lọt lòng · 3 lớp', inner: [350, 200, 150], outer: [356, 206, 156], tare_g: 160, max_load_g: 10000, price_vnd: 3600, ply: 3 },
  { code: 'CTN-006', name: 'Thùng carton 0201 · 300×200×200 mm lọt lòng · 3 lớp', inner: [300, 200, 200], outer: [306, 206, 206], tare_g: 160, max_load_g: 10000, price_vnd: 3700, ply: 3 },
  { code: 'CTN-007', name: 'Thùng carton 0201 · 300×200×250 mm lọt lòng · 3 lớp', inner: [300, 200, 250], outer: [306, 206, 256], tare_g: 190, max_load_g: 10000, price_vnd: 4100, ply: 3 },
  { code: 'CTN-008', name: 'Thùng carton 0201 · 350×200×250 mm lọt lòng · 3 lớp', inner: [350, 200, 250], outer: [356, 206, 256], tare_g: 210, max_load_g: 10000, price_vnd: 4500, ply: 3 },
  { code: 'CTN-009', name: 'Thùng carton 0201 · 350×250×200 mm lọt lòng · 3 lớp', inner: [350, 250, 200], outer: [356, 256, 206], tare_g: 200, max_load_g: 10000, price_vnd: 4500, ply: 3 },
  { code: 'CTN-010', name: 'Thùng carton 0201 · 500×400×200 mm lọt lòng · 5 lớp', inner: [500, 400, 200], outer: [506, 406, 206], tare_g: 260, max_load_g: 15000, price_vnd: 6000, ply: 5 },
  { code: 'CTN-011', name: 'Thùng carton 0201 · 500×400×350 mm lọt lòng · 5 lớp', inner: [500, 400, 350], outer: [506, 406, 356], tare_g: 380, max_load_g: 20000, price_vnd: 8000, ply: 5 },
  { code: 'CTN-012', name: 'Thùng carton 0201 · 180×180×110 mm lọt lòng · 3 lớp', inner: [180, 180, 110], outer: [186, 186, 116], tare_g: 70, max_load_g: 5000, price_vnd: 2300, ply: 3 }, // AOFP-347: thùng nhỏ/dài cho kiện đang < 70%
  { code: 'CTN-013', name: 'Thùng carton 0201 · 190×170×70 mm lọt lòng · 3 lớp', inner: [190, 170, 70], outer: [196, 176, 76], tare_g: 60, max_load_g: 5000, price_vnd: 2100, ply: 3 },
  { code: 'CTN-014', name: 'Thùng carton 0201 · 400×190×130 mm lọt lòng · 3 lớp', inner: [400, 190, 130], outer: [406, 196, 136], tare_g: 160, max_load_g: 10000, price_vnd: 3600, ply: 3 },
  { code: 'CTN-015', name: 'Thùng carton 0201 · 200×100×110 mm lọt lòng · 3 lớp', inner: [200, 100, 110], outer: [206, 106, 116], tare_g: 50, max_load_g: 5000, price_vnd: 2000, ply: 3 }, // AOFP-508: túi xách nhỏ / 1 món dẹt — CTN-012 chỉ lấp 30%
  ...extraCartons(EXTRA_INNER_MM, 16),
  ...extraCartons(EXTRA2_INNER_MM, 16 + EXTRA_INNER_MM.length),
  ...extraCartons(EXTRA3_INNER_MM, 16 + EXTRA_INNER_MM.length + EXTRA2_INNER_MM.length),
];

// Tự kiểm: mã và cỡ lòng không trùng (thêm cỡ mới mà trùng cỡ cũ thì dừng ngay).
if (new Set(SAMPLE_BOXES.map((b) => b.code)).size !== SAMPLE_BOXES.length) throw new Error('Trùng mã thùng.');
// Cỡ mới so cả khi xoay (bộ giải tự xoay hàng); CTN-008/009 cũ vốn là một cỡ xoay nên không xét.
const sizeKey = (inner: readonly number[]): string => [...inner].sort((x, y) => x - y).join('x');
for (const extra of SAMPLE_BOXES.slice(15))
  if (SAMPLE_BOXES.filter((b) => sizeKey(b.inner) === sizeKey(extra.inner)).length > 1)
    throw new Error(`Cỡ ${extra.code} trùng thùng khác.`);

/** Tồn nhập cho mỗi thùng mẫu mới tạo. */
const SAMPLE_STOCK = 50;

const CSV_HEADER =
  'code,name,inner_l_cm,inner_w_cm,inner_h_cm,outer_l_cm,outer_w_cm,outer_h_cm,tare_g,max_load_g,price_vnd';

function dims(values: readonly number[]): { length_mm: number; width_mm: number; height_mm: number } {
  const [length_mm = 0, width_mm = 0, height_mm = 0] = values;
  return { length_mm, width_mm, height_mm };
}

function parseCsv(path: string): {
  code: string;
  name: string;
  inner: number[];
  outer: number[];
  tare_g: number;
  max_load_g: number;
  price_vnd: number | null;
}[] {
  const lines = readFileSync(path, 'utf-8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const [header, ...rows] = lines;
  if (header?.replace(/\s/g, '') !== CSV_HEADER) {
    throw new Error(`Header CSV sai. Cần đúng: ${CSV_HEADER}`);
  }
  return rows.map((row, index) => {
    const cells = row.split(',').map((c) => c.trim());
    if (cells.length !== 11) throw new Error(`Dòng ${String(index + 2)} cần 11 cột, có ${String(cells.length)}.`);
    const num = (i: number): number => {
      const value = Number(cells[i]);
      if (!Number.isFinite(value) || value < 0) {
        throw new Error(`Dòng ${String(index + 2)} cột ${String(i + 1)} không phải số hợp lệ.`);
      }
      return value;
    };
    return {
      code: cells[0] ?? '',
      name: cells[1] ?? '',
      inner: [num(2), num(3), num(4)].map((cm) => Math.floor(cm * 10)),
      outer: [num(5), num(6), num(7)].map((cm) => Math.ceil(cm * 10)),
      tare_g: Math.round(num(8)),
      max_load_g: Math.round(num(9)),
      price_vnd: cells[10] === '' ? null : Math.round(num(10)),
    };
  });
}

async function run(): Promise<void> {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const csvPath = args.find((a) => !a.startsWith('--'));
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI.');
  await mongoose.connect(uri);
  const conn = mongoose.connection;
  // Model Nest (SchemaFactory) và model mongoose thuần khác kiểu sinh ra, cùng collection — ép kiểu như Nest inject.
  const boxModel = conn.model(PackagingMaterial.name, PackagingMaterialSchema) as unknown as Model<PackagingMaterialDocument>;
  const movementModel = conn.model(PackagingMovement.name, PackagingMovementSchema) as unknown as Model<PackagingMovementDocument>;
  const stockModel = conn.model(PackagingStock.name, PackagingStockSchema) as unknown as Model<PackagingStockDocument>;
  const ledger = new PackagingStockLedger(stockModel, boxModel, conn);
  const materials = new PackagingMaterialsService(boxModel, movementModel, conn, undefined, undefined, undefined, undefined, ledger);

  const cm = (mm: number): number => Math.round(mm) / 10;

  if (!csvPath) {
    const existing = new Set((await boxModel.find({ code: { $in: SAMPLE_BOXES.map((b) => b.code) } }).select('code').lean()).map((b) => b.code));
    const missing = SAMPLE_BOXES.filter((b) => !existing.has(b.code));
    console.log(`Đã có ${String(existing.size)}/${String(SAMPLE_BOXES.length)} thùng; sẽ tạo ${String(missing.length)}: ${missing.map((b) => b.code).join(', ') || '—'}.`);
    if (!apply) {
      console.log('Chạy thử — thêm --apply để ghi.');
      await mongoose.disconnect();
      return;
    }
    let created = 0;
    for (const box of missing) {
      const result = await boxModel.updateOne(
        { code: box.code },
        {
          $setOnInsert: {
            code: box.code,
            name: box.name,
            kind: 'box',
            inner: dims(box.inner),
            outer: dims(box.outer),
            length_cm: cm(box.outer[0] ?? 0),
            width_cm: cm(box.outer[1] ?? 0),
            height_cm: cm(box.outer[2] ?? 0),
            tare_g: box.tare_g,
            max_load_g: box.max_load_g,
            fefco_code: '0201',
            ply: 'ply' in box ? box.ply : null,
            unit_cost_vnd: box.price_vnd,
            qty_new: 0,
            qty_reused: 0,
            reorder_level: 10,
            is_sample: true,
            is_active: true,
          },
        },
        { upsert: true },
      );
      if (result.upsertedCount > 0) {
        // Thùng mẫu mới: nhập 50 thùng qua stock-in để có dòng sổ xuất/nhập.
        const doc = await boxModel.findOne({ code: box.code }).select('_id').lean();
        if (doc) await materials.stockInById(doc._id, SAMPLE_STOCK, null, 'Seed thùng mẫu');
      }
      created += result.upsertedCount;
    }
    console.log(`Seed thùng mẫu: tạo mới ${String(created)}/${String(SAMPLE_BOXES.length)} (mỗi thùng mới nhập ${String(SAMPLE_STOCK)}).`);
  } else {
    const boxes = parseCsv(csvPath);
    if (!apply) {
      console.log(`Chạy thử — ${String(boxes.length)} dòng CSV hợp lệ; thêm --apply để ghi.`);
      await mongoose.disconnect();
      return;
    }
    const result = await boxModel.bulkWrite(
      boxes.map((box) => ({
        updateOne: {
          filter: { code: box.code },
          update: {
            $set: {
              name: box.name,
              kind: 'box',
              inner: dims(box.inner),
              outer: dims(box.outer),
              length_cm: cm(box.outer[0] ?? 0),
              width_cm: cm(box.outer[1] ?? 0),
              height_cm: cm(box.outer[2] ?? 0),
              tare_g: box.tare_g,
              max_load_g: box.max_load_g,
              unit_cost_vnd: box.price_vnd ?? 0,
              is_sample: false,
              is_active: true,
            },
            $setOnInsert: { qty_new: 0, qty_reused: 0, reorder_level: 10 },
          },
          upsert: true,
        },
      })),
    );
    console.log(
      `Import ${String(boxes.length)} thùng: tạo ${String(result.upsertedCount)}, cập nhật ${String(result.modifiedCount)}.`,
    );
  }

  await mongoose.disconnect();
}

run().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
