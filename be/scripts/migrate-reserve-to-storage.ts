import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { WarehouseService } from '../src/modules/warehouse/warehouse.service';

/**
 * ===================================================================
 * CHẠY 1 LẦN — 10/12/2026: chuyển hàng ở các khu dự trữ CŨ (có dãy / kệ) sang KHU LƯU TRỮ (ngoài kệ).
 * ===================================================================
 * Mỗi dòng tồn > 0 ở ô khu dự trữ cũ được chuyển hết sang Khu lưu trữ của kho bằng "Chuyển ô"
 * (ghi sổ cái, lô giữ nguyên ngày nhập — FIFO không đổi). Xong thì tắt khu dự trữ cũ đã trống.
 * Dòng nào lỗi (VD mã vượt 500 ở Khu lưu trữ) thì giữ nguyên, khu đó không bị tắt.
 *
 * Mặc định CHẠY THỬ (chỉ liệt kê). Thêm --apply mới ghi:
 *   npx ts-node -r tsconfig-paths/register -r dotenv/config scripts/migrate-reserve-to-storage.ts
 *   npx ts-node -r tsconfig-paths/register -r dotenv/config scripts/migrate-reserve-to-storage.ts --apply
 * Chạy lại an toàn: dòng đã chuyển không còn ở khu cũ.
 * ===================================================================
 */
async function run(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const service = app.get(WarehouseService);
    const result = await service.migrateLegacyReserveToStorage(apply, 'system:migrate-storage');
    if (result.warehouses.length === 0) {
      console.log('Không có khu dự trữ cũ nào — không cần chuyển.');
      return;
    }
    for (const wh of result.warehouses) {
      console.log(`\nKho ${wh.warehouseCode}: ${String(wh.rows.length)} dòng tồn ở khu dự trữ cũ`);
      for (const r of wh.rows) {
        const state = !apply ? 'sẽ chuyển' : r.moved ? 'đã chuyển' : `LỖI: ${r.error ?? '?'}`;
        console.log(`  ${r.sku} · ô ${r.binCode} · ${String(r.quantity)} → ${state}`);
      }
      if (apply) console.log(`  Khu đã tắt: ${wh.zonesDeactivated.join(', ') || '(không)'}`);
    }
    if (!apply) console.log('\nChạy thử xong. Thêm --apply để chuyển thật.');
  } finally {
    await app.close();
  }
}

run().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
