import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Type } from 'class-transformer';
import { MarketplacePlatform } from '../../marketplace-integration/enums/platform.enum';
import { TrimText } from '../../warehouse/dto/trim-text.transform';

export class CreateColorDto {
  @ApiProperty({ example: 'DEN' }) @Matches(/^[A-Z]{2,10}$/, { message: 'code 2-10 CHỮ HOA không dấu' }) code!: string;
  @ApiProperty({ example: 'Đen' }) @IsString() @MinLength(1) @MaxLength(40) name!: string;
  @ApiPropertyOptional({ example: '#000000' }) @IsOptional() @Matches(/^#[0-9A-Fa-f]{6}$/) hex?: string;
}
export class UpdateColorDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(40) name?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^#[0-9A-Fa-f]{6}$/) hex?: string;
}

class SkuAttrs {
  @ApiPropertyOptional({ example: 'Áo thun basic đen size M' }) @IsOptional() @TrimText() @IsString() @MinLength(2, { message: 'Tên SKU tối thiểu 2 ký tự (không tính khoảng trắng đầu/cuối)' }) @MaxLength(150, { message: 'Tên SKU tối đa 150 ký tự' }) name?: string;
  @ApiPropertyOptional({ enum: ['nam', 'nu', 'unisex'] }) @IsOptional() @IsIn(['nam', 'nu', 'unisex']) gender?: 'nam' | 'nu' | 'unisex';
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0.1) @Max(500) length_cm?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0.1) @Max(500) width_cm?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0.1) @Max(500) height_cm?: number;
  // 07/12/2026 (rà nhập bậy 10.8, cách a) — hạ từ 200 kg về 100 kg cho khớp hồ sơ đóng gói; ngưỡng theo loại hàng kiểm ở bước xác nhận hồ sơ đóng gói.
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0.001) @Max(100, { message: 'weight_kg tối đa 100 kg' }) weight_kg?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() is_fragile?: boolean;
}

export class CreateMasterSkuDto extends SkuAttrs {
  @ApiProperty({ example: 'ATHUN', description: 'Danh mục CẤP 2' }) @Matches(/^[A-Z0-9]{2,12}$/) category_code!: string;
  @ApiProperty({ example: 5, description: 'Số mẫu 1..999 -> ghép thành 005' }) @IsInt() @Min(1) @Max(999) model_no!: number;
  @ApiProperty({ example: 'DEN' }) @Matches(/^[A-Z]{2,10}$/) color_code!: string;
  @ApiProperty({ example: 'M', description: 'Phải thuộc thang size của danh mục' }) @Matches(/^[A-Z0-9.]{1,6}$/) size!: string;
  @ApiProperty({ example: 'Áo thun basic đen size M' }) @TrimText() @IsString() @MinLength(2, { message: 'Tên SKU tối thiểu 2 ký tự (không tính khoảng trắng đầu/cuối)' }) @MaxLength(150, { message: 'Tên SKU tối đa 150 ký tự' }) declare name: string;
}

/** Chỉ sửa được thuộc tính mô tả. Mã + danh mục/mẫu/màu/size KHÓA — sai thì dùng "Thay thế SKU". */
export class UpdateMasterSkuDto extends SkuAttrs {}

/** Thay thế: tạo SKU mới (đổi 1 hoặc nhiều thành phần), chuyển liên kết sàn, khóa SKU cũ. */
/**
 * 20/12/2026 — Thay thế chỉ đổi DANH MỤC và/hoặc SỐ MẪU. Màu / size là món hàng khác
 * (gửi khác mã cũ → 400 MSKU_REPLACE_COLOR_SIZE_LOCKED). 2 trường giữ để client cũ
 * gửi đúng giá trị hiện tại không bị 400 do whitelist.
 */
class ReplaceTarget {
  @ApiPropertyOptional({ example: 'ATHUN', description: 'Danh mục CẤP 2 mới' }) @IsOptional() @Matches(/^[A-Z0-9]{2,12}$/, { message: 'Mã danh mục 2-12 ký tự CHỮ HOA/số' }) category_code?: string;
  @ApiPropertyOptional({ example: 6, description: 'Số mẫu mới 1..999' }) @IsOptional() @Type(() => Number) @IsInt({ message: 'Số mẫu phải là số nguyên' }) @Min(1, { message: 'Số mẫu từ 1 đến 999' }) @Max(999, { message: 'Số mẫu từ 1 đến 999' }) model_no?: number;
}

export class ReplaceCheckQueryDto extends ReplaceTarget {}

export class ReplaceMasterSkuDto extends ReplaceTarget {
  @ApiPropertyOptional({ description: 'KHÔNG đổi được — chỉ nhận đúng màu hiện tại' }) @IsOptional() @Matches(/^[A-Z]{2,10}$/) color_code?: string;
  @ApiPropertyOptional({ description: 'KHÔNG đổi được — chỉ nhận đúng size hiện tại' }) @IsOptional() @Matches(/^[A-Z0-9.]{1,6}$/) size?: string;
  @ApiProperty({ example: 'Đặt nhầm số mẫu' }) @TrimText() @IsString() @MinLength(3, { message: 'Lý do tối thiểu 3 ký tự (không tính khoảng trắng đầu/cuối)' }) @MaxLength(300, { message: 'Lý do tối đa 300 ký tự' }) reason!: string;
}

export class CreateMappingDto {
  @ApiProperty({ enum: MarketplacePlatform }) @IsEnum(MarketplacePlatform) platform!: MarketplacePlatform;
  @ApiProperty({ example: '201171264532' }) @IsString() @MaxLength(60) shop_id!: string;
  @ApiProperty({ example: 'ATD-M-01', description: 'Chọn từ danh sách SKU sàn đã đồng bộ (GET /master-skus/unmapped-seller-skus)' })
  @IsString() @MinLength(1) @MaxLength(100) seller_sku!: string;
}
