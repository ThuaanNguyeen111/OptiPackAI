import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { PROCEDURE_KINDS, PROCEDURE_REASONS, PROCEDURE_TEXT_MAX, type ProcedureKind, type ProcedureReason } from '../utils/procedure.util';

@Schema({ _id: false })
export class ProcedureStepDoc {
  @Prop({ required: true }) code!: string;
  /** Rỗng với khối `placements` (các bước đặt món do bộ giải sinh). */
  @Prop({ type: String, default: '', maxlength: PROCEDURE_TEXT_MAX }) text!: string;
  @Prop({ type: String, default: null, maxlength: PROCEDURE_TEXT_MAX }) tip!: string | null;
}
export const ProcedureStepSchema = SchemaFactory.createForClass(ProcedureStepDoc);

/**
 * AOFP-772 — packing_procedures: quy trình mẫu (bước thao tác) của Thùng và Túi niêm phong.
 * Cùng cách `packing_settings`: mỗi lần lưu = 1 document MỚI (version tăng theo từng loại), bản cũ tắt
 * `is_active`. Các bản cũ chính là lịch sử (ai sửa, lúc nào, lý do) nên không cần mảng lồng tăng mãi.
 * Chưa có document → dùng DEFAULT_PROCEDURES.
 *
 * Lưu theo từng kho: `warehouse_id: null` là quy trình dùng chung, kho nào chưa có bản riêng thì dùng bản này.
 */
@Schema({ collection: 'packing_procedures', timestamps: { createdAt: 'created_at', updatedAt: false } })
export class PackingProcedure {
  /** Kho áp dụng; null = dùng chung cho mọi kho chưa có quy trình riêng. */
  @Prop({ type: SchemaTypes.ObjectId, default: null }) warehouse_id!: Types.ObjectId | null;
  @Prop({ type: String, required: true, enum: PROCEDURE_KINDS }) kind!: ProcedureKind;
  @Prop({ type: Number, required: true, min: 1 }) version!: number;
  @Prop({ type: [ProcedureStepSchema], required: true }) steps!: ProcedureStepDoc[];
  @Prop({ type: String, required: true, enum: PROCEDURE_REASONS }) reason!: ProcedureReason;
  @Prop({ type: String, default: null, maxlength: 500 }) note!: string | null;
  /** Hoàn tác: bản này chép lại các bước của version nào. null = sửa thường. */
  @Prop({ type: Number, default: null }) reverted_from!: number | null;
  @Prop({ type: SchemaTypes.ObjectId, required: true }) updated_by!: Types.ObjectId;
  /** Tên người sửa lúc lưu — để báo "vừa được Lan sửa" và hiện lịch sử mà không phải tra users. */
  @Prop({ type: String, required: true }) updated_by_name!: string;
  @Prop({ type: Boolean, default: true }) is_active!: boolean;

  created_at?: Date;
}

export type PackingProcedureDocument = HydratedDocument<PackingProcedure>;
export const PackingProcedureSchema = SchemaFactory.createForClass(PackingProcedure);

// Mỗi version của một loại ở một kho chỉ 1 lần: hai người lưu cùng lúc → một người nhận 409 và tải lại.
PackingProcedureSchema.index({ warehouse_id: 1, kind: 1, version: 1 }, { unique: true });
PackingProcedureSchema.index({ warehouse_id: 1, kind: 1, is_active: 1 });
