import { NestFactory } from '@nestjs/core';
import { SchedulerRegistry } from '@nestjs/schedule';
import { AppModule } from '../src/app.module';
import { MarketplaceIntegrationService } from '../src/modules/marketplace-integration/marketplace-integration.service';
import { MarketplacePlatform } from '../src/modules/marketplace-integration/enums/platform.enum';
import { ProductMasterService } from '../src/modules/product-master/product-master.service';

/**
 * ===================================================================
 * 21/12/2026 — ẨN SKU SÀN ĐÃ XOÁ TRÊN LAZADA / TIKI (chạy tay)
 * ===================================================================
 * Lazada và Tiki xoá hẳn sản phẩm thì GetProducts không trả nữa, nên
 * OptiPack không biết để ẩn (AURELLE / Chợ Phiên vẫn trả `inactive` nên
 * tự ẩn). Script quét TOÀN BỘ catalog từng shop đang kết nối rồi liệt kê
 * SKU OptiPack còn hiện mà sàn không còn trả.
 *
 * Ẩn = `marketplace_status: 'inactive'` + `missing_on_marketplace_at` —
 * giống hệt cách SKU AURELLE xoá bị ẩn. KHÔNG xoá document: đơn cũ, lô,
 * sổ kho vẫn tra được; sàn trả lại SKU thì lần đồng bộ sau tự hiện lại.
 *
 * Chạy thử (chỉ đọc, mặc định):
 *   npx ts-node -r tsconfig-paths/register -r dotenv/config scripts/hide-deleted-marketplace-skus.ts
 * Ẩn thật:
 *   npx ts-node -r tsconfig-paths/register -r dotenv/config scripts/hide-deleted-marketplace-skus.ts --apply
 * Chỉ 1 sàn: thêm --platform=lazada hoặc --platform=tiki
 *
 * --apply gọi đúng hàm đồng bộ toàn bộ của cron 3h sáng (syncCatalogForShop
 * full): ghi lại catalog rồi ẩn SKU không còn. Có chốt an toàn: sàn trả 0
 * sản phẩm, hoặc số SKU sắp ẩn > 20 và > một nửa số SKU đang hiện của shop
 * thì không ẩn (coi như sàn trả thiếu bất thường).
 * ===================================================================
 */
const PLATFORMS = [MarketplacePlatform.LAZADA, MarketplacePlatform.TIKI] as const;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const known = new Set(['--apply']);
  const unknown = args.filter((a) => !known.has(a) && !a.startsWith('--platform='));
  if (unknown.length > 0) {
    console.error(`❌ Tham số lạ: ${unknown.join(' ')}. Chỉ nhận --apply và --platform=lazada|tiki.`);
    process.exit(1);
  }
  const apply = args.includes('--apply');
  const platformArg = args.find((a) => a.startsWith('--platform='))?.split('=')[1];
  const platforms = platformArg
    ? PLATFORMS.filter((p) => p === (platformArg as MarketplacePlatform))
    : [...PLATFORMS];
  if (platforms.length === 0) {
    console.error(`❌ --platform=${platformArg ?? ''} không hợp lệ (lazada hoặc tiki).`);
    process.exit(1);
  }

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  // Không để cron thật chạy chen vào lúc script đang quét.
  const registry = app.get(SchedulerRegistry);
  for (const job of registry.getCronJobs().values()) await job.stop();
  for (const name of registry.getIntervals()) registry.deleteInterval(name);
  for (const name of registry.getTimeouts()) registry.deleteTimeout(name);

  const integration = app.get(MarketplaceIntegrationService);
  const productMaster = app.get(ProductMasterService);
  console.log(apply ? '⚠️  CHẾ ĐỘ GHI (--apply)\n' : 'Chạy thử — chỉ đọc, không ghi gì.\n');

  let total = 0;
  for (const platform of platforms) {
    const shops = await integration.listConnectedShops(platform);
    for (const shop of shops) {
      try {
        const preview = await productMaster.previewMissingOnMarketplace(platform, shop.shop_id);
        console.log(
          `▶ ${platform} shop ${shop.shop_id}: sàn trả ${String(preview.products)} sản phẩm${preview.complete ? '' : ' (CHƯA quét hết — bỏ qua)'}; ${String(preview.missing.length)} SKU OptiPack còn hiện mà sàn không còn:`,
        );
        for (const row of preview.missing) {
          console.log(`    - ${row.seller_sku} (lần cuối thấy trên sàn: ${row.last_synced_at.toISOString()})`);
        }
        if (!preview.complete || preview.missing.length === 0) continue;
        total += preview.missing.length;
        if (apply) {
          const result = await productMaster.syncCatalogForShop(platform, shop.shop_id, { full: true });
          console.log(`    ✅ Đã đồng bộ toàn bộ và ẩn ${String(result.hiddenMissing ?? 0)} SKU.`);
        }
      } catch (err) {
        console.error(`    ❌ ${platform} shop ${shop.shop_id} lỗi: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  console.log(
    apply
      ? '\nXong.'
      : `\nTổng ${String(total)} SKU sẽ bị ẩn. Kiểm tra danh sách rồi chạy lại với --apply.`,
  );
  await app.close();
}

main().catch((err: unknown) => {
  console.error('❌ Script thất bại:', err);
  process.exit(1);
});
