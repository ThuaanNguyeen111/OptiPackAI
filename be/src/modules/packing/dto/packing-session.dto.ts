import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  ValidateNested,
  IsBoolean,
  IsIn,
  IsInt,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { PACKING_SETTINGS_CAPS } from '../utils/weight-tolerance.util';
import { GUIDE_STYLE_PROMPT_MAX_LENGTH } from '../schemas/packing-settings.schema';
import { IsProofPhotoUrls } from '../../proof-photos/is-proof-photo-urls.decorator';
import {
  ADJUSTMENT_REASONS,
  BOX_SOURCE_REASONS,
  VersionedDto,
  type AdjustmentReason,
  type BoxSourceReason,
} from './packing-plan.dto';
import { ACTIVE_SOLVE_PREFERENCES, type ActiveSolvePreference } from '../solver/types';

/** AOFP-474 — ghi nhận đã in phiếu đơn hàng (1 kiện, hoặc mọi kiện chờ niêm phong khi bỏ trống). */
export class SlipsPrintedDto extends VersionedDto {
  @ApiProperty({ required: false, example: 1, description: 'Số kiện vừa in phiếu. Bỏ trống = mọi kiện đang chờ niêm phong.' })
  @IsOptional()
  @IsInt({ message: 'parcel_no phải là số nguyên' })
  @Min(1, { message: 'parcel_no phải ≥ 1' })
  parcel_no?: number;
}

/** Lý do khi xem lại kiện lệch cân / gỡ lần quét. */
export const PARCEL_REVIEW_REASONS = [
  'SCALE_ERROR', // cân lỗi / đặt lệch
  'MATERIALS_HEAVIER', // vật tư chèn nặng hơn ước tính
  'PRODUCT_WEIGHT_WRONG', // cân nặng sản phẩm trong hồ sơ sai
  'WRONG_ITEM_INSIDE', // nghi có món sai/thừa trong kiện
  'OTHER',
] as const;
export type ParcelReviewReason = (typeof PARCEL_REVIEW_REASONS)[number];

export class StartPackingDto extends VersionedDto {}

export class FinishPackingDto extends VersionedDto {}

export class ScanItemDto {
  @ApiProperty({ example: 'TEE-M-WHITE', description: 'Mã quét được: SKU sàn hoặc SKU nội bộ (không phân biệt hoa/thường).' })
  @IsString({ message: 'code phải là chuỗi' })
  @MinLength(1, { message: 'code không được trống' })
  @MaxLength(100, { message: 'code tối đa 100 ký tự' })
  code!: string;

  @ApiProperty({ required: false, example: 1, description: 'Số món quét một lần (mặc định 1).' })
  @IsOptional()
  @IsInt({ message: 'quantity phải là số nguyên' })
  @Min(1, { message: 'quantity phải ≥ 1' })
  @Max(500, { message: 'quantity tối đa 500' })
  quantity?: number;

  @ApiProperty({ enum: ['barcode', 'manual'] })
  @IsIn(['barcode', 'manual'], { message: 'scan_method chỉ nhận barcode hoặc manual' })
  scan_method!: 'barcode' | 'manual';

  @ApiProperty({ required: false, description: 'Mã sinh trên thiết bị lúc quét — gửi lại sau khi mất mạng không bị đếm 2 lần.' })
  @IsOptional()
  @IsString({ message: 'client_event_id phải là chuỗi' })
  @MaxLength(100, { message: 'client_event_id tối đa 100 ký tự' })
  client_event_id?: string;
}

export class UnscanItemDto extends VersionedDto {
  @ApiProperty({ example: 'TEE-M-WHITE#2', description: 'Món cần gỡ lần quét (item_key).' })
  @IsString({ message: 'item_key phải là chuỗi' })
  @MinLength(1, { message: 'item_key không được trống' })
  item_key!: string;

  @ApiProperty({ example: 'Quét nhầm món', minLength: 3 })
  @IsString({ message: 'reason phải là chuỗi' })
  @MinLength(3, { message: 'reason tối thiểu 3 ký tự' })
  @MaxLength(300, { message: 'reason tối đa 300 ký tự' })
  reason!: string;
}

export class SealParcelDto extends VersionedDto {
  @ApiProperty({ example: 0.45, description: 'Cân THẬT của kiện sau khi đóng (kg).' })
  @IsNumber({}, { message: 'weight_kg phải là số' })
  @Min(0.001, { message: 'weight_kg phải lớn hơn 0' })
  @Max(100, { message: 'weight_kg không vượt quá 100 kg' })
  weight_kg!: number;

  @ApiProperty({
    required: false,
    enum: ['auto', 'new', 'reused'],
    description:
      '(21/10/2026) Nguồn thùng: auto (mặc định — tái sử dụng trước, dễ vỡ chỉ thùng mới) | new | reused. Chọn khác gợi ý (GET .../box-sources) → bắt buộc box_source_reason.',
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

  @ApiProperty({ required: false, type: [String], description: '(13/11/2026) Ảnh bằng chứng lúc niêm phong (tối đa 3, URL từ POST /proof-photos). Bắt buộc khi cài đặt require_seal_photo = true.' })
  @IsOptional()
  @IsProofPhotoUrls()
  photo_urls?: string[];
}

export class ReviewParcelDto extends VersionedDto {
  @ApiProperty({
    enum: ['accept', 'reweigh', 'reopen'],
    description:
      'accept = chấp nhận dù lệch (người KHÁC người niêm phong); reweigh = cân lại; reopen = mở kiện ra đóng lại (không trừ thùng lần 2).',
  })
  @IsIn(['accept', 'reweigh', 'reopen'], { message: 'action chỉ nhận accept, reweigh hoặc reopen' })
  action!: 'accept' | 'reweigh' | 'reopen';

  @ApiProperty({ required: false, description: 'Bắt buộc khi action = reweigh.' })
  @ValidateIf((o: ReviewParcelDto) => o.action === 'reweigh' || o.weight_kg !== undefined)
  @IsNumber({}, { message: 'weight_kg phải là số' })
  @Min(0.001, { message: 'weight_kg phải lớn hơn 0' })
  @Max(100, { message: 'weight_kg không vượt quá 100 kg' })
  weight_kg?: number;

  @ApiProperty({ enum: PARCEL_REVIEW_REASONS })
  @IsIn(PARCEL_REVIEW_REASONS, { message: 'reason không hợp lệ' })
  reason!: ParcelReviewReason;

  @ApiProperty({ required: false, description: 'Bắt buộc khi reason = OTHER.' })
  @IsOptional()
  @IsString({ message: 'note phải là chuỗi' })
  @MaxLength(500, { message: 'note tối đa 500 ký tự' })
  note?: string;

  @ApiProperty({ required: false, description: 'reopen: true = xóa các lần quét, phải quét lại từ đầu.' })
  @IsOptional()
  @IsBoolean({ message: 'rescan phải là true/false' })
  rescan?: boolean;
}

/** Hoàn tác niêm phong 1 kiện (đã sealed/held) — mở ra đóng lại. */
export class UnsealParcelDto extends VersionedDto {
  @ApiProperty({ enum: ADJUSTMENT_REASONS, description: 'Mã lý do mở lại kiện (dùng cho báo cáo feedback).' })
  @IsIn(ADJUSTMENT_REASONS, { message: 'reason không hợp lệ' })
  reason!: AdjustmentReason;

  @ApiProperty({ required: false, description: 'Bắt buộc khi reason = OTHER.' })
  @IsOptional()
  @IsString({ message: 'note phải là chuỗi' })
  @MaxLength(500, { message: 'note tối đa 500 ký tự' })
  note?: string;

  @ApiProperty({
    enum: ['reusable', 'damaged'],
    description:
      'Thùng lúc mở ra: reusable = còn tốt, đóng lại bằng chính thùng đó (KHÔNG trừ tồn lần 2); damaged = hỏng → coi như mất, niêm phong lại sẽ trừ thùng mới + vật tư mới, ghi hao hụt.',
  })
  @IsIn(['reusable', 'damaged'], { message: 'box_condition chỉ nhận reusable hoặc damaged' })
  box_condition!: 'reusable' | 'damaged';

  @ApiProperty({ required: false, description: 'true = xóa các lần quét, phải quét lại từ đầu.' })
  @IsOptional()
  @IsBoolean({ message: 'rescan phải là true/false' })
  rescan?: boolean;
}

export class ReportIssueDto extends VersionedDto {
  @ApiProperty({ example: 1 })
  @IsInt({ message: 'parcel_no phải là số nguyên' })
  @Min(1, { message: 'parcel_no phải ≥ 1' })
  parcel_no!: number;

  @ApiProperty({ example: 'TEE-M-WHITE#1', description: 'Món gặp sự cố (item_key trong kiện).' })
  @IsString({ message: 'item_key phải là chuỗi' })
  @MinLength(1, { message: 'item_key không được trống' })
  item_key!: string;

  @ApiProperty({ enum: ['damaged', 'missing', 'wrong_item'] })
  @IsIn(['damaged', 'missing', 'wrong_item'], { message: 'issue chỉ nhận damaged, missing hoặc wrong_item' })
  issue!: 'damaged' | 'missing' | 'wrong_item';

  @ApiProperty({
    enum: ['replace', 'back_to_picking'],
    description:
      'replace = lấy ngay 1 món thay từ kệ (cần warehouse_id); back_to_picking = trả nhóm về bước lấy hàng (chỉ khi chưa niêm phong kiện nào).',
  })
  @IsIn(['replace', 'back_to_picking'], { message: 'resolution chỉ nhận replace hoặc back_to_picking' })
  resolution!: 'replace' | 'back_to_picking';

  @ApiProperty({ required: false, description: 'Kho lấy món thay (bắt buộc khi resolution = replace).' })
  @IsOptional()
  @IsMongoId({ message: 'warehouse_id không hợp lệ' })
  warehouse_id?: string;

  @ApiProperty({ required: false, description: 'Ô lấy món thay (không gửi = ô bất kỳ còn hàng).' })
  @IsOptional()
  @IsMongoId({ message: 'bin_location_id không hợp lệ' })
  bin_location_id?: string;

  @ApiProperty({ required: false, type: [String], description: '10/11/2026 — ảnh món lỗi (tối đa 3, URL từ POST /proof-photos). Không bắt buộc.' })
  @IsOptional()
  @IsProofPhotoUrls()
  photo_urls?: string[];

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString({ message: 'note phải là chuỗi' })
  @MaxLength(500, { message: 'note tối đa 500 ký tự' })
  note?: string;
}

export class RecoveredMaterialDto {
  @ApiProperty({ example: 'FOAM-CORNER', description: 'Mã vật tư chèn có trong kiện (parcels[].materials[].code).' })
  @IsString({ message: 'code phải là chuỗi' })
  @MinLength(1, { message: 'code không được trống' })
  code!: string;

  @ApiProperty({ example: 4, description: 'Số lượng còn dùng lại được (≤ số lượng trong kiện).' })
  @IsInt({ message: 'quantity phải là số nguyên' })
  @Min(1, { message: 'quantity phải ≥ 1' })
  quantity!: number;
}

export class UnpackParcelDto extends VersionedDto {
  @ApiProperty({
    enum: ['reusable', 'damaged'],
    description: 'Tình trạng thùng sau khi tháo: reusable → vào kho tái sử dụng; damaged → bỏ.',
  })
  @IsIn(['reusable', 'damaged'], { message: 'box_condition chỉ nhận reusable hoặc damaged' })
  box_condition!: 'reusable' | 'damaged';

  @ApiProperty({
    required: false,
    type: [RecoveredMaterialDto],
    description:
      '(05/10/2026) Vật tư chèn còn dùng lại được (góc xốp, túi khí...). Không gửi = bỏ hết như trước. Vật tư phải bật "reusable" trong danh mục.',
  })
  @IsOptional()
  @IsArray({ message: 'recovered_materials phải là mảng' })
  @ArrayMaxSize(20, { message: 'recovered_materials tối đa 20 dòng' })
  @ValidateNested({ each: true })
  @Type(() => RecoveredMaterialDto)
  recovered_materials?: RecoveredMaterialDto[];

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString({ message: 'note phải là chuỗi' })
  @MaxLength(500, { message: 'note tối đa 500 ký tự' })
  note?: string;
}

export class AssignPackerDto {
  @ApiProperty({ enum: ['auto', 'manual'] })
  @IsIn(['auto', 'manual'], { message: 'mode chỉ nhận auto hoặc manual' })
  mode!: 'auto' | 'manual';

  @ApiProperty({ required: false, description: 'Bắt buộc khi mode = manual — phải là Packaging Staff đang hoạt động.' })
  @ValidateIf((o: AssignPackerDto) => o.mode === 'manual')
  @IsMongoId({ message: 'staff_id không hợp lệ' })
  staff_id?: string;
}

export class UpdatePackingSettingsDto {
  @ApiProperty({ required: false, description: 'Version đang xem (khóa lạc quan). Không gửi = ghi đè.' })
  @IsOptional()
  @IsInt({ message: 'expected_version phải là số nguyên' })
  expected_version?: number;

  // 07/12/2026 (rà nhập bậy 10.12) — trần mới: tỷ lệ ≤ 0,5; "lệch ít nhất" ≤ 500 g; số kiện ≤ 20 (PACKING_SETTINGS_CAPS).
  @ApiProperty({ required: false, example: 0.2, description: 'Tỷ lệ lệch cân cho phép (0.01–0.5).' })
  @IsOptional()
  @IsNumber({}, { message: 'abnormal_weight_threshold phải là số' })
  @Min(0.01, { message: 'abnormal_weight_threshold tối thiểu 0.01' })
  @Max(PACKING_SETTINGS_CAPS.abnormalWeightThreshold, { message: `Tỷ lệ lệch cân tối đa ${String(PACKING_SETTINGS_CAPS.abnormalWeightThreshold)} (±50%)` })
  abnormal_weight_threshold?: number;

  @ApiProperty({ required: false, nullable: true, example: 50, description: 'Chỉ Admin. Được lệch ít nhất (g, 0–500); null = không đặt.' })
  @IsOptional()
  @ValidateIf((o: UpdatePackingSettingsDto) => o.weight_tolerance_min_g !== null)
  @IsInt({ message: 'weight_tolerance_min_g phải là số nguyên (g)' })
  @Min(0, { message: 'weight_tolerance_min_g tối thiểu 0' })
  @Max(PACKING_SETTINGS_CAPS.weightToleranceMinG, { message: `"Lệch ít nhất" tối đa ${String(PACKING_SETTINGS_CAPS.weightToleranceMinG)} g` })
  weight_tolerance_min_g?: number | null;

  @ApiProperty({ required: false, nullable: true, example: 300, description: 'Chỉ Admin. Được lệch nhiều nhất (g, 1–100000); null = không đặt.' })
  @IsOptional()
  @ValidateIf((o: UpdatePackingSettingsDto) => o.weight_tolerance_max_g !== null)
  @IsInt({ message: 'weight_tolerance_max_g phải là số nguyên (g)' })
  @Min(1, { message: 'weight_tolerance_max_g tối thiểu 1' })
  @Max(100000, { message: 'weight_tolerance_max_g tối đa 100000' })
  weight_tolerance_max_g?: number | null;

  @ApiProperty({ required: false, example: 5, description: 'Đệm quanh hàng dễ vỡ (mm, 0–50).' })
  @IsOptional()
  @IsInt({ message: 'fragile_cushion_mm phải là số nguyên' })
  @Min(0, { message: 'fragile_cushion_mm tối thiểu 0' })
  @Max(50, { message: 'fragile_cushion_mm tối đa 50' })
  fragile_cushion_mm?: number;

  @ApiProperty({ required: false, enum: ACTIVE_SOLVE_PREFERENCES })
  @IsOptional()
  @IsIn(ACTIVE_SOLVE_PREFERENCES, { message: 'default_prefer chỉ nhận fewest_parcels hoặc fullest' })
  default_prefer?: ActiveSolvePreference;

  @ApiProperty({ required: false, nullable: true, description: 'Số kiện tối đa mỗi đơn (1–20); null = bỏ giới hạn.' })
  @IsOptional()
  @ValidateIf((o: UpdatePackingSettingsDto) => o.max_parcels_per_order !== null)
  @IsInt({ message: 'max_parcels_per_order phải là số nguyên' })
  @Min(1, { message: 'max_parcels_per_order phải ≥ 1' })
  @Max(PACKING_SETTINGS_CAPS.maxParcelsPerOrder, { message: `Số kiện tối đa mỗi đơn không quá ${String(PACKING_SETTINGS_CAPS.maxParcelsPerOrder)}` })
  max_parcels_per_order?: number | null;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean({ message: 'allow_reused_box_for_fragile phải là true/false' })
  allow_reused_box_for_fragile?: boolean;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean({ message: 'require_scan phải là true/false' })
  require_scan?: boolean;

  @ApiProperty({ required: false, description: '(13/11/2026) Bắt buộc ảnh bằng chứng khi niêm phong. Bật khi server chưa có Cloudinary → 409.' })
  @IsOptional()
  @IsBoolean({ message: 'require_seal_photo phải là true/false' })
  require_seal_photo?: boolean;

  @ApiProperty({ required: false, example: 5, description: 'AOFP-772 — cách sửa khi cấu hình lại lặp đủ số lần này (2–100) thì xét tự thành luật.' })
  @IsOptional()
  @IsInt({ message: 'auto_rule_min_count phải là số nguyên' })
  @Min(2, { message: 'auto_rule_min_count tối thiểu 2' })
  @Max(100, { message: 'auto_rule_min_count tối đa 100' })
  auto_rule_min_count?: number;

  @ApiProperty({ required: false, example: 2, description: 'AOFP-772 — …và từ đủ số người này (1–20).' })
  @IsOptional()
  @IsInt({ message: 'auto_rule_min_users phải là số nguyên' })
  @Min(1, { message: 'auto_rule_min_users tối thiểu 1' })
  @Max(20, { message: 'auto_rule_min_users tối đa 20' })
  auto_rule_min_users?: number;

  @ApiProperty({ required: false, example: 3, description: 'AOFP-772 — luật đang bật bị sửa ngược đủ số lần này (1–100, từ ≥ 2 người) thì tự tắt.' })
  @IsOptional()
  @IsInt({ message: 'auto_rule_reverse_to_disable phải là số nguyên' })
  @Min(1, { message: 'auto_rule_reverse_to_disable tối thiểu 1' })
  @Max(100, { message: 'auto_rule_reverse_to_disable tối đa 100' })
  auto_rule_reverse_to_disable?: number;

  @ApiProperty({ required: false, example: 30, description: 'AOFP-772 — đề xuất chỉ có 1 lần, quá số ngày này (1–365) không lặp lại thì rời danh sách chờ.' })
  @IsOptional()
  @IsInt({ message: 'proposal_expire_days phải là số nguyên' })
  @Min(1, { message: 'proposal_expire_days tối thiểu 1' })
  @Max(365, { message: 'proposal_expire_days tối đa 365' })
  proposal_expire_days?: number;

  @ApiProperty({ required: false, description: 'AOFP-224 — bật phương án túi niêm phong cho hàng mềm.' })
  @IsOptional()
  @IsBoolean({ message: 'mailer_enabled phải là true/false' })
  mailer_enabled?: boolean;

  @ApiProperty({ required: false, example: 20, description: 'Lề rộng túi niêm phong (mm).' })
  @IsOptional()
  @IsInt({ message: 'mailer_margin_width_mm phải là số nguyên' })
  @Min(0, { message: 'mailer_margin_width_mm tối thiểu 0' })
  @Max(100, { message: 'mailer_margin_width_mm tối đa 100' })
  mailer_margin_width_mm?: number;

  @ApiProperty({ required: false, example: 30, description: 'Lề dài túi niêm phong gồm nắp dán (mm).' })
  @IsOptional()
  @IsInt({ message: 'mailer_margin_length_mm phải là số nguyên' })
  @Min(0, { message: 'mailer_margin_length_mm tối thiểu 0' })
  @Max(150, { message: 'mailer_margin_length_mm tối đa 150' })
  mailer_margin_length_mm?: number;

  @ApiProperty({ required: false, example: 80, description: 'Chồng hàng dày tối đa trong túi (mm).' })
  @IsOptional()
  @IsInt({ message: 'mailer_max_thickness_mm phải là số nguyên' })
  @Min(5, { message: 'mailer_max_thickness_mm tối thiểu 5' })
  @Max(300, { message: 'mailer_max_thickness_mm tối đa 300' })
  mailer_max_thickness_mm?: number;

  @ApiProperty({ required: false, example: 5000, description: 'Đơn trộn mềm + cứng: chỉ tách túi + thùng khi rẻ hơn ít nhất (VND).' })
  @IsOptional()
  @IsInt({ message: 'split_min_saving_vnd phải là số nguyên' })
  @Min(0, { message: 'split_min_saving_vnd tối thiểu 0' })
  @Max(1000000, { message: 'split_min_saving_vnd tối đa 1000000' })
  split_min_saving_vnd?: number;

  @ApiProperty({ required: false, example: 22000, description: 'Cước ước tính bậc đầu (VND, giả định).' })
  @IsOptional()
  @IsInt({ message: 'est_fee_first_step_vnd phải là số nguyên' })
  @Min(0, { message: 'est_fee_first_step_vnd tối thiểu 0' })
  @Max(1000000, { message: 'est_fee_first_step_vnd tối đa 1000000' })
  est_fee_first_step_vnd?: number;

  @ApiProperty({ required: false, example: 2500, description: 'Cước ước tính mỗi bậc thêm (VND, giả định).' })
  @IsOptional()
  @IsInt({ message: 'est_fee_per_extra_step_vnd phải là số nguyên' })
  @Min(0, { message: 'est_fee_per_extra_step_vnd tối thiểu 0' })
  @Max(1000000, { message: 'est_fee_per_extra_step_vnd tối đa 1000000' })
  est_fee_per_extra_step_vnd?: number;

  @ApiProperty({
    required: false,
    nullable: true,
    maxLength: GUIDE_STYLE_PROMPT_MAX_LENGTH,
    description:
      '(09/11/2026) Phần văn phong của system prompt AI viết hướng dẫn đóng gói. null = khôi phục mặc định. Phần lõi (số bước, SKU, khuôn JSON) cố định trong code.',
  })
  @IsOptional()
  @ValidateIf((o: UpdatePackingSettingsDto) => o.guide_style_prompt !== null)
  @IsString({ message: 'guide_style_prompt phải là chuỗi' })
  @Matches(/\S/, { message: 'guide_style_prompt không được để trống — gửi null để khôi phục mặc định' })
  @MaxLength(GUIDE_STYLE_PROMPT_MAX_LENGTH, {
    message: `guide_style_prompt tối đa ${String(GUIDE_STYLE_PROMPT_MAX_LENGTH)} ký tự`,
  })
  guide_style_prompt?: string | null;
}
