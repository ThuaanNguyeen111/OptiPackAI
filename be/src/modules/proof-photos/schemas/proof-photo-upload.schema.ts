import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/**
 * 06/12/2026 — Ảnh minh chứng (thư mục optipack/proof: niêm phong kiện, giao hàng, kiểm hàng hoàn, món lỗi)
 * đã tải lên. Ghi lúc tải để job dọn ảnh rác tìm được ảnh không gắn vào thao tác nào.
 * Ảnh đã được dùng thì bản ghi bị xoá ở lượt dọn đầu tiên (ảnh giữ nguyên trên Cloudinary).
 * Ảnh tải trước ngày này không có bản ghi nên không bị dọn.
 */
@Schema({ collection: 'proof_photo_uploads', versionKey: false })
export class ProofPhotoUpload {
  @Prop({ type: String, required: true }) url!: string;
  @Prop({ type: String, required: true }) public_id!: string;
  @Prop({ type: Date, required: true }) created_at!: Date;
}
export type ProofPhotoUploadDocument = HydratedDocument<ProofPhotoUpload>;
export const ProofPhotoUploadSchema = SchemaFactory.createForClass(ProofPhotoUpload);

ProofPhotoUploadSchema.index({ url: 1 }, { unique: true });
// Job dọn ảnh rác: cũ nhất trước.
ProofPhotoUploadSchema.index({ created_at: 1 });
