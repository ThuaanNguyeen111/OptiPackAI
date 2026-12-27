import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export const RECONFIGURE_KINDS = ['box', 'order', 'move', 'parcel_count'] as const;
export type ReconfigureKind = (typeof RECONFIGURE_KINDS)[number];
/** pending = chờ Admin / chờ đủ ngưỡng · active = đang là luật · rejected = Admin bỏ. Hết hạn tính lúc đọc, không ghi. */
export const RECONFIGURE_PROPOSAL_STATUSES = ['pending', 'active', 'rejected'] as const;
export type ReconfigureProposalStatus = (typeof RECONFIGURE_PROPOSAL_STATUSES)[number];

/** Mã nhận dạng một cách sửa: trùng tuyệt đối, không dùng AI. VD `accessory+t_shirt|box|CTN-005>CTN-006`. */
export function reconfigureKey(typeKey: string, kind: ReconfigureKind, from: string, to: string): string {
  return `${typeKey}|${kind}|${from}>${to}`;
}

/**
 * AOFP-772 — packing_reconfigure_proposals: mỗi lần người đóng Lưu cấu hình lại, hệ thống TỰ ghi các thay đổi vào
 * đây (nhân viên không phải gửi đề xuất riêng). Mỗi cách sửa (`key`) đúng 1 document: sửa giống nhau thì cộng đếm
 * bằng `$inc` + upsert (unique index trên `key`), không đọc rồi ghi.
 * - `box` / `order`: đủ ngưỡng (số lần, số người, không ai sửa ngược) thì tự thành luật; Admin duyệt / tắt được.
 * - `move` / `parcel_count`: chỉ là ví dụ cho Admin xem, không bao giờ thành luật.
 */
@Schema({ collection: 'packing_reconfigure_proposals', timestamps: { createdAt: 'created_at', updatedAt: false } })
export class ReconfigureProposal {
  @Prop({ required: true }) key!: string;
  /** Tập MÃ loại sản phẩm của kiện, sắp xếp, nối '+' (cùng khoá với luật thùng và luật thứ tự). */
  @Prop({ required: true }) type_key!: string;
  @Prop({ type: [String], default: [] }) product_types!: string[];
  @Prop({ type: String, required: true, enum: RECONFIGURE_KINDS }) kind!: ReconfigureKind;
  /** box: mã thùng; order: dãy mã loại sản phẩm nối '>'; parcel_count: số kiện; move: rỗng. */
  @Prop({ type: String, default: '' }) from!: string;
  @Prop({ type: String, default: '' }) to!: string;

  @Prop({ type: Number, default: 0 }) count!: number;
  /** Những người đã sửa đúng cách này (`$addToSet`). */
  @Prop({ type: [SchemaTypes.ObjectId], default: [] }) users!: Types.ObjectId[];
  /** Số lần người khác sửa NGƯỢC lại (to → from). Khác 0 = chưa thống nhất. Về 0 mỗi lần luật được bật. */
  @Prop({ type: Number, default: 0 }) reverse_count!: number;
  @Prop({ type: [SchemaTypes.ObjectId], default: [] }) reverse_users!: Types.ObjectId[];

  @Prop({ type: String, default: 'pending', enum: RECONFIGURE_PROPOSAL_STATUSES }) status!: ReconfigureProposalStatus;
  /** true = tự bật khi đủ ngưỡng; false = Admin duyệt. Chỉ có nghĩa khi `status = active`. */
  @Prop({ type: Boolean, default: false }) auto_enabled!: boolean;
  @Prop({ type: Date, default: null }) enabled_at!: Date | null;
  @Prop({ type: SchemaTypes.ObjectId, default: null }) decided_by!: Types.ObjectId | null;
  @Prop({ type: Date, default: null }) decided_at!: Date | null;

  @Prop({ type: Date, required: true }) last_seen_at!: Date;
  @Prop({ type: String, default: null }) last_reason_code!: string | null;
  /** Nhóm đơn gần nhất có cách sửa này — để Admin mở xem ví dụ. */
  @Prop({ type: SchemaTypes.ObjectId, default: null }) last_group_id!: Types.ObjectId | null;
  created_at?: Date;
}

export type ReconfigureProposalDocument = HydratedDocument<ReconfigureProposal>;
export const ReconfigureProposalSchema = SchemaFactory.createForClass(ReconfigureProposal);
ReconfigureProposalSchema.index({ key: 1 }, { unique: true });
// Tìm luật đang bật theo tập loại sản phẩm; danh sách chờ của Admin (nhiều lần nhất trước).
ReconfigureProposalSchema.index({ type_key: 1, kind: 1, status: 1, enabled_at: -1 });
ReconfigureProposalSchema.index({ status: 1, count: -1 });
