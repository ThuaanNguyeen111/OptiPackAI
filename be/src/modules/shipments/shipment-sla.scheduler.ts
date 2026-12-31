import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ShipmentsService } from './shipments.service';
import { LostParcelsService } from './lost-parcels.service';
import { RedeliveryService } from './redelivery.service';

/** Mỗi 15 phút: gắn cờ + gửi thông báo các vận đơn quá hạn giao. */
@Injectable()
export class ShipmentSlaScheduler {
  private readonly logger = new Logger(ShipmentSlaScheduler.name);

  private answersRunning = false;

  constructor(
    private readonly shipmentsService: ShipmentsService,
    private readonly lostParcels: LostParcelsService,
    @Optional() private readonly redelivery?: RedeliveryService,
  ) {}

  /** Mỗi 15 phút: nhắc kiện nằm kho quá lâu chưa chọn cách xử lý, tạo nốt đơn mới còn dở. */
  @Cron('7-59/15 * * * *')
  async waitingParcels(): Promise<void> {
    try {
      const handled = await this.redelivery?.runPending();
      if (handled) this.logger.log(`Kiện giao thất bại: xử lý ${String(handled)} việc còn treo.`);
    } catch (error) {
      this.logger.error('Quét kiện chờ quyết định thất bại.', error);
    }
  }

  /** Mỗi 30 giây: khách vừa trả lời về kiện mất trên website → tạo đơn gửi lại hoặc khép phần đó. */
  @Cron('*/30 * * * * *')
  async lostParcelAnswers(): Promise<void> {
    if (this.answersRunning) return;
    this.answersRunning = true;
    try {
      await this.lostParcels.processAnswers();
    } catch (error) {
      this.logger.error('Nhận câu trả lời về kiện mất thất bại.', error);
    } finally {
      this.answersRunning = false;
    }
  }

  @Cron('*/15 * * * *')
  async run(): Promise<void> {
    try {
      const flagged = await this.shipmentsService.flagOverdueShipments();
      if (flagged > 0) this.logger.warn(`Gắn cờ quá hạn giao cho ${String(flagged)} vận đơn.`);
    } catch (error) {
      this.logger.error('Quét vận đơn quá hạn thất bại.', error);
    }
  }

  /** AOFP-771 — mỗi 15 phút: vận đơn qua ca mà hãng chưa lấy → hỏi lại hãng rồi mới báo. */
  @Cron('5-59/15 * * * *')
  async missedPickups(): Promise<void> {
    try {
      const flagged = await this.shipmentsService.flagMissedPickups();
      if (flagged > 0) this.logger.warn(`Quá ca lấy hàng: ${String(flagged)} vận đơn.`);
    } catch (error) {
      this.logger.error('Quét vận đơn quá ca lấy hàng thất bại.', error);
    }
  }

  /** AOFP-771 — mỗi 15 phút: kiện đã bàn giao quá 2 giờ mà hãng chưa báo đã lấy. */
  @Cron('10-59/15 * * * *')
  async unconfirmedHandovers(): Promise<void> {
    try {
      const flagged = await this.shipmentsService.flagUnconfirmedHandovers();
      if (flagged > 0) this.logger.warn(`Hãng chưa xác nhận đã lấy: ${String(flagged)} vận đơn.`);
    } catch (error) {
      this.logger.error('Quét bàn giao chưa được hãng xác nhận thất bại.', error);
    }
  }

  /** AOFP-324 — mỗi 30 phút: hỏi lại hãng các vận đơn chưa kết thúc, im lặng ≥ 6 giờ (mất webhook). */
  @Cron('*/30 * * * *')
  async syncStaleCarrier(): Promise<void> {
    try {
      const { synced, failed } = await this.shipmentsService.syncStaleCarrierShipments();
      if (synced + failed > 0) this.logger.log(`Đồng bộ hãng: ${String(synced)} vận đơn, ${String(failed)} lỗi.`);
    } catch (error) {
      this.logger.error('Đồng bộ vận đơn hãng thất bại.', error);
    }
  }
}
