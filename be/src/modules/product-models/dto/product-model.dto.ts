import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { plainToInstance, Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  CREDIT_TYPES,
  MODEL_KINDS,
  MODEL_SOURCES,
  type CreditType,
  type ModelKind,
  type ModelSource,
  MATERIAL_MODEL_KINDS, MODEL_USED_FOR, type MaterialModelKind, type ModelUsedFor,
} from '../schemas/product-model.schema';
import { PRODUCT_CATEGORY_VALUES, type ProductCategory } from '../../../common/enums/product-category.enum';

export class ModelCreditDto {
  @ApiProperty({ enum: CREDIT_TYPES, description: 'self_made = tự dựng; supplier = nhà cung cấp gửi; external = tải từ nguồn ngoài' })
  @IsIn(CREDIT_TYPES, { message: 'credit.type phải là self_made, supplier hoặc external' })
  type!: CreditType;

  @ApiPropertyOptional({ nullable: true, example: 'https://sketchfab.com/…' })
  @IsOptional()
  @IsUrl({ require_protocol: true }, { message: 'credit.url phải là đường dẫn http(s)' })
  url?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'CC-BY-4.0' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  license?: string | null;
}

/** Multipart: `file` + các trường chữ dưới đây (credit gửi dạng chuỗi JSON). */
export class ModelFromPromptDto {
  @ApiProperty({ example: 'Đầm suông dài tay' })
  @IsString()
  @MinLength(2, { message: 'Mô tả tối thiểu 2 ký tự' })
  @MaxLength(300)
  prompt!: string;
}

export class UploadModelDto {
  @ApiProperty({ example: 'Mũ lưỡi trai thêu logo' })
  @IsString()
  @MinLength(2, { message: 'Tên mô hình tối thiểu 2 ký tự' })
  @MaxLength(80)
  name!: string;

  @ApiProperty({ enum: MODEL_KINDS, description: 'garment = quần áo (file phải có clip gập + túi zip); rigid = hàng cứng' })
  @IsIn(MODEL_KINDS, { message: 'kind phải là garment hoặc rigid' })
  kind!: ModelKind;

  @ApiProperty({ type: ModelCreditDto, description: 'Chuỗi JSON khi gửi multipart' })
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    try {
      // @Type chạy trước khi chuỗi được parse: phải tự đổi sang instance, không thì ValidateNested coi mọi trường là thừa.
      return plainToInstance(ModelCreditDto, JSON.parse(value) as object);
    } catch {
      return value;
    }
  })
  @ValidateNested()
  @Type(() => ModelCreditDto)
  credit!: ModelCreditDto;

  @ApiPropertyOptional({ enum: MODEL_USED_FOR, default: 'product' })
  @IsOptional()
  @IsIn(MODEL_USED_FOR, { message: 'used_for phải là product hoặc material' })
  used_for?: ModelUsedFor;

  @ApiPropertyOptional({ enum: MATERIAL_MODEL_KINDS, description: 'Bắt buộc khi used_for = material' })
  @IsOptional()
  @IsIn(MATERIAL_MODEL_KINDS, { message: 'material_kind phải là box, mailer hoặc cushioning' })
  material_kind?: MaterialModelKind;
}

export class UpdateModelDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({ type: ModelCreditDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ModelCreditDto)
  credit?: ModelCreditDto;
}

export class ListModelsQueryDto {
  @ApiPropertyOptional({ description: 'Tìm theo tên' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;

  @ApiPropertyOptional({ enum: MODEL_SOURCES })
  @IsOptional()
  @IsIn(MODEL_SOURCES)
  source?: ModelSource;

  @ApiPropertyOptional({ enum: ['active', 'retired', 'all'], default: 'active' })
  @IsOptional()
  @IsIn(['active', 'retired', 'all'])
  status?: 'active' | 'retired' | 'all';

  @ApiPropertyOptional({ enum: MODEL_USED_FOR })
  @IsOptional()
  @IsIn(MODEL_USED_FOR)
  used_for?: ModelUsedFor;

  @ApiPropertyOptional({ enum: MATERIAL_MODEL_KINDS })
  @IsOptional()
  @IsIn(MATERIAL_MODEL_KINDS)
  material_kind?: MaterialModelKind;

  @ApiPropertyOptional({ description: 'true = chỉ mô hình chưa SKU nào dùng' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === true || value === 'true')
  @IsBoolean()
  unused?: boolean;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

/** Đợt 2 — gắn một mô hình cho mọi SKU khớp bộ lọc (Admin). Cần ít nhất một bộ lọc. */
export class BulkAssignModelDto {
  @ApiPropertyOptional({ enum: PRODUCT_CATEGORY_VALUES, description: 'Chỉ SKU thuộc loại này' })
  @IsOptional()
  @IsIn(PRODUCT_CATEGORY_VALUES)
  product_category?: ProductCategory;

  @ApiPropertyOptional({ description: 'Chỉ SKU đang dùng mô hình này (thay mô hình A bằng B)' })
  @IsOptional()
  @IsMongoId()
  from_model_id?: string;

  @ApiPropertyOptional({ description: 'Mã SKU chứa chuỗi này' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;

  @ApiPropertyOptional({ default: false, description: 'true = chỉ đếm, không ghi' })
  @IsOptional()
  @IsBoolean()
  dry_run?: boolean;
}
