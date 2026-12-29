import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MAX_PAD_LAYERS, PAD_MATERIAL_TYPES, type PadMaterialType } from '../utils/bottom-pad.util';
import { Type } from 'class-transformer';
import { IsProofPhotoUrls } from '../../proof-photos/is-proof-photo-urls.decorator';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { ACTIVE_SOLVE_PREFERENCES, type ActiveSolvePreference } from '../solver/types';
import { PRODUCT_CATEGORY_VALUES } from '../../../common/enums/product-category.enum';
import { OUTER_REQUIREMENTS, type OuterRequirement } from '../../../common/enums/outer-requirement.enum';
import { PROCEDURE_REASONS, type ProcedureReason } from '../utils/procedure.util';

/**
 * Lý do làm KHÁC gợi ý (chỉnh tay, từ chối). Mỗi mã ứng với một việc Admin
 * sửa được ở dữ liệu đầu vào — xem báo cáo feedback (packing-feedback.service).
 */
export const ADJUSTMENT_REASONS = [
  'PRODUCT_MORE_FRAGILE_THAN_EXPECTED',
  'RECOMMENDED_BOX_NOT_IN_STOCK',
  'ITEM_DIMENSION_WRONG',
  'ITEM_WEIGHT_WRONG',
  'BOX_TOO_TIGHT',
  'BOX_TOO_LOOSE',
  'BOX_SPEC_WRONG',
  'TOO_MANY_PARCELS',
  'ITEM_DAMAGED',
  'OTHER',
] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];

/**
 * (21/10/2026) Lý do nhân viên KHÔNG lấy thùng theo nguồn hệ thống gợi ý (thường là gợi ý
 * thùng tái sử dụng nhưng chọn thùng mới). Vào báo cáo feedback để siết khâu xếp hạng A.
 */
export const BOX_SOURCE_REASONS = [
  'REUSED_BOX_WORN', // thùng tái sử dụng móp/rách/yếu
  'REUSED_BOX_DIRTY', // bẩn, ẩm, có mùi
  'OLD_LABEL_NOT_CLEAN', // còn vết nhãn/thông tin khách cũ
  'REUSED_NOT_ON_SHELF', // hệ thống báo còn nhưng kệ tái sử dụng không có
  'HIGH_VALUE_ORDER', // đơn giá trị cao/quà tặng — dùng thùng mới
  'OTHER',
] as const;
export type BoxSourceReason = (typeof BOX_SOURCE_REASONS)[number];

export class VersionedDto {
  @ApiProperty({ example: 3, description: 'Giá trị `version` của kế hoạch lúc người dùng xem (khóa lạc quan).' })
  @IsInt({ message: 'expected_version phải là số nguyên' })
  @Min(1, { message: 'expected_version phải ≥ 1' })
  expected_version!: number;
}

export class RecomputePlanDto {
  @ApiProperty({
    required: false,
    description: 'Bắt buộc khi nhóm đang có kế hoạch — `version` của kế hoạch hiện tại.',
  })
  @IsOptional()
  @IsInt({ message: 'expected_version phải là số nguyên' })
  @Min(1, { message: 'expected_version phải ≥ 1' })
  expected_version?: number;

  @ApiProperty({ required: false, type: [String], example: ['CTN-011'], description: 'Không dùng các thùng này.' })
  @IsOptional()
  @IsArray({ message: 'exclude_box_codes phải là mảng' })
  @IsString({ each: true, message: 'Mỗi mã thùng phải là chuỗi' })
  exclude_box_codes?: string[];

  @ApiProperty({ required: false, enum: ACTIVE_SOLVE_PREFERENCES })
  @IsOptional()
  @IsIn(ACTIVE_SOLVE_PREFERENCES, { message: 'prefer chỉ nhận fewest_parcels hoặc fullest' })
  prefer?: ActiveSolvePreference;
}

export class ApprovePlanDto extends VersionedDto {
  @ApiProperty({
    required: false,
    description: 'Bắt buộc khi có đơn vượt số kiện tối đa (packing_settings.max_parcels_per_order).',
  })
  @IsOptional()
  @IsString({ message: 'override_reason phải là chuỗi' })
  @MinLength(3, { message: 'override_reason tối thiểu 3 ký tự' })
  @MaxLength(500, { message: 'override_reason tối đa 500 ký tự' })
  override_reason?: string;
}

export class ChangeBoxDto extends VersionedDto {
  @ApiProperty({ example: 'CTN-011', description: 'Mã thùng trong danh mục (đang dùng).' })
  @IsString({ message: 'box_code phải là chuỗi' })
  @MinLength(1, { message: 'box_code không được trống' })
  box_code!: string;

  @ApiProperty({ enum: ADJUSTMENT_REASONS })
  @IsIn(ADJUSTMENT_REASONS, { message: 'reason không hợp lệ' })
  reason!: AdjustmentReason;

  @ApiProperty({ required: false, description: 'Bắt buộc khi reason = OTHER.' })
  @IsOptional()
  @IsString({ message: 'note phải là chuỗi' })
  @MaxLength(500, { message: 'note tối đa 500 ký tự' })
  note?: string;
}

export const OLD_BOX_OUTCOMES = ['unused', 'damaged'] as const;
export type OldBoxOutcome = (typeof OLD_BOX_OUTCOMES)[number];

/** Đổi thùng khi ĐANG đóng (kế hoạch đã duyệt/đang đóng, kiện chưa niêm phong). */
export class ChangeBoxInSessionDto extends ChangeBoxDto {
  @ApiProperty({
    enum: OLD_BOX_OUTCOMES,
    description: 'Thùng cũ: unused = chưa dùng, trả lại kệ (không trừ); damaged = đã hỏng/rách → trừ tồn + ghi hao hụt.',
  })
  @IsIn(OLD_BOX_OUTCOMES, { message: 'old_box_outcome chỉ nhận unused hoặc damaged' })
  old_box_outcome!: OldBoxOutcome;
}

export class MoveItemDto extends VersionedDto {
  @ApiProperty({ example: 'TEE#2', description: 'Món cần chuyển (item_key).' })
  @IsString({ message: 'item_key phải là chuỗi' })
  @MinLength(1, { message: 'item_key không được trống' })
  item_key!: string;

  @ApiProperty({
    required: false,
    nullable: true,
    description: 'Kiện đích (cùng đơn). Bỏ trống/null = tách ra kiện MỚI (hệ thống chọn thùng).',
  })
  @IsOptional()
  @IsInt({ message: 'to_parcel_no phải là số nguyên' })
  @Min(1, { message: 'to_parcel_no phải ≥ 1' })
  to_parcel_no?: number | null;

  @ApiProperty({ enum: ADJUSTMENT_REASONS })
  @IsIn(ADJUSTMENT_REASONS, { message: 'reason không hợp lệ' })
  reason!: AdjustmentReason;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString({ message: 'note phải là chuỗi' })
  @MaxLength(500, { message: 'note tối đa 500 ký tự' })
  note?: string;
}

/** AOFP-772 — một món của kiện khi cấu hình lại. Mã món chỉ duy nhất trong 1 đơn nên phải kèm đơn. */
export class ReconfigureItemDto {
  @ApiProperty({ description: 'Đơn có món này (phải thuộc kế hoạch).' })
  @IsMongoId({ message: 'order_id phải là ObjectId hợp lệ' })
  order_id!: string;

  @ApiProperty({ example: 'TEE#1', description: 'Mã món (item_key) như trong kế hoạch hoặc reconfigure-options.' })
  @IsString({ message: 'item_key phải là chuỗi' })
  @MinLength(1, { message: 'item_key không được trống' })
  item_key!: string;
}

/** AOFP-881 — một dòng vật tư người đóng tự chọn cho kiện. */
export class ParcelMaterialDto {
  @ApiProperty({ example: 'AIR-PILLOW', description: 'Mã vật tư trong danh mục (đang dùng).' })
  @IsString({ message: 'code phải là chuỗi' })
  @MinLength(1, { message: 'code không được trống' })
  @MaxLength(40, { message: 'code tối đa 40 ký tự' })
  code!: string;

  @ApiProperty({ example: 2, description: 'Số lượng, 0–99 (0 = không dùng).' })
  @IsInt({ message: 'quantity phải là số nguyên' })
  @Min(0, { message: 'quantity không được âm' })
  @Max(99, { message: 'quantity tối đa 99' })
  quantity!: number;
}

/** AOFP-881 — lớp lót đáy thùng của một kiện. */
export class BottomPadDto {
  @ApiProperty({ enum: PAD_MATERIAL_TYPES, example: 'bubble_wrap', description: 'Loại vật tư lót (phải có trong danh mục vật tư).' })
  @IsIn(PAD_MATERIAL_TYPES, { message: `material_type phải là một trong: ${PAD_MATERIAL_TYPES.join(', ')}` })
  material_type!: PadMaterialType;

  @ApiProperty({ example: 1, description: `Số lớp, 1–${String(MAX_PAD_LAYERS)}.` })
  @IsInt({ message: 'layers phải là số nguyên' })
  @Min(1, { message: 'layers tối thiểu 1' })
  @Max(MAX_PAD_LAYERS, { message: `layers tối đa ${String(MAX_PAD_LAYERS)}` })
  layers!: number;
}

export class ReconfigureParcelDto {
  @ApiProperty({ example: 'CTN-009', description: 'Thùng hoặc túi niêm phong của kiện (trong danh mục, còn tồn). AOFP-848 — `auto` = để hệ thống chọn bao bì nhỏ nhất còn trống chứa vừa.' })
  @IsString({ message: 'box_code phải là chuỗi' })
  @MinLength(1, { message: 'box_code không được trống' })
  box_code!: string;

  @ApiProperty({ type: [ReconfigureItemDto], description: 'Các món nằm trong kiện.' })
  @IsArray({ message: 'items phải là mảng' })
  @ArrayMinSize(1, { message: 'Mỗi kiện cần ít nhất 1 món' })
  @ArrayMaxSize(200, { message: 'Mỗi kiện tối đa 200 món' })
  @ValidateNested({ each: true })
  @Type(() => ReconfigureItemDto)
  items!: ReconfigureItemDto[];

  @ApiPropertyOptional({
    description:
      'true = `items` là THỨ TỰ ĐẶT người đóng tự chọn (vị trí vẫn do bộ giải tính). AOFP-848 — đặt món nằm trên trước món đỡ nó thì chỉ nhắc (`warning` ở bản xem thử, ghi vào lịch sử khi lưu), không chặn.',
  })
  @IsOptional()
  @IsBoolean({ message: 'ordered phải là true/false' })
  ordered?: boolean;

  @ApiPropertyOptional({ type: BottomPadDto, description: 'AOFP-881 — lót đáy thùng trước khi đặt món (chỉ thùng carton). Lớp lót chiếm chiều cao lòng thùng; hình 3D vẽ tấm lót ở bước đầu.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => BottomPadDto)
  bottom_pad?: BottomPadDto | null;

  @ApiPropertyOptional({
    type: [ParcelMaterialDto],
    description:
      'AOFP-881 — vật tư người đóng tự chọn cho kiện, THAY danh sách hệ thống tính theo luật (không gồm lớp lót đáy). Bỏ trống = theo luật. Bỏ vật tư mà luật yêu cầu thì chỉ nhắc, không chặn.',
  })
  @IsOptional()
  @IsArray({ message: 'materials phải là mảng' })
  @ArrayMaxSize(20, { message: 'Mỗi kiện tối đa 20 dòng vật tư' })
  @ValidateNested({ each: true })
  @Type(() => ParcelMaterialDto)
  materials?: ParcelMaterialDto[] | null;
}

/** AOFP-881 — câu người đóng nhờ bằng lời khi cấu hình lại (VD "lót một lớp chống sốc dưới đáy thùng"). */
export class ReconfigureInstructionDto {
  @ApiProperty({ example: 'Tôi muốn lót 1 lớp chống sốc dưới đáy thùng', description: 'Câu tiếng Việt, tối đa 300 ký tự. Chỉ câu chữ này được gửi cho AI.' })
  @IsString({ message: 'text phải là chuỗi' })
  @MinLength(3, { message: 'Câu quá ngắn' })
  @MaxLength(300, { message: 'Câu tối đa 300 ký tự' })
  text!: string;

  @ApiProperty({ example: 2, description: 'Số kiện đang có trong bản đang sửa (để AI hiểu "kiện 2").' })
  @IsInt({ message: 'parcel_count phải là số nguyên' })
  @Min(1, { message: 'parcel_count tối thiểu 1' })
  @Max(50, { message: 'parcel_count tối đa 50' })
  parcel_count!: number;
}

/** AOFP-848 — xem thử một bản cấu hình lại: cùng dạng kiện như lúc lưu, không cần phiên bản hay lý do, không ghi gì. */
export class ReconfigurePreviewDto {
  @ApiProperty({ type: [ReconfigureParcelDto], description: 'Toàn bộ kiện của nhóm — phủ đủ mọi món, mỗi món đúng 1 kiện.' })
  @IsArray({ message: 'parcels phải là mảng' })
  @ArrayMinSize(1, { message: 'Cần ít nhất 1 kiện' })
  @ArrayMaxSize(50, { message: 'Tối đa 50 kiện' })
  @ValidateNested({ each: true })
  @Type(() => ReconfigureParcelDto)
  parcels!: ReconfigureParcelDto[];
}

/** AOFP-772 — cấu hình lại kế hoạch (thay Từ chối + Đóng thủ công). */
export class ReconfigurePlanDto extends VersionedDto {
  @ApiProperty({ type: [ReconfigureParcelDto], description: 'Toàn bộ kiện của nhóm — phủ đủ mọi món, mỗi món đúng 1 kiện.' })
  @IsArray({ message: 'parcels phải là mảng' })
  @ArrayMinSize(1, { message: 'Cần ít nhất 1 kiện' })
  @ArrayMaxSize(100, { message: 'Tối đa 100 kiện' })
  @ValidateNested({ each: true })
  @Type(() => ReconfigureParcelDto)
  parcels!: ReconfigureParcelDto[];

  @ApiProperty({ enum: ADJUSTMENT_REASONS })
  @IsIn(ADJUSTMENT_REASONS, { message: 'reason không hợp lệ' })
  reason!: AdjustmentReason;

  @ApiProperty({ required: false, maxLength: 500, description: 'Bắt buộc khi reason = OTHER.' })
  @IsOptional()
  @IsString({ message: 'note phải là chuỗi' })
  @MaxLength(500, { message: 'note tối đa 500 ký tự' })
  note?: string;
}

export class BackToPickingItemDto {
  @ApiProperty({ example: 'TSHIRT-RED-M', description: 'SKU sàn của món bị loại khỏi giỏ đóng gói.' })
  @IsString({ message: 'sku phải là chuỗi' })
  @MinLength(1, { message: 'sku không được rỗng' })
  sku!: string;

  @ApiProperty({ example: 1, minimum: 1 })
  @IsInt({ message: 'quantity phải là số nguyên' })
  @Min(1, { message: 'quantity phải ≥ 1' })
  quantity!: number;

  @ApiProperty({
    required: false,
    default: false,
    description:
      'true = món còn tốt (lấy nhầm) → cộng lại tồn đúng ô đã lấy; false (mặc định) = món hỏng → loại bỏ, không về kệ.',
  })
  @IsOptional()
  @IsBoolean({ message: 'restock phải là true/false' })
  restock?: boolean;
}

export class BackToPickingDto extends VersionedDto {
  @ApiProperty({ type: [BackToPickingItemDto], description: 'Các món phải lấy lại (ít nhất 1).' })
  @IsArray({ message: 'items phải là mảng' })
  @ArrayMinSize(1, { message: 'Cần ít nhất 1 món phải lấy lại' })
  @ValidateNested({ each: true })
  @Type(() => BackToPickingItemDto)
  items!: BackToPickingItemDto[];

  @ApiProperty({ required: false, maxLength: 500 })
  @IsOptional()
  @IsString({ message: 'note phải là chuỗi' })
  @MaxLength(500, { message: 'note tối đa 500 ký tự' })
  note?: string;
}

export class GuideDto {
  @ApiProperty({ required: false, description: 'true = viết lại hướng dẫn dù đã có.' })
  @IsOptional()
  @IsBoolean({ message: 'regenerate phải là true/false' })
  regenerate?: boolean;
}

/** (05/11/2026) Chấm hướng dẫn đóng gói của 1 kiện. */
export class RateGuideDto {
  @ApiProperty({ description: 'true = dễ làm theo (AI viết thì thành ví dụ mẫu); false = khó hiểu.' })
  @IsBoolean({ message: 'helpful phải là true/false' })
  helpful!: boolean;

  @ApiProperty({ required: false, maxLength: 300, description: 'Góp ý ngắn (tuỳ chọn).' })
  @IsOptional()
  @IsString({ message: 'comment phải là chuỗi' })
  @MaxLength(300, { message: 'comment tối đa 300 ký tự' })
  comment?: string;
}

/** AOFP-489 — góp ý cho hướng dẫn AI của 1 kiện (hiện ở Cài đặt đóng gói & AI). */
export const GUIDE_FEEDBACK_TOPIC_VALUES = ['wrong_step', 'unclear', 'missing_step', 'too_long', 'box_choice', 'other'] as const;

export class GuideFeedbackDto {
  @ApiProperty({ enum: GUIDE_FEEDBACK_TOPIC_VALUES, description: 'Hướng dẫn gặp vấn đề gì.' })
  @IsIn(GUIDE_FEEDBACK_TOPIC_VALUES, { message: 'topic không hợp lệ' })
  topic!: (typeof GUIDE_FEEDBACK_TOPIC_VALUES)[number];

  @ApiProperty({ minLength: 5, maxLength: 500, description: 'Nội dung góp ý.' })
  @IsString({ message: 'comment phải là chuỗi' })
  @MinLength(5, { message: 'Góp ý cần ít nhất 5 ký tự' })
  @MaxLength(500, { message: 'comment tối đa 500 ký tự' })
  comment!: string;

  @ApiPropertyOptional({ description: 'AOFP-490 — bắt buộc khi topic = box_choice: mã thùng nhân viên thấy hợp hơn.' })
  @IsOptional()
  @IsString({ message: 'suggested_box_code phải là chuỗi' })
  @MaxLength(40)
  suggested_box_code?: string;

  @ApiPropertyOptional({ minimum: 1, description: 'AOFP-772 — góp ý cho đúng bước đặt món này (bỏ trống = cả kiện).' })
  @IsOptional()
  @IsInt({ message: 'step_no phải là số nguyên' })
  @Min(1)
  step_no?: number;
}

export class StepEditDto {
  @ApiProperty({ minimum: 1, description: 'Bước đặt món trong hướng dẫn của kiện.' })
  @IsInt({ message: 'step phải là số nguyên' })
  @Min(1)
  step!: number;

  @ApiProperty({ maxLength: 400, description: 'Câu mới; phải còn nguyên mã SKU của món ở bước đó.' })
  @IsString({ message: 'instruction phải là chuỗi' })
  @MinLength(1, { message: 'instruction không được trống' })
  @MaxLength(400, { message: 'instruction tối đa 400 ký tự' })
  instruction!: string;

  @ApiPropertyOptional({ nullable: true, maxLength: 300 })
  @IsOptional()
  @IsString({ message: 'tip phải là chuỗi' })
  @MaxLength(300, { message: 'tip tối đa 300 ký tự' })
  tip?: string | null;
}

/** AOFP-772 — đề xuất sửa các bước đặt món của 1 kiện: câu chữ và / hoặc thứ tự. Admin duyệt thì AI mới học. */
export class StepProposalDto {
  @ApiPropertyOptional({ type: [StepEditDto], description: 'Các bước có câu được sửa.' })
  @IsOptional()
  @IsArray({ message: 'steps phải là mảng' })
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => StepEditDto)
  steps?: StepEditDto[];

  @ApiPropertyOptional({ type: [String], description: 'Thứ tự đặt món mới: mọi mã món của kiện, mỗi món một lần. Vị trí giữ theo bộ giải.' })
  @IsOptional()
  @IsArray({ message: 'order phải là mảng' })
  @ArrayMaxSize(200)
  @IsString({ each: true, message: 'Mỗi phần tử của order phải là chuỗi' })
  order?: string[];

  @ApiProperty({ enum: PROCEDURE_REASONS })
  @IsIn(PROCEDURE_REASONS, { message: 'reason không hợp lệ' })
  reason!: ProcedureReason;

  @ApiPropertyOptional({ maxLength: 500, description: 'Bắt buộc khi reason = other.' })
  @IsOptional()
  @IsString({ message: 'note phải là chuỗi' })
  @MaxLength(500, { message: 'note tối đa 500 ký tự' })
  note?: string;
}

/** AOFP-490 — Admin duyệt / từ chối góp ý; chỉ góp ý đã duyệt mới được AI dùng. */
export class DecideGuideFeedbackDto {
  @ApiProperty({ enum: ['approved', 'rejected'] })
  @IsIn(['approved', 'rejected'], { message: 'decision phải là approved hoặc rejected' })
  decision!: 'approved' | 'rejected';

  @ApiPropertyOptional({ maxLength: 300, description: 'Lưu ý đưa cho AI viết hướng dẫn (mặc định = nội dung góp ý).' })
  @IsOptional()
  @IsString({ message: 'note phải là chuỗi' })
  @MaxLength(300, { message: 'note tối đa 300 ký tự' })
  note?: string;

  @ApiPropertyOptional({ type: [Number], description: 'AOFP-772 — đề xuất bước đặt món: các bước có câu được duyệt (bỏ trống = mọi câu đã sửa).' })
  @IsOptional()
  @IsArray({ message: 'approve_steps phải là mảng' })
  @ArrayMaxSize(200)
  @IsInt({ each: true, message: 'approve_steps gồm các số bước' })
  approve_steps?: number[];

  @ApiPropertyOptional({ description: 'AOFP-772 — đề xuất bước đặt món: có duyệt thứ tự mới không (bỏ trống = duyệt nếu có đổi thứ tự).' })
  @IsOptional()
  @IsBoolean({ message: 'approve_order phải là true/false' })
  approve_order?: boolean;

  @ApiPropertyOptional({ type: [StepEditDto], description: 'AOFP-772 — Admin sửa lại câu trước khi duyệt.' })
  @IsOptional()
  @IsArray({ message: 'edited_steps phải là mảng' })
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => StepEditDto)
  edited_steps?: StepEditDto[];
}

export class FeedbackRuleDto {
  @ApiProperty()
  @IsBoolean({ message: 'active phải là true/false' })
  active!: boolean;
}

export class ParcelWeightDto {
  @ApiProperty({ example: 1 })
  @IsInt({ message: 'parcel_no phải là số nguyên' })
  @Min(1, { message: 'parcel_no phải ≥ 1' })
  parcel_no!: number;

  @ApiProperty({ example: 0.45, description: 'Cân THẬT của kiện sau khi đóng (kg).' })
  @IsNumber({}, { message: 'weight_kg phải là số' })
  @Min(0.001, { message: 'weight_kg phải lớn hơn 0' })
  @Max(100, { message: 'weight_kg không vượt quá 100 kg' })
  weight_kg!: number;

  @ApiProperty({
    required: false,
    enum: ['auto', 'new', 'reused'],
    description: '(21/10/2026) Nguồn thùng: auto (mặc định, tái sử dụng trước) | new | reused. Khác gợi ý → bắt buộc box_source_reason.',
  })
  @IsOptional()
  @IsIn(['auto', 'new', 'reused'], { message: 'box_source chỉ nhận auto, new hoặc reused' })
  box_source?: 'auto' | 'new' | 'reused';

  @ApiProperty({ required: false, enum: BOX_SOURCE_REASONS })
  @IsOptional()
  @IsIn(BOX_SOURCE_REASONS, { message: 'box_source_reason không hợp lệ' })
  box_source_reason?: BoxSourceReason;

  @ApiProperty({ required: false, description: 'Bắt buộc khi box_source_reason = OTHER.' })
  @IsOptional()
  @IsString({ message: 'box_source_note phải là chuỗi' })
  @MaxLength(300, { message: 'box_source_note tối đa 300 ký tự' })
  box_source_note?: string;

  @ApiProperty({ required: false, type: [String], description: '(13/11/2026) Ảnh bằng chứng lúc niêm phong kiện này (tối đa 3, URL từ POST /proof-photos). Bắt buộc khi require_seal_photo = true.' })
  @IsOptional()
  @IsProofPhotoUrls()
  photo_urls?: string[];
}

export class PackPlanDto extends VersionedDto {
  @ApiProperty({ type: [ParcelWeightDto], description: 'Cân cho ĐỦ mọi kiện, mỗi kiện đúng 1 lần.' })
  @IsArray({ message: 'parcels phải là mảng' })
  @ArrayMinSize(1, { message: 'Cần ít nhất 1 kiện' })
  @ValidateNested({ each: true })
  @Type(() => ParcelWeightDto)
  parcels!: ParcelWeightDto[];
}

/**
 * AOFP-763 — quy cách ĐANG SỬA DỞ của một SKU (hộp quy cách chưa bấm lưu): ước tính dùng số này thay cho hồ sơ đã lưu,
 * nên đổi tính chất là thấy tiền đổi ngay, kể cả với SKU chưa từng được đo.
 */
export class EstimateDraftProfileDto {
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.1) @Max(300) length_cm!: number;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.1) @Max(300) width_cm!: number;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.1) @Max(300) height_cm!: number;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.001) @Max(100) weight_kg!: number;
  @ApiProperty() @IsBoolean() is_fragile!: boolean;

  @ApiPropertyOptional({ enum: PRODUCT_CATEGORY_VALUES })
  @IsOptional()
  @IsIn(PRODUCT_CATEGORY_VALUES, { message: 'product_category không hợp lệ' })
  product_category?: string;

  @ApiPropertyOptional({ enum: OUTER_REQUIREMENTS, nullable: true })
  @IsOptional()
  @IsIn(OUTER_REQUIREMENTS, { message: 'outer_requirement phải là mailer_ok hoặc box_required' })
  outer_requirement?: OuterRequirement | null;

  @ApiPropertyOptional({ enum: ['any', 'upright_only'] })
  @IsOptional()
  @IsIn(['any', 'upright_only'])
  orientation_rule?: 'any' | 'upright_only';

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  max_stack_load_kg?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  zip_bag_code?: string | null;

  @ApiPropertyOptional() @IsOptional() @IsBoolean() zip_bag_folded?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() can_fold_in_half?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() has_brand_box?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() has_sharp_edges?: boolean;

  @ApiPropertyOptional({ nullable: true, minimum: 1, maximum: 60 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(60)
  compressible_pct?: number | null;
}

/** AOFP-763 — một dòng cần ước tính tiền bao bì. */
export class EstimateItemDto {
  @ApiProperty({ description: 'Id bản ghi product_master (SKU của shop).' })
  @IsMongoId({ message: 'product_id phải là ObjectId hợp lệ' })
  product_id!: string;

  @ApiProperty({ minimum: 1, maximum: 100 })
  @Type(() => Number)
  @IsInt({ message: 'quantity phải là số nguyên' })
  @Min(1)
  @Max(100)
  quantity!: number;

  @ApiPropertyOptional({ type: EstimateDraftProfileDto, description: 'Quy cách đang sửa dở; bỏ trống = dùng hồ sơ đã lưu.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => EstimateDraftProfileDto)
  profile?: EstimateDraftProfileDto;
}

/** AOFP-763 — chạy thử bộ giải cho một đơn giả định gồm các sản phẩm này (không ghi gì). */
export class EstimatePackingDto {
  @ApiProperty({ type: [EstimateItemDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Cần ít nhất 1 sản phẩm để ước tính' })
  @ArrayMaxSize(30, { message: 'Tối đa 30 dòng sản phẩm mỗi lần ước tính' })
  @ValidateNested({ each: true })
  @Type(() => EstimateItemDto)
  items!: EstimateItemDto[];
}

/** AOFP-763 — lọc và phân trang bảng chi phí bao bì theo sản phẩm. */
export class SkuCostsQueryDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 50, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @ApiPropertyOptional({ enum: PRODUCT_CATEGORY_VALUES })
  @IsOptional()
  @IsIn(PRODUCT_CATEGORY_VALUES, { message: 'category không hợp lệ' })
  category?: string;

  @ApiPropertyOptional({ description: 'Tìm theo mã SKU.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  search?: string;
}
