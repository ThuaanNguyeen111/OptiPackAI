import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { WarehouseService } from '../src/modules/warehouse/warehouse.service';

/**
 * ===================================================================
 * CHẠY 1 LẦN — 12/12/2026: đưa các ô lấy hàng đang VƯỢT SỨC CHỨA về đúng sức chứa.
 * ===================================================================
 * Dữ liệu cũ (nhập thử 5.000 quần trước khi có luật ô lấy hàng ≤ 30 và phần dư vào Khu lưu trữ) làm vài ô có
 * tồn lớn hơn sức chứa, VD KB-D1-T02-T01-1: 5550 / 20.
 * Với mỗi ô như vậy: phần dư chuyển sang Khu lưu trữ (tối đa 500 / mã, giữ ngày nhập của lô); phần còn lại ghi giảm
 * tồn (sổ kho "adjust", lý do "Đếm lại", trừ lô cũ nhất trước), rồi tính lại giữ chỗ của nhóm đơn.
 *
 * Mặc định CHẠY THỬ (chỉ liệt kê). Tham số:
 *   --apply           ghi thật
 *   --write-off-only  không chuyển sang Khu lưu trữ, ghi giảm hết phần dư (hàng nhập thử không có thật)
 *
 *   npx ts-node -r tsconfig-paths/register -r dotenv/config scripts/fix-overfilled-pick-bins.ts
 *   npx ts-node -r tsconfig-paths/register -r dotenv/config scripts/fix-overfilled-pick-bins.ts --apply
 * Chạy lại an toàn: ô đã về đúng sức chứa không còn trong danh sách.
 * ===================================================================
 */
async function run(): Promise<void> {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => !['--apply', '--write-off-only'].includes(a));
  if (unknown.length > 0) throw new Error(`Tham số không hợp lệ: ${unknown.join(' ')}`);
  const apply = args.includes('--apply');
  const writeOffOnly = args.includes('--write-off-only');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const service = app.get(WarehouseService);
    const { rows } = await service.fixOverfilledPickBins(apply, 'system:fix-overfilled-bins', { writeOffOnly });
    if (rows.length === 0) {
      console.log('Không có ô lấy hàng nào vượt sức chứa.');
      return;
    }
    for (const r of rows) {
      const state = !apply ? 'sẽ chỉnh' : r.error ? `LỖI: ${r.error}` : 'đã chỉnh';
      console.log(
        `Kho ${r.warehouseCode} · ô ${r.binCode} · ${r.sku}: ${String(r.before)}/${String(r.capacity)} → ${String(r.after)}` +
          ` (Khu lưu trữ +${String(r.toStorage)}, ghi giảm ${String(r.writtenOff)}) — ${state}`,
      );
    }
    if (!apply) console.log('\nChạy thử xong. Thêm --apply để ghi thật.');
  } finally {
    await app.close();
  }
}

run().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
