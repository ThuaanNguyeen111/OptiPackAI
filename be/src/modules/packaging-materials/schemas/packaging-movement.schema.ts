import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { OCR_STATUSES, type OcrStatus } from '../../receipt-ocr/schemas/receipt-ocr-scan.schema';

export type MaterialCondition = 'new' | 'reused' | 'internal' | 'discarded';
export const MATERIAL_MOVEMENT_TYPES = ['purchase', 'consume', 'recover', 'internal_use', 'discard', 'waste', 'transfer_out', 'transfer_in'] as const;
export type MaterialMovementType = (typeof MATERIAL_MOVEMENT_TYPES)[number];

/** G4 — sổ cái vật liệu đóng gói (append-only). Nguồn cho số liệu tiết kiệm. */
@Schema({ collection: 'packaging_movements', timestamps: false })
export class PackagingMovement {
  @Prop({ required: true, index: true }) material_code!: string;
  @Prop({ type: String, enum: ['new', 'reused', 'internal', 'discarded'], required: true }) condition!: MaterialCondition;
  @Prop({ type: String, enum: MATERIAL_MOVEMENT_TYPES, required: true }) type!: MaterialMovementType;
  // true = nhân viên dùng đúng thùng gợi ý; false = dùng thùng khác; null = không áp dụng
  @Prop({ type: Boolean, default: null }) followed_recommendation!: boolean | null;
  @Prop({ type: Number, required: true }) delta!: number;
  // AOFP-373 — kho bị đổi tồn; null = dòng cũ trước khi tồn tách theo kho.
  @Prop({ type: SchemaTypes.ObjectId, default: null }) warehouse_id!: Types.ObjectId | null;
  @Prop({ type: Number, default: 0 }) saving_vnd!: number; // > 0 khi DÙNG hàng tái sử dụng thay hàng mới
  @Prop({ type: String, default: null }) ref_type!: string | null; // order_group | return_request
  @Prop({ type: String, default: null }) ref_id!: string | null;
  @Prop({ type: String, default: null }) note!: string | null;
  @Prop({ required: true }) actor_id!: string;
  // Gộp thi_dev (04/10/2026) — trừ tồn theo từng kiện của kế hoạch đóng gói.
  @Prop({ type: SchemaTypes.ObjectId, default: null }) packing_plan_id!: Types.ObjectId | null;
  @Prop({ type: Number, default: null }) parcel_no!: number | null;
  // Tồn dùng được (mới + tái sử dụng) TẠI KHO `warehouse_id` sau thao tác — cho màn sổ kho.
  @Prop({ type: Number, default: null }) balance_after!: number | null;
  // 11/11/2026 — chỉ dòng `purchase`: ảnh phiếu NCC + đối chiếu OCR. Dòng khác: [] / null.
  @Prop({ type: [String], default: [] }) document_photo_urls!: string[];
  @Prop({ type: String, default: null }) supplier!: string | null;
  // 07/12/2026 (10.6) — số phiếu NCC (gõ tay, không bắt buộc) + khoá NCC|số để chặn nhập 1 phiếu 2 lần
  @Prop({ type: String, default: null }) supplier_document_no!: string | null;
  @Prop({ type: String, default: null }) supplier_document_key!: string | null;
  @Prop({ type: String, enum: [...OCR_STATUSES, null], default: null }) ocr_status!: OcrStatus | null;
  @Prop({ type: SchemaTypes.ObjectId, default: null }) ocr_scan_id!: Types.ObjectId | null;
  @Prop({ type: String, default: null }) ocr_text!: string | null;
  @Prop({ type: Number, default: null }) ocr_quantity!: number | null;
  @Prop({ type: String, default: null }) mismatch_reason!: string | null;
  // 19/11/2026 (AOFP-311) — ảnh phiếu rất giống ảnh đã dùng (pHash ≤ 5 bit); không chặn, chỉ gắn cờ.
  @Prop({ type: Boolean, default: false }) photo_suspect!: boolean;
  @Prop({ type: Date, required: true }) created_at!: Date;
}
export type PackagingMovementDocument = HydratedDocument<PackagingMovement>;
export const PackagingMovementSchema = SchemaFactory.createForClass(PackagingMovement);
PackagingMovementSchema.index({ ref_type: 1, ref_id: 1, type: 1 });
PackagingMovementSchema.index({ material_code: 1, created_at: -1 });
// 07/12/2026 (10.6) — tra nhanh "phiếu NCC này đã nhập vật tư chưa" (chỉ dòng có số phiếu)
PackagingMovementSchema.index({ supplier_document_key: 1 }, { partialFilterExpression: { supplier_document_key: { $type: 'string' } } });
// 11/11/2026 — GET /packaging-materials/movements?ocr_status=mismatch
PackagingMovementSchema.index({ ocr_status: 1, created_at: -1 });
// 13/11/2026 — GET /history: cửa sổ created_at, sắp mới → cũ + đếm tổng.
PackagingMovementSchema.index({ created_at: -1 });
