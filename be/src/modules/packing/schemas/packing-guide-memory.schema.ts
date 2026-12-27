import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * ===================================================================
 * Bộ nhớ của AI viết hướng dẫn đóng gói (05/11/2026)
 * ===================================================================
 * - `packing_guide_logs`: mỗi lần viết hướng dẫn 1 bản ghi — đúng system
 *   prompt, JSON dữ kiện đã gửi, phản hồi thô, model, lý do dùng câu mẫu.
 *   Trả lời "dữ liệu nào đã đưa cho AI". TTL 30 ngày (nhật ký, không phải
 *   dữ liệu nghiệp vụ — CLAUDE.md §4.2).
 * - `packing_guide_examples`: hướng dẫn AI được nhân viên đóng gói chấm
 *   "dễ làm theo" — "dataset" few-shot do chính kho tạo ra (không fine-tune).
 *   Chấm lại "khó hiểu" thì xoá khỏi bộ ví dụ. Số lượng gửi kèm có trần.
 * Payload lưu dạng CHUỖI JSON đúng như gửi đi (không lưu Object vô định hình).
 * ===================================================================
 */

export const GUIDE_LOG_TTL_SECONDS = 30 * 24 * 60 * 60;

@Schema({ collection: 'packing_guide_logs', timestamps: { createdAt: 'created_at', updatedAt: false } })
export class PackingGuideLog {
  @Prop({ type: SchemaTypes.ObjectId, required: true }) plan_id!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, required: true }) order_group_id!: Types.ObjectId;
  @Prop({ type: Number, required: true }) parcel_no!: number;
  @Prop({ type: String, required: true, enum: ['ai', 'template'] }) source!: 'ai' | 'template';
  @Prop({ type: String, default: null }) ai_model!: string | null;
  @Prop({ type: String, default: null }) fallback_reason!: string | null;
  @Prop({ required: true }) system_prompt!: string;
  @Prop({ required: true }) user_payload!: string;
  @Prop({ type: String, default: null }) raw_response!: string | null;
  @Prop({ type: Number, default: 0 }) examples_used!: number;
  /** Mã kiện (plan_id:parcel_no) của các ví dụ mẫu đã gửi kèm. */
  @Prop({ type: [String], default: [] }) example_refs!: string[];
  @Prop({ type: Number, default: 0 }) latency_ms!: number;
  created_at?: Date;
}
export type PackingGuideLogDocument = HydratedDocument<PackingGuideLog>;
export const PackingGuideLogSchema = SchemaFactory.createForClass(PackingGuideLog);
PackingGuideLogSchema.index({ plan_id: 1, parcel_no: 1, created_at: -1 });
PackingGuideLogSchema.index({ created_at: 1 }, { expireAfterSeconds: GUIDE_LOG_TTL_SECONDS });

@Schema({ _id: false })
export class GuideExampleStep {
  @Prop({ type: Number, required: true }) step!: number;
  @Prop({ required: true }) instruction!: string;
  @Prop({ type: String, default: '' }) tip!: string;
}
export const GuideExampleStepSchema = SchemaFactory.createForClass(GuideExampleStep);

@Schema({ collection: 'packing_guide_examples', timestamps: { createdAt: 'created_at', updatedAt: false } })
export class PackingGuideExample {
  @Prop({ type: SchemaTypes.ObjectId, required: true }) plan_id!: Types.ObjectId;
  @Prop({ type: Number, required: true }) parcel_no!: number;
  @Prop({ required: true }) box_code!: string;
  /** Loại sản phẩm trong kiện — chọn ví dụ gần giống kiện cần viết. */
  @Prop({ type: [String], default: [] }) product_types!: string[];
  @Prop({ type: Number, required: true }) step_count!: number;
  /** JSON {box, fill_ratio, materials, steps} đúng như đã gửi cho AI lúc viết. */
  @Prop({ required: true }) user_payload!: string;
  @Prop({ required: true }) summary!: string;
  @Prop({ type: [GuideExampleStepSchema], default: [] }) steps!: GuideExampleStep[];
  @Prop({ type: SchemaTypes.ObjectId, required: true }) rated_by!: Types.ObjectId;
  created_at?: Date;
}
export type PackingGuideExampleDocument = HydratedDocument<PackingGuideExample>;
export const PackingGuideExampleSchema = SchemaFactory.createForClass(PackingGuideExample);
PackingGuideExampleSchema.index({ plan_id: 1, parcel_no: 1 }, { unique: true });
PackingGuideExampleSchema.index({ step_count: 1, created_at: -1 });

/** Chủ đề góp ý (AOFP-489). `box_choice` (AOFP-490) = nhân viên có thùng hợp hơn — duyệt thì thành luật ưu tiên thùng. */
// `step_edit` (AOFP-772) = đề xuất sửa câu / thứ tự của các bước đặt món, gửi qua route riêng.
export const GUIDE_FEEDBACK_TOPICS = ['wrong_step', 'unclear', 'missing_step', 'too_long', 'box_choice', 'other', 'step_edit'] as const;
export type GuideFeedbackTopic = (typeof GUIDE_FEEDBACK_TOPICS)[number];
export const FEEDBACK_DECISIONS = ['approved', 'rejected'] as const;
export type FeedbackDecision = (typeof FEEDBACK_DECISIONS)[number];

/** Khoá so luật ưu tiên thùng: tập loại sản phẩm của kiện, sắp xếp, nối bằng '+'. */
export function productTypesKey(types: string[]): string {
  return [...new Set(types)].sort().join('+');
}

/**
 * Góp ý của nhân viên đóng gói về hướng dẫn AI (AOFP-489). Chỉ thêm, không sửa lời;
 * Admin/Chủ shop xem ở "Cài đặt đóng gói & AI" và đánh dấu đã xem. Lưu kèm bản chụp
 * hướng dẫn để vẫn đọc được khi kế hoạch bị thay hoặc nhật ký 30 ngày đã hết hạn.
 */
@Schema({ collection: 'packing_guide_feedback', timestamps: { createdAt: 'created_at', updatedAt: false } })
export class PackingGuideFeedback {
  @Prop({ type: SchemaTypes.ObjectId, required: true }) plan_id!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, required: true }) order_group_id!: Types.ObjectId;
  @Prop({ type: Number, required: true }) parcel_no!: number;
  @Prop({ type: String, required: true, enum: GUIDE_FEEDBACK_TOPICS }) topic!: GuideFeedbackTopic;
  @Prop({ type: String, required: true }) comment!: string;
  /** null = góp ý chọn thùng gửi khi kiện chưa có hướng dẫn (AOFP-490). */
  @Prop({ type: String, default: null, enum: ['ai', 'template', null] }) guide_source!: 'ai' | 'template' | null;
  @Prop({ type: String, default: null }) ai_model!: string | null;
  @Prop({ type: String, default: '' }) guide_summary!: string;
  @Prop({ type: Number, default: 0 }) step_count!: number;
  @Prop({ type: String, default: null }) box_code!: string | null;
  /** Hướng dẫn tại thời điểm góp ý, dạng chuỗi JSON [{step, instruction, tip}]. */
  @Prop({ type: String, default: '[]' }) steps_snapshot!: string;
  @Prop({ type: SchemaTypes.ObjectId, required: true }) submitted_by!: Types.ObjectId;
  @Prop({ type: String, default: '' }) submitted_by_email!: string;
  @Prop({ type: Date, default: null }) reviewed_at!: Date | null;
  @Prop({ type: SchemaTypes.ObjectId, default: null }) reviewed_by!: Types.ObjectId | null;
  /**
   * AOFP-490 — AI chỉ học từ góp ý Admin đã duyệt:
   * - chủ đề khác `box_choice`: `ai_note` được đưa vào prompt viết hướng dẫn cho kiện cùng loại sản phẩm;
   * - `box_choice`: thành luật "kiện gồm `product_types` thì thử `suggested_box_code` trước" (bật/tắt bằng `rule_active`).
   * Bản ghi AOFP-489 không có các trường này (đọc .lean() không điền mặc định) → khai báo optional; thiếu `decision` = chưa quyết định.
   */
  @Prop({ type: [String], default: [] }) product_types?: string[];
  @Prop({ type: String, default: '' }) type_key?: string;
  @Prop({ type: String, default: null }) suggested_box_code?: string | null;
  @Prop({ type: String, default: null, enum: [...FEEDBACK_DECISIONS, null] }) decision?: FeedbackDecision | null;
  @Prop({ type: String, default: null }) ai_note?: string | null;
  @Prop({ type: Boolean, default: false }) rule_active?: boolean;
  // ---- AOFP-772 — đề xuất bước đặt món (`step_edit`) và "+1"
  /** Góp ý gắn với bước đặt món nào (1..n); null = cả kiện. */
  @Prop({ type: Number, default: null }) step_no?: number | null;
  /** `step_edit`: chuỗi JSON [{step, sku, before: {instruction, tip}, after: {instruction, tip}}] (không dùng Mixed). */
  @Prop({ type: String, default: '[]' }) step_edits?: string;
  /** `step_edit`: thứ tự đặt món mới (mã món của chính kiện này); rỗng = không đổi thứ tự. */
  @Prop({ type: [String], default: [] }) order_item_keys?: string[];
  /** Thứ tự mới viết theo MÃ loại sản phẩm (bỏ lặp) để áp cho kiện khác cùng `type_key`; rỗng = không thành luật được. */
  @Prop({ type: [String], default: [] }) order_types?: string[];
  /** JSON dữ kiện đã gửi AI lúc viết hướng dẫn của kiện — cần để câu đã duyệt thành ví dụ mẫu; null = không còn nhật ký. */
  @Prop({ type: String, default: null }) facts_payload?: string | null;
  @Prop({ type: String, default: null }) reason_code?: string | null;
  /** Duyệt từng phần: các bước có câu được duyệt, và có duyệt thứ tự không. */
  @Prop({ type: [Number], default: [] }) approved_steps?: number[];
  @Prop({ type: Boolean, default: false }) order_approved?: boolean;
  /** Lý do Admin từ chối (bắt buộc với `step_edit`). */
  @Prop({ type: String, default: null }) decision_note?: string | null;
  /** "+1 Tôi cũng thấy vậy": mỗi người một lần (`$addToSet`). */
  @Prop({ type: [SchemaTypes.ObjectId], default: [] }) supporters?: Types.ObjectId[];
  created_at?: Date;
}
export type PackingGuideFeedbackDocument = HydratedDocument<PackingGuideFeedback>;
export const PackingGuideFeedbackSchema = SchemaFactory.createForClass(PackingGuideFeedback);
PackingGuideFeedbackSchema.index({ reviewed_at: 1, created_at: -1 });
PackingGuideFeedbackSchema.index({ plan_id: 1, parcel_no: 1, created_at: -1 });
// AOFP-490 — tìm luật ưu tiên thùng theo tập loại sản phẩm; lấy lưu ý đã duyệt mới nhất.
PackingGuideFeedbackSchema.index({ type_key: 1, topic: 1, rule_active: 1, reviewed_at: -1 });
PackingGuideFeedbackSchema.index({ decision: 1, topic: 1, reviewed_at: -1 });
// AOFP-772 — "Đề xuất của tôi"; góp ý đã có cho đúng bước + cùng tập loại sản phẩm (để +1).
PackingGuideFeedbackSchema.index({ submitted_by: 1, created_at: -1 });
PackingGuideFeedbackSchema.index({ type_key: 1, step_no: 1, created_at: -1 });
