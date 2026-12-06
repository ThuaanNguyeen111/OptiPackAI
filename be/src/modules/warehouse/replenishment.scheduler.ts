import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { WarehouseService } from './warehouse.service';

/**
 * 06/12/2026 — BỔ SUNG HÀNG: định kỳ tìm ô khu lấy hàng xuống ≤ mức tối thiểu mà khu dự trữ còn
 * cùng mã, báo Warehouse Staff (mỗi ô 1 lần tới khi tồn lên lại trên mức tối thiểu).
 */
@Injectable()
export class ReplenishmentScheduler {
  private readonly logger = new Logger(ReplenishmentScheduler.name);
  private isRunning = false;

  constructor(private readonly warehouseService: WarehouseService) {}

  @Cron('7 * * * *', { name: 'replenishment-check', timeZone: 'Asia/Ho_Chi_Minh' })
  async run(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      const notified = await this.warehouseService.notifyReplenishmentNeeded();
      if (notified > 0) this.logger.log(`Báo cần bổ sung ${String(notified)} ô lấy hàng.`);
    } catch (error: unknown) {
      this.logger.error(`Kiểm tra cần bổ sung thất bại: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.isRunning = false;
    }
  }
}
