import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsMongoId, IsNumber, IsOptional, IsString, Max, Min, MinLength } from 'class-validator';
import { PRODUCT_CATEGORY_VALUES, ProductCategory } from '../../../common/enums/product-category.enum';
import { OUTER_REQUIREMENTS, type OuterRequirement } from '../../../common/enums/outer-requirement.enum';

/**
 * Kho/Admin nhập số đo THẬT sau khi gấp/bọc (giày đo nguyên hộp). Nếu
 * dùng túi zip: đo gói SAU KHI đã cho vào túi (và gập đôi nếu có).
 * Giữ đơn vị cm/kg như `dimension` đang lưu; engine tự đổi sang mm/g.
 */
export class ConfirmPackagingProfileDto {
  @ApiProperty({ example: 28, description: 'Chiều dài sau gấp/bọc (cm)' })
  @IsNumber({}, { message: 'length_cm phải là số' })
  @Min(0.1, { message: 'length_cm phải lớn hơn 0' })
  @Max(500, { message: 'length_cm không vượt quá 500 cm' })
  length_cm!: number;

  @ApiProperty({ example: 20, description: 'Chiều rộng sau gấp/bọc (cm)' })
  @IsNumber({}, { message: 'width_cm phải là số' })
  @Min(0.1, { message: 'width_cm phải lớn hơn 0' })
  @Max(500, { message: 'width_cm không vượt quá 500 cm' })
  width_cm!: number;

  @ApiProperty({
    required: false,
    example: 4,
    description:
      'Chiều cao (độ dày) sau gấp/bọc (cm). Quần áo được bỏ trống → BE tính từ GSM (PACKAGING_STANDARD §5.2); hàng khác bắt buộc.',
  })
  @IsOptional()
  @IsNumber({}, { message: 'height_cm phải là số' })
  @Min(0.1, { message: 'height_cm phải lớn hơn 0' })
  @Max(500, { message: 'height_cm không vượt quá 500 cm' })
  height_cm?: number;

  @ApiProperty({
    required: false,
    nullable: true,
    example: 180,
    description: 'GSM của vải (g/m², 1 lớp) — chỉ quần áo. Bỏ trống/null = GSM mặc định theo loại.',
  })
  @IsOptional()
  @IsNumber({}, { message: 'fabric_gsm phải là số' })
  @Min(20, { message: 'fabric_gsm tối thiểu 20' })
  @Max(1500, { message: 'fabric_gsm không vượt quá 1500' })
  fabric_gsm?: number | null;

  @ApiProperty({ example: 0.25, description: 'Khối lượng gồm lớp bọc (kg)' })
  @IsNumber({}, { message: 'weight_kg phải là số' })
  @Min(0.001, { message: 'weight_kg phải lớn hơn 0' })
  @Max(100, { message: 'weight_kg không vượt quá 100 kg' })
  weight_kg!: number;

  @ApiProperty({ example: false, description: 'Cần vật tư chống sốc' })
  @IsBoolean({ message: 'is_fragile phải là true/false' })
  is_fragile!: boolean;

  @ApiProperty({
    enum: ['any', 'upright_only'],
    example: 'any',
    description: 'any = xoay tự do 6 hướng; upright_only = chỉ xoay quanh trục đứng',
  })
  @IsIn(['any', 'upright_only'], { message: 'orientation_rule phải là any hoặc upright_only' })
  orientation_rule!: 'any' | 'upright_only';

  @ApiProperty({
    required: false,
    nullable: true,
    example: 1.5,
    description: 'Tải tối đa được đặt lên trên (kg). Bỏ trống/null = không cho đặt gì lên. Hàng dễ vỡ có khai mức này chỉ đỡ quần áo.',
  })
  @IsOptional()
  @IsNumber({}, { message: 'max_stack_load_kg phải là số' })
  @Min(0, { message: 'max_stack_load_kg không được âm' })
  max_stack_load_kg?: number | null;

  @ApiProperty({
    enum: PRODUCT_CATEGORY_VALUES,
    example: ProductCategory.T_SHIRT,
    description: 'Loại sản phẩm — dùng cho hình 3D và lời hướng dẫn đóng gói',
  })
  @IsIn(PRODUCT_CATEGORY_VALUES, { message: 'product_category không hợp lệ' })
  product_category!: ProductCategory;

  @ApiProperty({
    required: false,
    nullable: true,
    example: 'ZIP-M',
    description: 'Mã túi zip trong danh mục /packaging/bags. Bỏ trống/null = không dùng túi.',
  })
  @IsOptional()
  @IsString({ message: 'zip_bag_code phải là chuỗi' })
  @MinLength(1, { message: 'zip_bag_code không được rỗng' })
  zip_bag_code?: string | null;

  @ApiProperty({ required: false, example: true, description: 'Gập đôi túi sau khi cho hàng vào (chỉ có ý nghĩa khi có túi)' })
  @IsOptional()
  @IsBoolean({ message: 'zip_bag_folded phải là true/false' })
  zip_bag_folded?: boolean;

  @ApiProperty({
    required: false,
    example: true,
    description: 'Hàng mềm được gập đôi thêm khi cần để vừa thùng nhỏ hơn (engine tự tính số đo gập). Không áp cho giày.',
  })
  @IsOptional()
  @IsBoolean({ message: 'can_fold_in_half phải là true/false' })
  can_fold_in_half?: boolean;

  @ApiProperty({
    required: false,
    enum: OUTER_REQUIREMENTS,
    nullable: true,
    description:
      'Lớp vận chuyển: mailer_ok = đi túi niêm phong được, box_required = bắt buộc thùng. Bỏ trống/null = theo loại sản phẩm. Hàng dễ vỡ luôn vào thùng.',
  })
  @IsOptional()
  @IsIn(OUTER_REQUIREMENTS, { message: 'outer_requirement phải là mailer_ok hoặc box_required' })
  outer_requirement?: OuterRequirement | null;

  @ApiProperty({
    required: false,
    example: false,
    description: 'AOFP-763 — hàng có hộp hãng: luôn đóng kiện riêng, bọc thùng ngoài + xốp góc + băng keo chống bóc. Bỏ trống = false.',
  })
  @IsOptional()
  @IsBoolean({ message: 'has_brand_box phải là true/false' })
  has_brand_box?: boolean;

  @ApiProperty({
    required: false,
    nullable: true,
    example: 30,
    description: 'AOFP-763 — hàng mềm ép được bao nhiêu % thể tích khi đóng (1–60). Bỏ trống/null = không ép. Hàng dễ vỡ không ép.',
  })
  @IsOptional()
  @IsInt({ message: 'compressible_pct phải là số nguyên' })
  @Min(1, { message: 'compressible_pct tối thiểu 1' })
  @Max(60, { message: 'compressible_pct tối đa 60' })
  compressible_pct?: number | null;

  @ApiProperty({ required: false, example: false, description: 'AOFP-763 — có cạnh sắc / nhô góc: bọc xốp hơi riêng. Bỏ trống = false.' })
  @IsOptional()
  @IsBoolean({ message: 'has_sharp_edges phải là true/false' })
  has_sharp_edges?: boolean;

  @ApiPropertyOptional({
    example: '6745f0c2a1b2c3d4e5f60718',
    description:
      'AOFP-352 — mô hình 3D trong thư viện /product-models (quần áo phải dùng mô hình có bước gập). Bỏ trống = giữ mô hình đang gắn nếu hợp loại, không thì mô hình theo loại; không có → PM_MODEL_REQUIRED.',
  })
  @IsOptional()
  @IsMongoId({ message: 'model_id không hợp lệ' })
  model_id?: string;

  @ApiPropertyOptional({
    example: false,
    description:
      '07/12/2026 — số đo vượt ngưỡng bất thường của loại hàng (VD áo thun > 50 cm hoặc > 1 kg) thì BE trả 422 PM_UNUSUAL_MEASUREMENT kèm ngưỡng; người dùng xác nhận đúng thì gửi lại với true.',
  })
  @IsOptional()
  @IsBoolean({ message: 'confirm_unusual_size phải là true/false' })
  confirm_unusual_size?: boolean;
}

/** AOFP-352 — đổi mô hình cho SKU đã đo, không phải xác nhận lại số đo (R4). */
export class SetProductModelDto {
  @ApiProperty({ example: '6745f0c2a1b2c3d4e5f60718' })
  @IsMongoId({ message: 'model_id không hợp lệ' })
  model_id!: string;
}

/** `GET /product-master/package-fit` — số đo đang gõ trong form, cùng giới hạn với lúc lưu. */
export class PackageFitQueryDto {
  @ApiProperty({ enum: PRODUCT_CATEGORY_VALUES })
  @IsIn(PRODUCT_CATEGORY_VALUES, { message: 'product_category không hợp lệ' })
  product_category!: ProductCategory;

  @ApiProperty({ example: 30 })
  @Type(() => Number)
  @IsNumber({}, { message: 'length_cm phải là số' })
  @Min(0.1, { message: 'length_cm phải lớn hơn 0' })
  @Max(500, { message: 'length_cm không vượt quá 500 cm' })
  length_cm!: number;

  @ApiProperty({ example: 22 })
  @Type(() => Number)
  @IsNumber({}, { message: 'width_cm phải là số' })
  @Min(0.1, { message: 'width_cm phải lớn hơn 0' })
  @Max(500, { message: 'width_cm không vượt quá 500 cm' })
  width_cm!: number;

  @ApiPropertyOptional({ description: 'Trống = quần áo tính từ GSM.' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'height_cm phải là số' })
  @Min(0.1, { message: 'height_cm phải lớn hơn 0' })
  @Max(500, { message: 'height_cm không vượt quá 500 cm' })
  height_cm?: number;

  @ApiPropertyOptional({ description: 'Trống = GSM mặc định theo loại.' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'fabric_gsm phải là số' })
  @Min(20, { message: 'fabric_gsm tối thiểu 20' })
  @Max(1500, { message: 'fabric_gsm không vượt quá 1500' })
  fabric_gsm?: number;
}

/** `GET /product-master/:id/profile-suggestion` */
export class ProfileSuggestionQueryDto {
  @ApiProperty({ enum: PRODUCT_CATEGORY_VALUES })
  @IsIn(PRODUCT_CATEGORY_VALUES, { message: 'product_category không hợp lệ' })
  product_category!: ProductCategory;
}
