import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ProofPhotosService } from './proof-photos.service';

/**
 * 05/12/2026 — Dọn ảnh phiếu NCC rác trên Cloudinary mỗi đêm (03:17 giờ VN): ảnh tải lên quá 7 ngày
 * mà chưa gắn phiếu nào. Gói Free của Cloudinary tính dung lượng lưu trữ vào hạn mức credit,
 * nên ảnh không dùng phải được xoá thay vì giữ mãi.
 * 06/12/2026 — dọn thêm ảnh minh chứng (optipack/proof) không gắn vào thao tác nào.
 */
@Injectable()
export class ReceiptPhotoCleanupScheduler {
  private readonly logger = new Logger(ReceiptPhotoCleanupScheduler.name);
  private isRunning = false;

  constructor(private readonly proofPhotos: ProofPhotosService) {}

  @Cron('17 3 * * *', { name: 'receipt-photo-cleanup', timeZone: 'Asia/Ho_Chi_Minh' })
  async run(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      const r = await this.proofPhotos.cleanupUnusedReceiptPhotos();
      if (r.checked > 0) {
        this.logger.log(`Dọn ảnh phiếu rác: xét ${String(r.checked)}, xoá ${String(r.deleted)}, còn được dùng ${String(r.skippedReferenced)}, lỗi ${String(r.failed)}.`);
      }
      const p = await this.proofPhotos.cleanupUnusedProofPhotos();
      if (p.checked > 0) {
        this.logger.log(`Dọn ảnh minh chứng rác: xét ${String(p.checked)}, xoá ${String(p.deleted)}, đang được dùng ${String(p.skippedReferenced)}, lỗi ${String(p.failed)}.`);
      }
    } catch (error: unknown) {
      this.logger.error(`Dọn ảnh phiếu rác thất bại: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.isRunning = false;
    }
  }
}
