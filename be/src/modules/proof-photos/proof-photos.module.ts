import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ProofPhotosController } from './proof-photos.controller';
import { PhotoHandoffController } from './photo-handoff.controller';
import { PhotoHandoffService } from './photo-handoff.service';
import { ProofPhotosService } from './proof-photos.service';
import { ReceiptPhotoCleanupScheduler } from './receipt-photo-cleanup.scheduler';
import { ReceiptPhoto, ReceiptPhotoSchema } from './schemas/receipt-photo.schema';
import { ProofPhotoUpload, ProofPhotoUploadSchema } from './schemas/proof-photo-upload.schema';

/** 10/11/2026 — Ảnh bằng chứng lưu trên Cloudinary (BE_MOBILE_CHECKLIST mục 4). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ReceiptPhoto.name, schema: ReceiptPhotoSchema },
      { name: ProofPhotoUpload.name, schema: ProofPhotoUploadSchema }, // 06/12/2026 — dọn ảnh minh chứng rác
    ]),
  ],
  controllers: [ProofPhotosController, PhotoHandoffController],
  providers: [ProofPhotosService, PhotoHandoffService, ReceiptPhotoCleanupScheduler],
  exports: [ProofPhotosService],
})
export class ProofPhotosModule {}
