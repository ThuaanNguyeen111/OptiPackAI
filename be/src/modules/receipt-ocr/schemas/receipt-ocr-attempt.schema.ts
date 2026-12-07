import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/** Lần thử thất bại chỉ dùng được trong 30 phút; giữ 1 ngày rồi tự xoá. */
export const RECEIPT_OCR_ATTEMPT_VALID_MS = 30 * 60 * 1000;
export const RECEIPT_OCR_ATTEMPT_TTL_SECONDS = 24 * 60 * 60;

/**
 * 07/12/2026 (10.4) — 1 lần bấm "Đọc phiếu" mà AI không đọc được (chưa cấu hình 503, lỗi 502, ảnh không phải phiếu 422).
 * Khi công tắc "bắt buộc thử đọc AI" bật, phiếu nhập không có scan được lưu nếu kèm mã lần thử này:
 * đúng NGƯỜI đã bấm đọc, đúng ẢNH đã đem đi đọc, trong 30 phút. Phiếu gắn cờ "Chưa đối chiếu AI".
 */
@Schema({ collection: 'receipt_ocr_attempts', timestamps: false })
export class ReceiptOcrAttempt {
  @Prop({ type: [String], required: true }) photo_urls!: string[];
  @Prop({ type: String, required: true }) created_by!: string;
  @Prop({ type: String, required: true }) error_code!: string;
  @Prop({ type: Date, required: true }) created_at!: Date;
}
export type ReceiptOcrAttemptDocument = HydratedDocument<ReceiptOcrAttempt>;
export const ReceiptOcrAttemptSchema = SchemaFactory.createForClass(ReceiptOcrAttempt);
ReceiptOcrAttemptSchema.index({ created_at: 1 }, { expireAfterSeconds: RECEIPT_OCR_ATTEMPT_TTL_SECONDS });
