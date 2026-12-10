import { readFileSync } from 'fs';
import { NestFactory } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AppModule } from '../src/app.module';
// Kho vật tư CHUNG (gộp main + thi_dev 04/10/2026) — thùng = kind 'box'.
import {
  PackagingMaterial,
  PackagingMaterialDocument,
} from '../src/modules/packaging-materials/schemas/packaging-material.schema';
import { PackagingBoxService } from '../src/modules/packaging/packaging-box.service';

/**
 * ===================================================================
 * Seed / import danh mục thùng carton (21/09/2026, Bước 0 engine 3D)
 * ===================================================================
 * 1) Không tham số — seed 3 thùng MẪU S/M/L (is_sample: true, số giả
 *    lập), mỗi thùng mới nhập 50 qua stock-in (có dòng sổ). Chỉ tạo nếu mã
 *    chưa tồn tại, không ghi đè thùng thật. CSV không nhập tồn — dùng
 *    POST /packaging/boxes/:id/stock-in (22/09/2026).
 *      npx ts-node scripts/seed-packaging-boxes.ts
 *
 * 2) Có file CSV — nhập/cập nhật thùng THẬT (is_sample: false). Đơn vị
 *    trong CSV là cm và g cho dễ đo; script đổi sang mm (lòng thùng làm
 *    tròn XUỐNG, ngoài thùng làm tròn LÊN — an toàn cho việc xếp).
 *      npx ts-node scripts/seed-packaging-boxes.ts ./boxes.csv
 *    Header bắt buộc (đúng thứ tự):
 *      code,name,inner_l_cm,inner_w_cm,inner_h_cm,outer_l_cm,outer_w_cm,outer_h_cm,tare_g,max_load_g,price_vnd
 * ===================================================================
 */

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
] as const;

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
  const csvPath = process.argv[2];
  const app = await NestFactory.createApplicationContext(AppModule);
  const boxModel = app.get<Model<PackagingMaterialDocument>>(getModelToken(PackagingMaterial.name));
  const boxService = app.get(PackagingBoxService);

  const cm = (mm: number): number => Math.round(mm) / 10;

  if (!csvPath) {
    let created = 0;
    for (const box of SAMPLE_BOXES) {
      const result = await boxModel.updateOne(
        { code: box.code },
        {
          $setOnInsert: {
            code: box.code,
            name: box.name,
            kind: 'box',
            inner: dims(box.inner),
            outer: dims(box.outer),
            length_cm: cm(box.outer[0]),
            width_cm: cm(box.outer[1]),
            height_cm: cm(box.outer[2]),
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
        if (doc) await boxService.stockIn(doc._id.toString(), SAMPLE_STOCK, null, 'Seed thùng mẫu');
      }
      created += result.upsertedCount;
    }
    console.log(`Seed thùng mẫu: tạo mới ${String(created)}/${String(SAMPLE_BOXES.length)} (mỗi thùng mới nhập ${String(SAMPLE_STOCK)}).`);
  } else {
    const boxes = parseCsv(csvPath);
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

  await app.close();
}

run().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
