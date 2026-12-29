import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsMongoId,
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { MATERIAL_TYPES, type MaterialType } from '../engine/types';
import {
  MATERIAL_RULE_BASES,
  MATERIAL_RULE_SCOPES,
} from '../schemas/packaging-material-rules.schema';
import { SupplierReceiptEvidenceDto } from '../../receipt-ocr/dto/supplier-receipt-evidence.dto';
import { MATERIAL_INTAKE_CAPS } from '../../receipt-ocr/receipt-ocr.util';

/** 07/12/2026 (rà nhập bậy 10.10) — trần vật tư chèn (thật: 1–40 g, 200–1.000 đ mỗi đơn vị). */
export const MATERIAL_MAX_PRICE_PER_UNIT_VND = 100_000;
export const MATERIAL_MAX_WEIGHT_PER_UNIT_G = 1_000;

export class CreatePackagingMaterialDto {
  @ApiProperty({ example: 'FOAM-CORNER' })
  @IsString({ message: 'code phải là chuỗi' })
  @MinLength(1, { message: 'code không được để trống' })
  code!: string;

  @ApiProperty({ example: 'Góc xốp bảo vệ hộp giày' })
  @IsString({ message: 'name phải là chuỗi' })
  @MinLength(1, { message: 'name không được để trống' })
  name!: string;

  @ApiProperty({ enum: MATERIAL_TYPES, example: 'foam_corner' })
  @IsIn([...MATERIAL_TYPES], { message: 'type không hợp lệ' })
  type!: MaterialType;

  @ApiProperty({ example: 'cái', description: 'Đơn vị đếm' })
  @IsString({ message: 'unit phải là chuỗi' })
  @MinLength(1, { message: 'unit không được để trống' })
  unit!: string;

  @ApiProperty({ example: 8, description: 'Khối lượng 1 đơn vị (g)' })
  @IsInt({ message: 'weight_g_per_unit phải là số nguyên (g)' })
  @Min(0, { message: 'weight_g_per_unit không được âm' })
  @Max(MATERIAL_MAX_WEIGHT_PER_UNIT_G, { message: `weight_g_per_unit tối đa ${String(MATERIAL_MAX_WEIGHT_PER_UNIT_G)} g` })
  weight_g_per_unit!: number;

  @ApiProperty({ example: 500, description: 'Giá 1 đơn vị (VND)' })
  @IsInt({ message: 'price_vnd_per_unit phải là số nguyên' })
  @Min(0, { message: 'price_vnd_per_unit không được âm' })
  @Max(MATERIAL_MAX_PRICE_PER_UNIT_VND, { message: `price_vnd_per_unit tối đa ${String(MATERIAL_MAX_PRICE_PER_UNIT_VND)} đ` })
  price_vnd_per_unit!: number;

  @ApiPropertyOptional({
    example: 20,
    description: 'Còn ≤ mức này thì báo sắp hết (mặc định 20)',
  })
  @IsOptional()
  @IsInt({ message: 'reorder_level phải là số nguyên' })
  @Min(0, { message: 'reorder_level không được âm' })
  reorder_level?: number;

  @ApiPropertyOptional({ example: 'Kệ B-02', nullable: true })
  @IsOptional()
  @IsString({ message: 'storage_location phải là chuỗi' })
  @MaxLength(100, { message: 'storage_location tối đa 100 ký tự' }) // 07/12/2026 (rà nhập bậy 10.13) — giới hạn độ dài
  storage_location?: string | null;

  @ApiPropertyOptional({
    example: false,
    description:
      '(05/10/2026) true = thu hồi dùng lại được khi tháo kiện (góc xốp, túi khí còn nguyên). Mặc định false (dùng 1 lần).',
  })
  @IsOptional()
  @IsBoolean({ message: 'reusable phải là true/false' })
  reusable?: boolean;
}

export class UpdatePackagingMaterialDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString({ message: 'name phải là chuỗi' })
  @MinLength(1, { message: 'name không được để trống' })
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString({ message: 'unit phải là chuỗi' })
  @MinLength(1, { message: 'unit không được để trống' })
  unit?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt({ message: 'weight_g_per_unit phải là số nguyên (g)' })
  @Min(0, { message: 'weight_g_per_unit không được âm' })
  @Max(MATERIAL_MAX_WEIGHT_PER_UNIT_G, { message: `weight_g_per_unit tối đa ${String(MATERIAL_MAX_WEIGHT_PER_UNIT_G)} g` })
  weight_g_per_unit?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt({ message: 'price_vnd_per_unit phải là số nguyên' })
  @Min(0, { message: 'price_vnd_per_unit không được âm' })
  @Max(MATERIAL_MAX_PRICE_PER_UNIT_VND, { message: `price_vnd_per_unit tối đa ${String(MATERIAL_MAX_PRICE_PER_UNIT_VND)} đ` })
  price_vnd_per_unit?: number;

  @ApiPropertyOptional({
    description: 'false = ngừng dùng vật tư này (xóa mềm)',
  })
  @IsOptional()
  @IsBoolean({ message: 'is_active phải là true/false' })
  is_active?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt({ message: 'reorder_level phải là số nguyên' })
  @Min(0, { message: 'reorder_level không được âm' })
  reorder_level?: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString({ message: 'storage_location phải là chuỗi' })
  @MaxLength(100, { message: 'storage_location tối đa 100 ký tự' }) // 07/12/2026 (rà nhập bậy 10.13) — giới hạn độ dài
  storage_location?: string | null;

  @ApiPropertyOptional({
    example: false,
    description:
      '(05/10/2026) true = thu hồi dùng lại được khi tháo kiện (góc xốp, túi khí còn nguyên). Mặc định false (dùng 1 lần).',
  })
  @IsOptional()
  @IsBoolean({ message: 'reusable phải là true/false' })
  reusable?: boolean;

  // AOFP-881 — kích thước một đơn vị vật tư (tấm / tờ / cái). `height_cm` là ĐỘ DÀY một lớp: lớp lót đáy thùng dùng số này.
  @ApiPropertyOptional({ example: 40, description: 'Dài (cm) của một đơn vị.' })
  @IsOptional()
  @IsNumber({}, { message: 'length_cm phải là số' })
  @Min(1, { message: 'length_cm tối thiểu 1 cm' })
  @Max(500, { message: 'length_cm tối đa 500 cm' })
  length_cm?: number;

  @ApiPropertyOptional({ example: 30, description: 'Rộng (cm) của một đơn vị.' })
  @IsOptional()
  @IsNumber({}, { message: 'width_cm phải là số' })
  @Min(1, { message: 'width_cm tối thiểu 1 cm' })
  @Max(500, { message: 'width_cm tối đa 500 cm' })
  width_cm?: number;

  @ApiPropertyOptional({ example: 0.5, description: 'Độ dày (cm) của một lớp.' })
  @IsOptional()
  @IsNumber({}, { message: 'height_cm phải là số' })
  @Min(0.01, { message: 'height_cm (độ dày) tối thiểu 0,01 cm' })
  @Max(50, { message: 'height_cm (độ dày) tối đa 50 cm' })
  height_cm?: number;
}

/** Nhập thêm vật tư — tồn CHỈ đổi qua route này hoặc lúc pack. */
/** 11/11/2026 — kèm ảnh phiếu NCC (bắt buộc) + đối chiếu OCR, xem SupplierReceiptEvidenceDto. */
export class StockInPackagingMaterialDto extends SupplierReceiptEvidenceDto {
  @ApiProperty({ example: 200, description: 'Số đơn vị nhập thêm' })
  @IsInt({ message: 'quantity phải là số nguyên' })
  @Min(1, { message: 'quantity phải lớn hơn 0' })
  @Max(MATERIAL_INTAKE_CAPS.cushioning, { message: `Tối đa ${MATERIAL_INTAKE_CAPS.cushioning.toLocaleString('vi-VN')} đơn vị vật tư chèn mỗi lần nhập` }) // 07/12/2026 (10.6)
  quantity!: number;

  @ApiPropertyOptional({ example: 'PO-2026-0928' })
  @IsOptional()
  @IsString({ message: 'note phải là chuỗi' })
  @MaxLength(500, { message: 'note tối đa 500 ký tự' }) // 07/12/2026 (rà nhập bậy 10.13) — giới hạn độ dài
  note?: string;

  @ApiPropertyOptional({ description: 'AOFP-373 — kho nhận/xuất vật tư. Bỏ trống chỉ được khi hệ thống có đúng 1 kho đang dùng.' })
  @IsOptional()
  @IsMongoId({ message: 'warehouse_id phải là ObjectId hợp lệ' })
  warehouse_id?: string;
}

export class MaterialVoidBandDto {
  @ApiProperty({
    example: 0.5,
    description: 'Độ trống tối thiểu (0..1) để dải này áp dụng',
  })
  @IsNumber({}, { message: 'min_void_ratio phải là số' })
  @Min(0, { message: 'min_void_ratio không được âm' })
  @Max(1, { message: 'min_void_ratio tối đa 1' })
  min_void_ratio!: number;

  @ApiProperty({ example: 2 })
  @IsInt({ message: 'quantity phải là số nguyên' })
  @Min(0, { message: 'quantity không được âm' })
  quantity!: number;
}

export class MaterialRuleDto {
  @ApiProperty({ enum: MATERIAL_TYPES })
  @IsIn([...MATERIAL_TYPES], { message: 'material_type không hợp lệ' })
  material_type!: MaterialType;

  @ApiProperty({ enum: MATERIAL_RULE_SCOPES, description: 'Nhóm món luật xét' })
  @IsIn([...MATERIAL_RULE_SCOPES], { message: 'applies_to không hợp lệ' })
  applies_to!: (typeof MATERIAL_RULE_SCOPES)[number];

  @ApiPropertyOptional({
    example: 1,
    description: 'Luật chỉ áp dụng khi số món thuộc nhóm ≥ giá trị này',
  })
  @IsOptional()
  @IsInt({ message: 'min_units phải là số nguyên' })
  @Min(1, { message: 'min_units tối thiểu 1' })
  min_units?: number;

  @ApiProperty({ enum: MATERIAL_RULE_BASES })
  @IsIn([...MATERIAL_RULE_BASES], { message: 'basis không hợp lệ' })
  basis!: (typeof MATERIAL_RULE_BASES)[number];

  @ApiPropertyOptional({
    example: 4,
    description:
      'Hệ số (per_unit/per_extra_unit) hoặc số lượng cố định (per_carton)',
  })
  @IsOptional()
  @IsInt({ message: 'quantity phải là số nguyên' })
  @Min(0, { message: 'quantity không được âm' })
  quantity?: number;

  @ApiPropertyOptional({
    type: [MaterialVoidBandDto],
    description: 'Chỉ dùng cho basis = void_band',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10, { message: 'Tối đa 10 dải' })
  @ValidateNested({ each: true })
  @Type(() => MaterialVoidBandDto)
  void_bands?: MaterialVoidBandDto[];

  @ApiPropertyOptional({ example: 0.9, description: 'Chỉ dùng cho basis = void_fill: độ kín mục tiêu (hàng + chèn) / lòng thùng' })
  @ValidateIf((r: MaterialRuleDto) => r.basis === 'void_fill')
  @IsNumber({}, { message: 'target_fill_ratio phải là số' })
  @Min(0.1, { message: 'target_fill_ratio tối thiểu 0,1' })
  @Max(1, { message: 'target_fill_ratio tối đa 1' })
  target_fill_ratio?: number;

  @ApiPropertyOptional({ example: 800, description: 'Chỉ dùng cho basis = void_fill: thể tích 1 đơn vị lấp được (ml)' })
  @ValidateIf((r: MaterialRuleDto) => r.basis === 'void_fill')
  @IsInt({ message: 'unit_fill_ml phải là số nguyên (ml)' })
  @Min(1, { message: 'unit_fill_ml tối thiểu 1 ml' })
  unit_fill_ml?: number;
}

/** Lưu bộ luật mới (tạo version mới, bản cũ tắt). */
export class UpdateMaterialRulesDto {
  @ApiProperty({ type: [MaterialRuleDto] })
  @IsArray()
  @ArrayMaxSize(50, { message: 'Tối đa 50 luật' })
  @ValidateNested({ each: true })
  @Type(() => MaterialRuleDto)
  rules!: MaterialRuleDto[];
}
