import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { NotificationsModule } from '../notifications/notifications.module';
import { ProofPhotosModule } from '../proof-photos/proof-photos.module';
import { ReceiptOcrController } from './receipt-ocr.controller';
import { ReceiptOcrService } from './receipt-ocr.service';
import { ReceiptOcrScan, ReceiptOcrScanSchema } from './schemas/receipt-ocr-scan.schema';
import { PackagingMovement, PackagingMovementSchema } from '../packaging-materials/schemas/packaging-movement.schema';
import { ReceiptOcrAttempt, ReceiptOcrAttemptSchema } from './schemas/receipt-ocr-attempt.schema';
import { StockReceipt, StockReceiptSchema } from '../warehouse/schemas/stock-receipt.schema';

/** 11/11/2026 — OCR phiếu NCC, dùng chung cho phiếu nhập kho (warehouse) và mua vật liệu (packaging-materials). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ReceiptOcrScan.name, schema: ReceiptOcrScanSchema },
      { name: PackagingMovement.name, schema: PackagingMovementSchema }, // 07/12/2026 (10.6) — kiểm trùng số phiếu NCC vật tư
      { name: ReceiptOcrAttempt.name, schema: ReceiptOcrAttemptSchema }, // 07/12/2026 (10.4) — lần thử đọc thất bại
      { name: StockReceipt.name, schema: StockReceiptSchema }, // 11/12/2026 — trùng số phiếu lúc đọc ảnh
    ]),
    NotificationsModule,
    ProofPhotosModule,
  ],
  controllers: [ReceiptOcrController],
  providers: [ReceiptOcrService],
  exports: [ReceiptOcrService],
})
export class ReceiptOcrModule {}
