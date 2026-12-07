import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { WarehouseService } from './warehouse.service';

/**
 * 07/12/2026 (10.4) — 18:00 giờ VN mỗi ngày: 1 thông báo tổng cho Store Owner về phiếu nhập hôm nay
 * chưa đối chiếu AI / số phiếu khác ảnh (thay cho mỗi phiếu 1 thông báo). Không có phiếu nào thì im lặng.
 */
@Injectable()
export class ReceiptReviewScheduler {
  private readonly logger = new Logger(ReceiptReviewScheduler.name);

  constructor(private readonly warehouseService: WarehouseService) {}

  @Cron('0 18 * * *', { name: 'receipt-review-summary', timeZone: 'Asia/Ho_Chi_Minh' })
  async run(): Promise<void> {
    try {
      const n = await this.warehouseService.notifyDailyReceiptReview();
      if (n > 0) this.logger.log(`Báo Store Owner ${String(n)} phiếu nhập nên xem lại hôm nay.`);
    } catch (error: unknown) {
      this.logger.error(`Tổng hợp phiếu nhập cần xem lại thất bại: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
