import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { PAD_MATERIAL_TYPES, type PadMaterialType } from '../utils/bottom-pad.util';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  BoxDimensionsMm,
  BoxDimensionsMmSchema,
} from '../../packaging-materials/schemas/box-dimensions.schema';
import { SOLVE_PREFERENCES, type SolvePreference } from '../solver/types';

/**
 * ===================================================================
 * packing_plans — kế hoạch đóng gói của MỘT nhóm đơn (04/10/2026, đợt 3)
 * ===================================================================
 * Thay `packaging_recommendations` (1 bản ghi/đơn, field cấp trên phản chiếu
 * kiện 0). Giờ 1 kế hoạch/nhóm chứa mọi đơn và mọi kiện (`parcel_no` 1..N
 * trong cả nhóm). Mỗi đơn có nhãn chứng minh riêng (optimal_global /
 * optimal_in_model / heuristic). Khóa lạc quan dùng `version` TƯỜNG MINH
 * (tăng ở mọi thay đổi người dùng thấy được), không dùng `__v`.
 * Collection cũ được giữ nguyên làm lịch sử, không ai đọc nữa.
 * ===================================================================
 */

export const PACKING_PLAN_STATUSES = [
  'computing',
  'ready',
  'approved',
  // MỚI (05/10/2026) — đang đóng: đã bấm "Bắt đầu" hoặc đã quét/niêm phong ít nhất 1 kiện.
  'packing',
  'packed',
  'rejected',
  'failed',
  'superseded',
] as const;
export type PackingPlanStatus = (typeof PACKING_PLAN_STATUSES)[number];

/** Trạng thái còn GIỮ CHỖ thùng (soft reservation) — chưa đóng, chưa bỏ. */
export const RESERVING_PLAN_STATUSES: PackingPlanStatus[] = ['ready', 'approved', 'packing'];

/**
 * Trạng thái TỪNG KIỆN (05/10/2026):
 * - pending: chưa niêm phong (đang quét món).
 * - sealed: đã niêm phong + cân trong ngưỡng (hoặc đã được chấp nhận dù lệch).
 * - held: đã niêm phong nhưng cân lệch quá ngưỡng — chờ người KHÁC xem lại.
 * - to_unpack: đơn của kiện bị hủy sau khi bắt đầu đóng — phải tháo, trả hàng về kệ.
 * - voided: đã tháo xong — không còn là kiện để giao.
 * Bản ghi trước 05/10 không có trường này: kế hoạch `packed` coi mọi kiện là sealed.
 */
export const PARCEL_STATUSES = ['pending', 'sealed', 'held', 'to_unpack', 'voided'] as const;
export type ParcelStatus = (typeof PARCEL_STATUSES)[number];
/** Kiện KHÔNG còn đi giao (đã/đang tháo). */
export const INACTIVE_PARCEL_STATUSES: readonly ParcelStatus[] = ['to_unpack', 'voided'];

export const SCAN_METHODS = ['barcode', 'manual', 'bypass'] as const;
export type ScanMethod = (typeof SCAN_METHODS)[number];

export const PROOF_LABELS = ['optimal_global', 'optimal_in_model', 'heuristic'] as const;
export type PlanProofLabel = (typeof PROOF_LABELS)[number];

export const CP_SAT_STATES = ['pending', 'done', 'skipped', 'unavailable'] as const;
export type CpSatState = (typeof CP_SAT_STATES)[number];

@Schema({ _id: false })
export class PlanBox {
  @Prop({ required: true }) code!: string;
  @Prop({ required: true }) name!: string;
  /** AOFP-224 (31/10/2026) — 'mailer' = túi niêm phong (inner = outer = kích thước túi đã nhồi). */
  @Prop({ type: String, enum: ['box', 'mailer'], default: 'box' }) kind?: 'box' | 'mailer';
  @Prop({ type: BoxDimensionsMmSchema, required: true }) inner_mm!: BoxDimensionsMm;
  @Prop({ type: BoxDimensionsMmSchema, required: true }) outer_mm!: BoxDimensionsMm;
  @Prop({ type: Number, required: true }) tare_g!: number;
  @Prop({ type: Number, required: true }) max_load_g!: number;
  @Prop({ type: Number, default: null }) price_vnd!: number | null;
  /** (08/11/2026) Thùng cắt hạ: chiều cao lòng/ngoài GỐC; inner_mm/outer_mm là số sau cắt. null = không cắt (từ 22/12/2026 luôn null, ADR 0005). */
  @Prop({ type: Number, default: null }) cut_from_inner_height_mm?: number | null;
  @Prop({ type: Number, default: null }) cut_from_outer_height_mm?: number | null;
  /** ADR 0002 — sàn cắt hạ lúc tính; chỉ kế hoạch lưu trước 22/12/2026 có (ADR 0005 bỏ cắt hạ). */
  @Prop({ type: Number, default: null }) min_cut_height_mm?: number | null;
}
export const PlanBoxSchema = SchemaFactory.createForClass(PlanBox);

@Schema({ _id: false })
export class PlanPlacement {
  @Prop({ required: true }) item_key!: string;
  @Prop({ required: true }) sku!: string;
  @Prop({ type: Number, required: true }) step!: number;
  @Prop({ type: Number, required: true }) x!: number;
  @Prop({ type: Number, required: true }) y!: number;
  @Prop({ type: Number, required: true }) z!: number;
  @Prop({ type: Number, required: true }) dx!: number;
  @Prop({ type: Number, required: true }) dy!: number;
  @Prop({ type: Number, required: true }) dz!: number;
  @Prop({ required: true }) orientation!: string;
  @Prop({ type: Boolean, default: false }) folded!: boolean;
  /** (AOFP-345) 2 = gập tư; null = gập đôi khi folded (kế hoạch cũ). */
  @Prop({ type: Number, default: null }) fold_count?: number | null;
  /**
   * AOFP-224 (31/10/2026) — đơn sở hữu món này. Chỉ ghi ở kiện GỘP nhiều đơn
   * (PACKAGING_STANDARD §8); kiện 1 đơn để null (món thuộc `parcel.order_id`).
   */
  @Prop({ type: SchemaTypes.ObjectId, default: null }) order_id?: Types.ObjectId | null;
}
export const PlanPlacementSchema = SchemaFactory.createForClass(PlanPlacement);

@Schema({ _id: false })
export class PlanMaterial {
  @Prop({ required: true }) type!: string;
  @Prop({ type: String, default: null }) code!: string | null;
  @Prop({ required: true }) name!: string;
  @Prop({ required: true }) unit!: string;
  @Prop({ type: Number, required: true }) quantity!: number;
  @Prop({ type: Number, required: true }) weight_g!: number;
  @Prop({ type: Number, required: true }) cost_vnd!: number;
}
export const PlanMaterialSchema = SchemaFactory.createForClass(PlanMaterial);

/** Túi zip bọc món trong kiện, chụp giá lúc niêm phong để tính tiền bao bì. */
@Schema({ _id: false })
export class PlanZipBag {
  @Prop({ required: true }) code!: string;
  @Prop({ required: true }) name!: string;
  @Prop({ type: Number, required: true }) quantity!: number;
  @Prop({ type: Number, required: true }) cost_vnd!: number;
}
export const PlanZipBagSchema = SchemaFactory.createForClass(PlanZipBag);

/** (17/11/2026) Kiện đầy thấp vì danh mục thiếu cỡ: lòng thùng nhỏ nhất xếp vừa kiện. */
@Schema({ _id: false })
export class PlanFillHint {
  @Prop({ type: BoxDimensionsMmSchema, required: true }) suggest_inner_mm!: BoxDimensionsMm;
  @Prop({ type: Number, required: true }) suggest_fill!: number;
}
export const PlanFillHintSchema = SchemaFactory.createForClass(PlanFillHint);

@Schema({ _id: false })
export class PlanShortfall {
  @Prop({ required: true }) code!: string;
  @Prop({ type: Number, required: true }) missing!: number;
}
export const PlanShortfallSchema = SchemaFactory.createForClass(PlanShortfall);

@Schema({ _id: false })
export class PlanGuideStep {
  @Prop({ type: Number, required: true }) step!: number;
  @Prop({ required: true }) instruction!: string;
  @Prop({ type: String, default: null }) tip!: string | null;
}
export const PlanGuideStepSchema = SchemaFactory.createForClass(PlanGuideStep);

/** AOFP-772 — một bước thao tác của quy trình mẫu, chụp vào hướng dẫn của kiện lúc viết. `placements` = chỗ của khối bước đặt món. */
@Schema({ _id: false })
export class PlanProcedureStep {
  @Prop({ required: true }) code!: string;
  @Prop({ type: String, default: '' }) text!: string;
  @Prop({ type: String, default: null }) tip!: string | null;
}
export const PlanProcedureStepSchema = SchemaFactory.createForClass(PlanProcedureStep);

/** (05/11/2026) Nhân viên đóng gói chấm hướng dẫn — "dễ làm theo" thì thành ví dụ mẫu cho AI. */
@Schema({ _id: false })
export class PlanGuideRating {
  @Prop({ type: Boolean, required: true }) helpful!: boolean;
  @Prop({ type: String, default: null }) comment!: string | null;
  @Prop({ type: SchemaTypes.ObjectId, required: true }) by!: Types.ObjectId;
  @Prop({ type: Date, required: true }) at!: Date;
}
export const PlanGuideRatingSchema = SchemaFactory.createForClass(PlanGuideRating);

@Schema({ _id: false })
export class PlanGuide {
  @Prop({ type: String, required: true, enum: ['ai', 'template'] }) source!: 'ai' | 'template';
  @Prop({ type: String, default: null }) model!: string | null;
  @Prop({ type: String, default: null }) fallback_reason!: string | null;
  @Prop({ required: true }) summary!: string;
  @Prop({ type: [PlanGuideStepSchema], default: [] }) steps!: PlanGuideStep[];
  /** AOFP-772 — quy trình mẫu lúc viết hướng dẫn (kiện đang đóng giữ nguyên khi quy trình bị sửa). Hướng dẫn cũ không có. */
  @Prop({ type: [PlanProcedureStepSchema], default: undefined }) procedure?: PlanProcedureStep[];
  @Prop({ type: Date, required: true }) generated_at!: Date;
  /** (05/11/2026) Số ví dụ mẫu đã gửi kèm cho AI lúc viết. */
  @Prop({ type: Number, default: 0 }) examples_used?: number;
  @Prop({ type: PlanGuideRatingSchema, default: null }) rating?: PlanGuideRating | null;
}
export const PlanGuideSchema = SchemaFactory.createForClass(PlanGuide);

/** AOFP-772 — luật thứ tự đặt món (đề xuất đã duyệt) có áp cho kiện này không, không thì vì sao. */
@Schema({ _id: false })
export class PlanOrderRuleTrace {
  @Prop({ type: SchemaTypes.ObjectId, required: true }) feedback_id!: Types.ObjectId;
  @Prop({ type: Boolean, required: true }) applied!: boolean;
  /** Lý do không áp (VD món đỡ phải đặt trước); null khi đã áp. */
  @Prop({ type: String, default: null }) reason!: string | null;
}
export const PlanOrderRuleTraceSchema = SchemaFactory.createForClass(PlanOrderRuleTrace);

/** AOFP-881 — lớp lót đáy thùng người đóng yêu cầu khi cấu hình lại; toạ độ z của món tính từ mặt trên lớp lót. */
@Schema({ _id: false })
export class PlanBottomPad {
  @Prop({ type: String, required: true, enum: PAD_MATERIAL_TYPES }) material_type!: PadMaterialType;
  @Prop({ type: String, required: true }) code!: string;
  @Prop({ type: String, required: true }) name!: string;
  @Prop({ type: Number, required: true }) layers!: number;
  @Prop({ type: Number, required: true }) thickness_mm!: number;
  /** Phần đệm phía dưới của món dễ vỡ đặt đứng mà lớp lót làm thay (mm); kích thước các món đó trong `placements` đã bớt đúng số này. */
  @Prop({ type: Number, default: 0 }) cushion_credit_mm?: number;
}
export const PlanBottomPadSchema = SchemaFactory.createForClass(PlanBottomPad);

/** 1 lần quét món vào kiện. `bypass` = lối tắt POST pack (không quét thật). */
@Schema({ _id: false })
export class PlanScan {
  @Prop({ required: true }) item_key!: string;
  @Prop({ required: true }) sku!: string;
  @Prop({ type: String, required: true, enum: SCAN_METHODS }) method!: ScanMethod;
  @Prop({ type: SchemaTypes.ObjectId, default: null }) by!: Types.ObjectId | null;
  @Prop({ type: Date, required: true }) at!: Date;
  @Prop({ type: String, default: null }) client_event_id!: string | null;
}
export const PlanScanSchema = SchemaFactory.createForClass(PlanScan);

@Schema({ _id: false })
export class PlanWeighing {
  @Prop({ type: Number, required: true }) weight_kg!: number;
  @Prop({ type: String, required: true, enum: ['seal', 'reweigh'] }) kind!: 'seal' | 'reweigh';
  @Prop({ type: Boolean, required: true }) is_abnormal!: boolean;
  @Prop({ type: SchemaTypes.ObjectId, default: null }) by!: Types.ObjectId | null;
  @Prop({ type: Date, required: true }) at!: Date;
}
export const PlanWeighingSchema = SchemaFactory.createForClass(PlanWeighing);

@Schema({ _id: false })
export class PlanParcelReview {
  @Prop({ type: String, required: true, enum: ['accept', 'reweigh', 'reopen'] })
  action!: 'accept' | 'reweigh' | 'reopen';
  @Prop({ required: true }) reason!: string;
  @Prop({ type: String, default: null }) note!: string | null;
  @Prop({ type: SchemaTypes.ObjectId, required: true }) by!: Types.ObjectId;
  @Prop({ type: Date, required: true }) at!: Date;
}
export const PlanParcelReviewSchema = SchemaFactory.createForClass(PlanParcelReview);

@Schema({ _id: false })
export class PlanRecoveredMaterial {
  @Prop({ required: true }) code!: string;
  @Prop({ type: Number, required: true }) quantity!: number;
  @Prop({ type: String, required: true, enum: ['reused', 'discarded', 'unknown'] })
  outcome!: 'reused' | 'discarded' | 'unknown';
}
export const PlanRecoveredMaterialSchema = SchemaFactory.createForClass(PlanRecoveredMaterial);

@Schema({ _id: false })
export class PlanUnpack {
  /** Lý do phải tháo (đơn hủy...) — ghi lúc chuyển to_unpack. */
  @Prop({ required: true }) reason!: string;
  @Prop({ type: Date, required: true }) requested_at!: Date;
  @Prop({ type: String, default: null, enum: ['reusable', 'damaged', null] })
  box_condition!: 'reusable' | 'damaged' | null;
  @Prop({ type: Number, default: 0 }) units_restocked!: number;
  /** (05/10/2026) Thùng + vật tư chèn đã thu hồi/bỏ khi tháo. */
  @Prop({ type: [PlanRecoveredMaterialSchema], default: [] }) recovered_materials!: PlanRecoveredMaterial[];
  @Prop({ type: String, default: null }) note!: string | null;
  @Prop({ type: SchemaTypes.ObjectId, default: null }) by!: Types.ObjectId | null;
  @Prop({ type: Date, default: null }) done_at!: Date | null;
}
export const PlanUnpackSchema = SchemaFactory.createForClass(PlanUnpack);

/**
 * (21/10/2026) Nhân viên KHÔNG theo nguồn thùng hệ thống gợi ý (VD gợi ý thùng tái sử
 * dụng nhưng thùng ngoài kệ móp/bẩn → chọn thùng mới). Lý do vào báo cáo feedback.
 */
@Schema({ _id: false })
export class PlanBoxSourceOverride {
  @Prop({ type: String, required: true, enum: ['new', 'reused'] }) source!: 'new' | 'reused';
  /** Nguồn hệ thống gợi ý lúc đó. */
  @Prop({ type: String, required: true, enum: ['new', 'reused'] }) planned!: 'new' | 'reused';
  @Prop({ required: true }) reason!: string;
  @Prop({ type: String, default: null }) note!: string | null;
  @Prop({ type: SchemaTypes.ObjectId, required: true }) by!: Types.ObjectId;
  @Prop({ type: Date, required: true }) at!: Date;
}
export const PlanBoxSourceOverrideSchema = SchemaFactory.createForClass(PlanBoxSourceOverride);

/** (05/11/2026) Điểm con 0–10 của 1 thùng trong bảng so sánh (solver/box-comparison.ts). */
@Schema({ _id: false })
export class PlanBoxComparisonCriteria {
  @Prop({ type: Number, required: true }) billable!: number;
  @Prop({ type: Number, required: true }) packaging!: number;
  @Prop({ type: Number, required: true }) fill!: number;
  @Prop({ type: Number, required: true }) handling!: number;
}
export const PlanBoxComparisonCriteriaSchema = SchemaFactory.createForClass(PlanBoxComparisonCriteria);

/** (05/11/2026) Trọng số điểm tổng đã dùng — chụp lại để bảng tự giải thích được. */
@Schema({ _id: false })
export class PlanBoxComparisonWeights {
  @Prop({ type: Number, required: true }) billable!: number;
  @Prop({ type: Number, required: true }) packaging!: number;
  @Prop({ type: Number, required: true }) fill!: number;
  @Prop({ type: Number, required: true }) handling!: number;
}
export const PlanBoxComparisonWeightsSchema = SchemaFactory.createForClass(PlanBoxComparisonWeights);

/** (05/11/2026) 1 dòng bảng so sánh: 1 loại thùng đã thử cho đúng các món của kiện. */
@Schema({ _id: false })
export class PlanBoxComparisonRow {
  @Prop({ required: true }) box_code!: string;
  @Prop({ required: true }) box_name!: string;
  @Prop({ type: String, enum: ['box', 'mailer'], default: 'box' }) kind!: 'box' | 'mailer';
  @Prop({ type: Boolean, required: true }) is_chosen!: boolean;
  @Prop({ type: Boolean, required: true }) eligible!: boolean;
  /** (08/11/2026) Số thùng loại này cần; >1 = phải tách kiện; null = không xếp được / dữ liệu cũ. */
  @Prop({ type: Number, default: null }) parcels?: number | null;
  /** 1 = tốt nhất theo luật bậc của bộ giải; null = không dùng được. */
  @Prop({ type: Number, default: null }) rank!: number | null;
  @Prop({ type: Number, required: true }) score!: number;
  @Prop({ type: PlanBoxComparisonCriteriaSchema, default: null }) criteria!: PlanBoxComparisonCriteria | null;
  @Prop({ type: Number, default: null }) billable_weight_g!: number | null;
  @Prop({ type: Number, default: null }) packaging_cost_vnd!: number | null;
  @Prop({ type: Number, default: null }) fill_ratio!: number | null;
  /** (21/12/2026) Số kiện carton dưới 80% — bậc ngay sau số kiện; `cuts` chỉ có ở kế hoạch lưu trước 22/12/2026. */
  @Prop({ type: Number, default: null }) low_fill?: number | null;
  @Prop({ type: Number, default: null }) cuts?: number | null;
  @Prop({ type: Number, default: null }) folds!: number | null;
  @Prop({ type: Number, default: null }) estimated_weight_g!: number | null;
  @Prop({ type: Number, default: null }) available!: number | null;
  @Prop({ required: true }) verdict!: string;
  /** AOFP-348: vì sao xếp sau thùng ngay trên; null = hạng 1 / dữ liệu cũ. */
  @Prop({ type: String, default: null }) rank_reason!: string | null;
}
export const PlanBoxComparisonRowSchema = SchemaFactory.createForClass(PlanBoxComparisonRow);

/**
 * (05/11/2026) "Vì sao thùng này mà không phải thùng khác" — tính lúc bộ giải chạy
 * xong và mỗi lần chỉnh tay. Số dòng ≤ số loại thùng trong danh mục (có giới hạn).
 */
@Schema({ _id: false })
export class PlanBoxComparison {
  @Prop({ type: String, required: true, enum: SOLVE_PREFERENCES }) prefer!: SolvePreference;
  @Prop({ type: PlanBoxComparisonWeightsSchema, required: true }) weights!: PlanBoxComparisonWeights;
  @Prop({ type: [PlanBoxComparisonRowSchema], default: [] }) rows!: PlanBoxComparisonRow[];
  /** false = điểm tổng ngược thứ hạng ở ít nhất 1 cặp (điểm chỉ tham khảo). */
  @Prop({ type: Boolean, required: true }) scores_consistent!: boolean;
  @Prop({ required: true }) summary!: string;
  @Prop({ type: Date, required: true }) generated_at!: Date;
}
export const PlanBoxComparisonSchema = SchemaFactory.createForClass(PlanBoxComparison);

@Schema({ _id: false })
export class PlanParcel {
  /** Số kiện 1..N trong cả nhóm (đánh lại sau mỗi lần chỉnh tay). */
  @Prop({ type: Number, required: true }) parcel_no!: number;
  /** Đơn CHỦ của kiện: người nhận, vận đơn hãng, thứ tự kiện. Kiện gộp = đơn sớm nhất có hàng trong kiện. */
  @Prop({ type: SchemaTypes.ObjectId, required: true }) order_id!: Types.ObjectId;
  /**
   * AOFP-224 (31/10/2026) — mọi đơn có hàng trong kiện (gồm đơn chủ). Kiện gộp nhiều đơn
   * AURELLE cùng người nhận (PACKAGING_STANDARD §8). Rỗng = dữ liệu cũ, coi như [order_id];
   * đọc qua `orderIdsOf()`.
   */
  @Prop({ type: [SchemaTypes.ObjectId], default: [] }) order_ids?: Types.ObjectId[];
  /**
   * AOFP-224 — mã bài giải gộp (order_id đơn đầu bài, dạng chuỗi) khi kiện thuộc bài
   * nhiều đơn cùng người nhận; null = bài 1 đơn. Chuyển món chỉ được giữa 2 kiện cùng
   * đơn hoặc cùng `share_group` (cùng người nhận).
   */
  @Prop({ type: String, default: null }) share_group?: string | null;
  @Prop({ type: String, default: null }) platform_order_id!: string | null;
  @Prop({ type: PlanBoxSchema, required: true }) box!: PlanBox;
  @Prop({ type: [PlanPlacementSchema], default: [] }) placements!: PlanPlacement[];
  @Prop({ type: Number, required: true }) fill_ratio!: number;
  /** Chỉ bộ giải ghi; chỉnh tay (đổi thùng, chuyển món) dựng kiện mới nên gợi ý cũ tự mất. */
  @Prop({ type: PlanFillHintSchema, default: null }) fill_hint?: PlanFillHint | null;
  /** true = kiện nhập tay, không có tọa độ xếp thật (placements chỉ liệt kê món). */
  @Prop({ type: Boolean, default: false }) manual_layout!: boolean;
  /** AOFP-772 — vết luật thứ tự đặt món; không có = kiện không có luật nào khớp. */
  @Prop({ type: PlanOrderRuleTraceSchema, default: undefined }) order_rule?: PlanOrderRuleTrace;
  /** AOFP-881 — lớp lót đáy; null / không có = không lót. Chỉ luồng Cấu hình lại ghi; tính lại / đổi thùng / chuyển món thì bỏ. */
  @Prop({ type: PlanBottomPadSchema, default: null }) bottom_pad?: PlanBottomPad | null;
  @Prop({ type: Number, required: true }) items_weight_g!: number;
  /** Hàng + bì thùng + vật tư. */
  @Prop({ type: Number, required: true }) estimated_weight_g!: number;
  @Prop({ type: Number, required: true }) volumetric_weight_g!: number;
  @Prop({ type: [PlanMaterialSchema], default: [] }) materials!: PlanMaterial[];
  @Prop({ type: Number, default: 0 }) materials_weight_g!: number;
  @Prop({ type: Number, default: 0 }) materials_cost_vnd!: number;
  /** Kiện niêm phong trước khi có trường này thì trống: tiền bao bì của ngày cũ không đổi. */
  @Prop({ type: [PlanZipBagSchema], default: [] }) zip_bags?: PlanZipBag[];
  /** Cước ước tính khi đã báo giá vận chuyển (module shipping). */
  @Prop({ type: Number, default: null }) shipping_cost_vnd!: number | null;
  @Prop({ type: PlanGuideSchema, default: null }) guide!: PlanGuide | null;
  @Prop({ type: Number, default: null }) actual_weight_kg!: number | null;
  @Prop({ type: Boolean, default: false }) is_abnormal!: boolean;
  @Prop({ type: [PlanShortfallSchema], default: [] }) materials_shortfall!: PlanShortfall[];
  /** AOFP-881 — true = người đóng tự chọn vật tư của kiện khi cấu hình lại (không theo luật chọn vật tư). */
  @Prop({ type: Boolean, default: false }) materials_custom?: boolean;
  /** (05/11/2026) Bảng so sánh thùng; null = kiện nhập tay / dữ liệu trước 05/11 (tính lại ở lần chỉnh tay kế tiếp). */
  @Prop({ type: PlanBoxComparisonSchema, default: null }) box_comparison?: PlanBoxComparison | null;
  // ---- phiên đóng gói (05/10/2026) — mọi trường có mặc định, bản ghi cũ đọc được.
  @Prop({ type: String, default: 'pending', enum: PARCEL_STATUSES }) status!: ParcelStatus;
  /** Kiện có món dễ vỡ — luật "dễ vỡ chỉ dùng thùng mới" (packing_settings). */
  @Prop({ type: Boolean, default: false }) has_fragile!: boolean;
  @Prop({ type: [PlanScanSchema], default: [] }) scans!: PlanScan[];
  /** Thùng + vật tư của kiện ĐÃ trừ tồn (lúc niêm phong lần đầu) — mở ra đóng lại không trừ lần 2. */
  @Prop({ type: Boolean, default: false }) box_consumed!: boolean;
  /** (21/10/2026) Thùng THẬT đã lấy từ ngăn nào lúc trừ tồn (null = chưa trừ / dữ liệu cũ). */
  @Prop({ type: String, default: null, enum: ['new', 'reused', null] }) box_source_used!: 'new' | 'reused' | null;
  /** (21/10/2026) Nhân viên chọn khác gợi ý — null = theo gợi ý. */
  @Prop({ type: PlanBoxSourceOverrideSchema, default: null }) box_source_override!: PlanBoxSourceOverride | null;
  @Prop({ type: SchemaTypes.ObjectId, default: null }) sealed_by!: Types.ObjectId | null;
  @Prop({ type: Date, default: null }) sealed_at!: Date | null;
  /**
   * AOFP-474 — lần in phiếu đơn hàng gần nhất cho kiện (mỗi đơn có hàng trong kiện 1 tờ, đặt trên
   * hàng trước khi gập nắp). null = chưa in → chưa niêm phong được. Mở ra đóng lại giữ nguyên vì
   * phiếu vẫn nằm trong thùng; kiện dựng mới (tính lại, chỉnh tay) thì in lại.
   */
  @Prop({ type: Date, default: null }) slip_printed_at?: Date | null;
  @Prop({ type: SchemaTypes.ObjectId, default: null }) slip_printed_by?: Types.ObjectId | null;
  /** (13/11/2026) Ảnh bằng chứng lúc niêm phong (URL Cloudinary, tối đa 3). Chỉ để người xem — không AI chấm. */
  @Prop({ type: [String], default: undefined }) seal_photo_urls?: string[];
  @Prop({ type: [PlanWeighingSchema], default: [] }) weighings!: PlanWeighing[];
  @Prop({ type: [PlanParcelReviewSchema], default: [] }) reviews!: PlanParcelReview[];
  @Prop({ type: PlanUnpackSchema, default: null }) unpack!: PlanUnpack | null;
}
export const PlanParcelSchema = SchemaFactory.createForClass(PlanParcel);

@Schema({ _id: false })
export class PlanUnplaced {
  @Prop({ required: true }) item_key!: string;
  @Prop({ required: true }) code!: string;
  @Prop({ required: true }) reason!: string;
}
export const PlanUnplacedSchema = SchemaFactory.createForClass(PlanUnplaced);

/** Thùng kho đang thiếu so với phương án "giả định đủ tồn" (04/10/2026). */
@Schema({ _id: false })
export class PlanMissingBox {
  @Prop({ required: true }) box_code!: string;
  @Prop({ required: true }) box_name!: string;
  /** Số kiện dùng thùng này trong phương án giả định. */
  @Prop({ type: Number, required: true }) needed!: number;
  /** Số thùng còn trống lúc tính (đã trừ giữ chỗ của nhóm khác). */
  @Prop({ type: Number, required: true }) available!: number;
}
export const PlanMissingBoxSchema = SchemaFactory.createForClass(PlanMissingBox);

/**
 * Gợi ý kho thùng (04/10/2026): nếu kho đủ các thùng ở `missing` thì đơn sẽ
 * đóng được như dưới đây. Chụp LÚC TÍNH — đổi thùng/chuyển món không tính lại.
 */
@Schema({ _id: false })
export class PlanStockSuggestion {
  @Prop({ type: Number, required: true }) parcels!: number;
  @Prop({ type: Number, required: true }) packaging_cost_vnd!: number;
  @Prop({ type: Number, required: true }) avg_fill!: number;
  @Prop({ type: Number, required: true }) current_parcels!: number;
  @Prop({ type: Number, required: true }) current_avg_fill!: number;
  /** Tiền thùng + vật tư rẻ hơn so với phương án hiện tại (âm = đắt hơn nhưng ít kiện hơn). */
  @Prop({ type: Number, required: true }) saving_vnd!: number;
  @Prop({ type: [PlanMissingBoxSchema], default: [] }) missing!: PlanMissingBox[];
}
export const PlanStockSuggestionSchema = SchemaFactory.createForClass(PlanStockSuggestion);

/** AOFP-575 — số cách xếp đủ món theo số kiện. */
@Schema({ _id: false })
export class PlanSearchCount {
  @Prop({ type: Number, required: true }) parcels!: number;
  @Prop({ type: Number, required: true }) count!: number;
}
export const PlanSearchCountSchema = SchemaFactory.createForClass(PlanSearchCount);

/** AOFP-575 — vết bộ giải của 1 đơn (chỉ số đếm, kích thước cố định). Kế hoạch cũ: null. */
/** AOFP-597 — một món trong không gian tìm: số hướng xoay theo dạng nguyên / gập đôi / gập tư. */
@Schema({ _id: false })
export class PlanSearchSpaceUnit {
  @Prop({ type: String, required: true }) sku!: string;
  @Prop({ type: Number, required: true }) plain!: number;
  @Prop({ type: Number, required: true }) half!: number;
  @Prop({ type: Number, required: true }) quarter!: number;
}
export const PlanSearchSpaceUnitSchema = SchemaFactory.createForClass(PlanSearchSpaceUnit);

/** AOFP-597 — không gian vét cạn = units! × variants^units × boxes. */
@Schema({ _id: false })
export class PlanSearchSpace {
  @Prop({ type: Number, required: true }) units!: number;
  @Prop({ type: Number, required: true }) variants!: number;
  @Prop({ type: Number, required: true }) boxes!: number;
  /** Bản lưu trước khi có chi tiết từng món → vắng. */
  @Prop({ type: [PlanSearchSpaceUnitSchema], default: undefined }) per_unit?: PlanSearchSpaceUnit[];
  @Prop({ type: [String], default: undefined }) box_codes?: string[];
}
export const PlanSearchSpaceSchema = SchemaFactory.createForClass(PlanSearchSpace);

/** AOFP-597 — sau bậc `tier` còn `kept` cách ngang phương án tốt nhất. */
@Schema({ _id: false })
export class PlanSearchFunnelStep {
  @Prop({ type: String, required: true }) tier!: string;
  @Prop({ type: Number, required: true }) best!: number;
  @Prop({ type: Number, required: true }) kept!: number;
}
export const PlanSearchFunnelStepSchema = SchemaFactory.createForClass(PlanSearchFunnelStep);

@Schema({ _id: false })
export class PlanSearch {
  @Prop({ type: Number, required: true }) evaluations!: number;
  @Prop({ type: Number, required: true }) generations!: number;
  @Prop({ type: Number, default: null }) population_size!: number | null;
  @Prop({ type: Number, default: null }) best_at!: number | null;
  @Prop({ type: Number, required: true }) improvements!: number;
  /** Tối đa vài dòng (số kiện khác nhau mà bộ giải từng thử). */
  @Prop({ type: [PlanSearchCountSchema], default: [] }) by_parcels!: PlanSearchCount[];
  @Prop({ type: Number, required: true }) incomplete!: number;
  @Prop({ type: Number, required: true }) rejected_by_measure!: number;
  @Prop({ type: Number, required: true }) open_after_measure!: number;
  /** AOFP-597 — phễu loại dần theo tiêu chí; [] = kế hoạch cũ hoặc túi thắng (phễu là của phương án thùng). */
  @Prop({ type: [PlanSearchFunnelStepSchema], default: [] }) funnel?: PlanSearchFunnelStep[];
  @Prop({ type: Boolean, default: false }) polished?: boolean;
  /** AOFP-597 — cỡ không gian tìm; null = kế hoạch cũ. */
  @Prop({ type: PlanSearchSpaceSchema, default: null }) space?: PlanSearchSpace | null;
}
export const PlanSearchSchema = SchemaFactory.createForClass(PlanSearch);

/** AOFP-575 — CP-SAT kiểm 1 tổ hợp thùng. */
@Schema({ _id: false })
export class PlanCpSatCheck {
  @Prop({ type: [String], default: [] }) boxes!: string[];
  @Prop({ type: String, required: true, enum: ['feasible', 'infeasible', 'unknown'] }) status!: 'feasible' | 'infeasible' | 'unknown';
  @Prop({ type: Number, required: true }) wall_ms!: number;
}
export const PlanCpSatCheckSchema = SchemaFactory.createForClass(PlanCpSatCheck);

/** Giữ tối đa chừng này kết quả CP-SAT (theo thứ tự kiểm); tổng số ở cp_sat_checked. */
export const MAX_CP_SAT_CHECKS_STORED = 50;

@Schema({ _id: false })
export class PlanOrder {
  @Prop({ type: SchemaTypes.ObjectId, required: true }) order_id!: Types.ObjectId;
  @Prop({ type: String, default: null }) platform_order_id!: string | null;
  /**
   * 23/10/2026 — ảnh chụp tên người nhận lúc tính kế hoạch. Đơn gộp có thể chứa
   * nhiều người nhận khác tên (cùng SĐT + địa chỉ) — FE in tên lên từng kiện để
   * không dán nhầm. Kế hoạch cũ không có field → null.
   */
  @Prop({ type: String, default: null }) recipient_name?: string | null;
  /** ok = mọi món có kiện; partial/no_fit = còn món chưa xếp (phải xử lý trước khi duyệt). */
  /** canceled (05/10/2026) = đơn bị hủy sau khi đã bắt đầu đóng — kiện của đơn phải tháo. */
  @Prop({ type: String, required: true, enum: ['ok', 'partial', 'no_fit', 'canceled'] })
  status!: 'ok' | 'partial' | 'no_fit' | 'canceled';
  @Prop({ type: [PlanUnplacedSchema], default: [] }) unplaced!: PlanUnplaced[];
  @Prop({ type: String, required: true, enum: PROOF_LABELS }) proof!: PlanProofLabel;
  @Prop({ type: Number, default: 0 }) lower_bound_parcels!: number;
  @Prop({ type: [String], default: [] }) explanation!: string[];
  @Prop({ required: true }) strategy!: string;
  @Prop({ type: PlanSearchSchema, default: null }) search?: PlanSearch | null;
  @Prop({ type: [PlanCpSatCheckSchema], default: [] }) cp_sat_checks?: PlanCpSatCheck[];
  @Prop({ type: Number, default: 0 }) cp_sat_checked?: number;
  @Prop({ type: String, required: true, enum: CP_SAT_STATES }) cp_sat!: CpSatState;
  @Prop({ type: PlanStockSuggestionSchema, default: null }) stock_suggestion!: PlanStockSuggestion | null;
  /** Số kiện vượt `max_parcels_per_order` trong packing_settings — duyệt phải ghi lý do. */
  @Prop({ type: Boolean, default: false }) over_parcel_limit!: boolean;
}
export const PlanOrderSchema = SchemaFactory.createForClass(PlanOrder);

/** AOFP-352 — ảnh chụp hình đại diện (hộp trơn) lúc tính kế hoạch. */
@Schema({ _id: false })
export class PlanItemPrimitive {
  @Prop({ type: String, required: true }) shape!: string;
  @Prop({ type: String, required: true }) body_color!: string;
}
export const PlanItemPrimitiveSchema = SchemaFactory.createForClass(PlanItemPrimitive);

/** AOFP-352 — ảnh chụp mô hình 3D lúc tính kế hoạch: thay/ngừng dùng mô hình sau đó không đổi hình kế hoạch cũ. */
@Schema({ _id: false })
export class PlanItemModel {
  @Prop({ type: String, required: true }) id!: string;
  @Prop({ type: Number, required: true }) version!: number;
  @Prop({ type: String, required: true }) source!: string;
  @Prop({ type: String, required: true }) kind!: string;
  @Prop({ type: String, default: null }) url!: string | null;
  @Prop({ type: Boolean, default: false }) auto_fold!: boolean;
  @Prop({ type: PlanItemPrimitiveSchema, default: null }) primitive!: PlanItemPrimitive | null;
}
export const PlanItemModelSchema = SchemaFactory.createForClass(PlanItemModel);

@Schema({ _id: false })
export class PlanItemProfile {
  @Prop({ required: true }) sku!: string;
  @Prop({ type: String, default: null }) product_category!: string | null;
  @Prop({ type: String, default: null }) zip_bag_code!: string | null;
  @Prop({ type: Boolean, default: false }) zip_bag_folded!: boolean;
  /** AOFP-763 — giá 1 túi zip lúc tính kế hoạch, để kiện chưa niêm phong đã tính được tiền túi. null = kế hoạch cũ hoặc túi chưa nhập giá. */
  @Prop({ type: Number, default: null }) zip_bag_price_vnd?: number | null;
  /** AOFP-763 — hàng có hộp hãng: hướng dẫn nhắc giữ hộp hãng, xốp góc, băng keo chống bóc. */
  @Prop({ type: Boolean, default: false }) has_brand_box?: boolean;
  /** AOFP-763 — % ép của hàng mềm (null = không ép) và cờ cạnh sắc: hướng dẫn nhắc ép món / bọc cạnh sắc. */
  @Prop({ type: Number, default: null }) compressible_pct?: number | null;
  @Prop({ type: Boolean, default: false }) has_sharp_edges?: boolean;
  /** AOFP-352 — null ở kế hoạch tính trước khi có thư viện mô hình (FE rơi về bảng theo loại). */
  @Prop({ type: PlanItemModelSchema, default: null }) model!: PlanItemModel | null;
}
export const PlanItemProfileSchema = SchemaFactory.createForClass(PlanItemProfile);

@Schema({ _id: false })
export class PlanAdjustment {
  @Prop({
    type: String,
    required: true,
    // `manual_pack` chỉ còn ở dữ liệu cũ (AOFP-772 gỡ Đóng thủ công); `reconfigure` = cấu hình lại kế hoạch.
    enum: ['change_box', 'move_item', 'manual_pack', 'change_box_in_session', 'unseal', 'back_to_picking', 'reconfigure'],
  })
  kind!: 'change_box' | 'move_item' | 'manual_pack' | 'change_box_in_session' | 'unseal' | 'back_to_picking' | 'reconfigure';
  /** (08/10/2026) Chỉ có ở change_box_in_session: thùng cũ chưa dùng hay đã hỏng (ghi hao hụt). */
  @Prop({ type: String, default: null, enum: ['unused', 'damaged', null] }) old_box_outcome?: 'unused' | 'damaged' | null;
  @Prop({ type: Number, default: 0 }) waste_cost_vnd?: number;
  @Prop({ required: true }) detail!: string;
  @Prop({ required: true }) reason!: string;
  /** (08/10/2026) SKU và thùng bị chạm — để báo cáo feedback gom theo SKU/thùng. */
  @Prop({ type: [String], default: [] }) skus!: string[];
  @Prop({ type: [String], default: [] }) box_codes!: string[];
  @Prop({ type: String, default: null }) note!: string | null;
  @Prop({ type: SchemaTypes.ObjectId, required: true }) by!: Types.ObjectId;
  @Prop({ type: Date, required: true }) at!: Date;
}
export const PlanAdjustmentSchema = SchemaFactory.createForClass(PlanAdjustment);

/** AOFP-772 — một thay đổi của lần cấu hình lại (đổi thùng, chuyển món, thêm / bớt kiện). */
@Schema({ _id: false })
export class PlanEditChange {
  @Prop({ type: String, required: true, enum: ['box', 'move', 'parcel_count', 'order'] }) kind!: 'box' | 'move' | 'parcel_count' | 'order';
  @Prop({ type: String, default: '' }) from!: string;
  @Prop({ type: String, default: '' }) to!: string;
  @Prop({ type: [String], default: [] }) skus!: string[];
  @Prop({ required: true }) detail!: string;
}
export const PlanEditChangeSchema = SchemaFactory.createForClass(PlanEditChange);

/** AOFP-772 — tổng vật tư của một bản kế hoạch (xem `planTotalsOf`). */
@Schema({ _id: false })
export class PlanTotalsDoc {
  @Prop({ type: Number, required: true }) parcels!: number;
  @Prop({ type: Number, required: true }) packaging_cost_vnd!: number;
  @Prop({ type: Number, required: true }) box_cost_vnd!: number;
  @Prop({ type: Number, required: true }) materials_cost_vnd!: number;
  @Prop({ type: Number, required: true }) zip_bags!: number;
  @Prop({ type: Number, required: true }) estimated_weight_g!: number;
  @Prop({ type: Number, default: null }) avg_fill_ratio!: number | null;
}
export const PlanTotalsSchema = SchemaFactory.createForClass(PlanTotalsDoc);

/** AOFP-772 — vật tư chênh lệch: bản bộ giải tính (`before`) so với bản người đóng cấu hình lại (`after`). */
@Schema({ _id: false })
export class PlanMaterialsDelta {
  @Prop({ type: PlanTotalsSchema, required: true }) before!: PlanTotalsDoc;
  @Prop({ type: PlanTotalsSchema, required: true }) after!: PlanTotalsDoc;
}
export const PlanMaterialsDeltaSchema = SchemaFactory.createForClass(PlanMaterialsDelta);

/** Sự cố báo lúc đóng (05/10/2026). */
@Schema({ _id: false })
export class PlanIssue {
  @Prop({ type: Number, required: true }) parcel_no!: number;
  @Prop({ required: true }) item_key!: string;
  @Prop({ required: true }) sku!: string;
  @Prop({ type: String, required: true, enum: ['damaged', 'missing', 'wrong_item'] })
  issue!: 'damaged' | 'missing' | 'wrong_item';
  @Prop({ type: String, required: true, enum: ['replaced', 'back_to_picking'] })
  resolution!: 'replaced' | 'back_to_picking';
  @Prop({ type: String, default: null }) note!: string | null;
  @Prop({ type: SchemaTypes.ObjectId, required: true }) by!: Types.ObjectId;
  @Prop({ type: Date, required: true }) at!: Date;
  /** 10/11/2026 — ảnh món lỗi (URL Cloudinary). Sự cố cũ không có field này. */
  @Prop({ type: [String], default: undefined }) photo_urls?: string[];
}
export const PlanIssueSchema = SchemaFactory.createForClass(PlanIssue);

/** Nhật ký thao tác phiên đóng gói không thuộc kiện/sự cố riêng (05/10/2026). */
@Schema({ _id: false })
export class PlanActivity {
  @Prop({ type: String, required: true, enum: ['start', 'unscan', 'assign', 'finish', 'unseal', 'undo_approve', 'box_source', 'confirm_all'] })
  kind!: 'start' | 'unscan' | 'assign' | 'finish' | 'unseal' | 'undo_approve' | 'box_source' | 'confirm_all';
  @Prop({ type: Number, default: null }) parcel_no!: number | null;
  @Prop({ required: true }) detail!: string;
  @Prop({ type: String, default: null }) reason!: string | null;
  @Prop({ type: SchemaTypes.ObjectId, default: null }) by!: Types.ObjectId | null;
  @Prop({ type: Date, required: true }) at!: Date;
  /** (13/11/2026) unseal/reopen: ảnh niêm phong của lần trước — hoàn tác không làm mất bằng chứng. */
  @Prop({ type: [String], default: undefined }) photo_urls?: string[];
}
export const PlanActivitySchema = SchemaFactory.createForClass(PlanActivity);

@Schema({ _id: false })
export class PlanSolverOptions {
  @Prop({ type: [String], default: [] }) exclude_box_codes!: string[];
  @Prop({ type: String, required: true, enum: SOLVE_PREFERENCES })
  prefer!: SolvePreference;
  /** Đệm hàng dễ vỡ (mm) dùng lúc tính — mọi lần dựng lại món của kế hoạch PHẢI dùng đúng số này. */
  @Prop({ type: Number, default: 5 }) fragile_cushion_mm!: number;
}
export const PlanSolverOptionsSchema = SchemaFactory.createForClass(PlanSolverOptions);

/** (05/11/2026) Dấu vân tay 1 thùng / túi / vật tư đã dùng lúc tính (utils/catalog-snapshot.util.ts). */
@Schema({ _id: false })
export class PlanCatalogEntry {
  @Prop({ required: true }) code!: string;
  @Prop({ required: true }) name!: string;
  @Prop({ required: true }) fingerprint!: string;
}
export const PlanCatalogEntrySchema = SchemaFactory.createForClass(PlanCatalogEntry);

/** (05/11/2026) Ảnh chụp danh mục đầu vào của bộ giải — so với hiện tại để báo kế hoạch cũ. */
@Schema({ _id: false })
export class PlanCatalogSnapshot {
  @Prop({ type: [PlanCatalogEntrySchema], default: [] }) boxes!: PlanCatalogEntry[];
  @Prop({ type: [PlanCatalogEntrySchema], default: [] }) mailers!: PlanCatalogEntry[];
  @Prop({ type: [PlanCatalogEntrySchema], default: [] }) materials!: PlanCatalogEntry[];
  @Prop({ type: Number, default: null }) material_rules_version!: number | null;
  @Prop({ type: Number, required: true }) volumetric_divisor!: number;
  @Prop({ type: Number, required: true }) billing_step_g!: number;
}
export const PlanCatalogSnapshotSchema = SchemaFactory.createForClass(PlanCatalogSnapshot);

@Schema({ _id: false })
export class PlanSolver {
  @Prop({ required: true }) engine_version!: string;
  @Prop({ type: Number, default: 0 }) computation_ms!: number;
  @Prop({ type: PlanSolverOptionsSchema, required: true }) options!: PlanSolverOptions;
  /** (05/11/2026) Danh mục đã dùng lúc tính; null = kế hoạch trước 05/11 (không so được). */
  @Prop({ type: PlanCatalogSnapshotSchema, default: null }) inputs?: PlanCatalogSnapshot | null;
}
export const PlanSolverSchema = SchemaFactory.createForClass(PlanSolver);

@Schema({
  collection: 'packing_plans',
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class PackingPlan {
  @Prop({ type: SchemaTypes.ObjectId, required: true, ref: 'OrderGroup' })
  order_group_id!: Types.ObjectId;

  /** Lần tính thứ mấy của nhóm này (1, 2, …) — để đối chiếu lịch sử. */
  @Prop({ type: Number, required: true, min: 1 }) revision!: number;

  /** Khóa lạc quan: tăng ở mọi thay đổi người dùng thấy được. */
  @Prop({ type: Number, default: 1 }) version!: number;

  @Prop({ type: Boolean, default: true }) is_active!: boolean;

  @Prop({ type: String, required: true, enum: PACKING_PLAN_STATUSES }) status!: PackingPlanStatus;

  @Prop({ type: String, default: null }) failure_reason!: string | null;

  @Prop({ type: [PlanOrderSchema], default: [] }) orders!: PlanOrder[];

  @Prop({ type: [PlanParcelSchema], default: [] }) parcels!: PlanParcel[];

  @Prop({ type: [PlanItemProfileSchema], default: [] }) item_profiles!: PlanItemProfile[];

  @Prop({ type: [PlanAdjustmentSchema], default: [] }) adjustments!: PlanAdjustment[];

  @Prop({ type: PlanSolverSchema, required: true }) solver!: PlanSolver;

  @Prop({ type: SchemaTypes.ObjectId, default: null }) approved_by!: Types.ObjectId | null;
  @Prop({ type: Date, default: null }) approved_at!: Date | null;
  @Prop({ type: SchemaTypes.ObjectId, default: null }) rejected_by!: Types.ObjectId | null;
  // 19/11/2026 (AOFP-322) — tên người từ chối lúc từ chối, để thẻ "Kế hoạch đã bị từ chối" hiện "bởi <người>".
  @Prop({ type: String, default: null }) rejected_by_name!: string | null;
  @Prop({ type: Date, default: null }) rejected_at!: Date | null;
  @Prop({ type: String, default: null }) rejection_reason!: string | null;
  // ---- từ chối có kiểm soát (08/10/2026)
  @Prop({ type: String, default: null }) rejection_reason_code!: string | null;
  @Prop({ type: SchemaTypes.ObjectId, default: null }) rejection_owner_id!: Types.ObjectId | null;
  @Prop({ type: Date, default: null }) rejection_due_at!: Date | null;
  /** Cách đã xử lý: tính lại / đóng thủ công / trả về lấy hàng. null = chưa xử lý. */
  @Prop({ type: String, default: null, enum: ['recompute', 'manual', 'back_to_picking', null] })
  rejection_resolution!: 'recompute' | 'manual' | 'back_to_picking' | null;
  @Prop({ type: Date, default: null }) rejection_resolved_at!: Date | null;
  /** Đã nhắc quá hạn xử lý (chỉ nhắc 1 lần). */
  @Prop({ type: Date, default: null }) rejection_overdue_notified_at!: Date | null;
  /** solver = bộ giải tính ra; edited = người đóng cấu hình lại (AOFP-772); manual = đóng thủ công sau từ chối (chỉ còn ở dữ liệu cũ). */
  @Prop({ type: String, default: 'solver', enum: ['solver', 'manual', 'edited'] }) source!: 'solver' | 'manual' | 'edited';
  // ---- AOFP-772 cấu hình lại kế hoạch (chỉ có khi source = edited)
  /** Kế hoạch gốc của bộ giải mà bản này sửa từ đó (sửa nhiều lần vẫn trỏ về bản gốc). */
  @Prop({ type: SchemaTypes.ObjectId, default: null }) edited_from_plan_id?: Types.ObjectId | null;
  @Prop({ type: String, default: null }) edit_reason_code?: string | null;
  @Prop({ type: String, default: null }) edit_note?: string | null;
  @Prop({ type: [PlanEditChangeSchema], default: undefined }) edit_changes?: PlanEditChange[];
  /** null khi bản gốc không có kiện nào để so (kế hoạch tính lỗi). */
  @Prop({ type: PlanMaterialsDeltaSchema, default: null }) materials_delta?: PlanMaterialsDelta | null;
  @Prop({ type: SchemaTypes.ObjectId, default: null }) packed_by!: Types.ObjectId | null;
  @Prop({ type: Date, default: null }) packed_at!: Date | null;

  // ---- phiên đóng gói, phân công, sự cố (05/10/2026)
  @Prop({ type: String, default: null }) approve_override_reason!: string | null;
  @Prop({ type: SchemaTypes.ObjectId, default: null }) assigned_packer_id!: Types.ObjectId | null;
  @Prop({ type: Date, default: null }) assigned_packer_at!: Date | null;
  /** 22/10/2026 — tên người đóng lúc giao việc (bản lưu sẵn để màn hình hiện tên, không tra lại). */
  @Prop({ type: String, default: null }) assigned_packer_name!: string | null;
  @Prop({ type: SchemaTypes.ObjectId, default: null }) packing_started_by!: Types.ObjectId | null;
  @Prop({ type: Date, default: null }) packing_started_at!: Date | null;
  /** scan = mọi kiện quét kiểm; quick = có kiện đi lối tắt POST pack (không quét). */
  @Prop({ type: String, default: null, enum: ['scan', 'quick', null] }) pack_mode!: 'scan' | 'quick' | null;
  @Prop({ type: [PlanIssueSchema], default: [] }) issues!: PlanIssue[];
  @Prop({ type: [PlanActivitySchema], default: [] }) activity!: PlanActivity[];

  created_at?: Date;
  updated_at?: Date;
}

export type PackingPlanDocument = HydratedDocument<PackingPlan>;
export const PackingPlanSchema = SchemaFactory.createForClass(PackingPlan);

// Mỗi nhóm chỉ 1 kế hoạch đang hoạt động — cũng là "khóa" chống 2 job cùng tính 1 nhóm.
PackingPlanSchema.index(
  { order_group_id: 1 },
  { unique: true, partialFilterExpression: { is_active: true }, name: 'uniq_active_plan_per_group' },
);
// Giữ chỗ thùng: GET /packaging/boxes, mọi lần tính phương án (listAvailability).
PackingPlanSchema.index({ is_active: 1, status: 1 });
// Lịch sử các lần tính của 1 nhóm.
PackingPlanSchema.index({ order_group_id: 1, revision: -1 });
// Báo cáo hiệu suất đóng gói: GET /packing/reports/summary (lọc packed theo packed_at).
PackingPlanSchema.index({ status: 1, packed_at: -1 });
// Tự giao người đóng: đếm kế hoạch đang mở của từng Packaging Staff.
PackingPlanSchema.index({ assigned_packer_id: 1, is_active: 1, status: 1 });
// Nhắc kế hoạch bị từ chối quá hạn + báo cáo feedback (cần xử lý trước hạn).
PackingPlanSchema.index({ status: 1, rejection_due_at: 1 });
// Báo cáo feedback: kế hoạch từng bị từ chối theo thời điểm.
PackingPlanSchema.index({ rejected_at: -1 });
// 13/11/2026 — GET /history: updated_at ≥ from, sắp updated_at mới → cũ + aggregate đếm mốc.
PackingPlanSchema.index({ updated_at: -1 });
// 28/12/2026 — Tổng quan, Báo cáo lọc theo các mốc ngày này; thiếu index thì mỗi lần mở trang quét cả bảng nhiều lần.
// Báo cáo phản hồi dùng $or nên mọi nhánh đều phải có index.
PackingPlanSchema.index({ created_at: -1 });
PackingPlanSchema.index({ 'issues.at': -1 });
PackingPlanSchema.index({ 'adjustments.at': -1 });
PackingPlanSchema.index({ 'parcels.reviews.at': -1 });
PackingPlanSchema.index({ 'parcels.box_source_override.at': -1 });
// Ô "kế hoạch có kiện bị giữ" ở Tổng quan.
PackingPlanSchema.index({ is_active: 1, 'parcels.status': 1 });
