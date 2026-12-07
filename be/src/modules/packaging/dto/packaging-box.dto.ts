import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsMongoId,
  IsBoolean,
  IsIn,
  IsInt,
  Matches,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { SupplierReceiptEvidenceDto } from '../../receipt-ocr/dto/supplier-receipt-evidence.dto';
import { MATERIAL_INTAKE_CAPS } from '../../receipt-ocr/receipt-ocr.util';

/** 07/12/2026 (rà nhập bậy 10.10) — trần số liệu danh mục thùng/túi (thùng thật: vỏ 60–380 g, tải 5–20 kg, giá 2.100–8.000 đ). */
export const PACKAGING_MAX_PRICE_VND = 1_000_000;
export const BOX_MAX_TARE_G = 5_000;
export const BOX_MAX_LOAD_G = 50_000;

export class BoxDimensionsMmDto {
  @ApiProperty({ example: 300 })
  @IsInt({ message: 'length_mm phải là số nguyên (mm)' })
  @Min(1, { message: 'length_mm phải lớn hơn 0' })
  @Max(5000, { message: 'length_mm không vượt quá 5000 mm' })
  length_mm!: number;

  @ApiProperty({ example: 200 })
  @IsInt({ message: 'width_mm phải là số nguyên (mm)' })
  @Min(1, { message: 'width_mm phải lớn hơn 0' })
  @Max(5000, { message: 'width_mm không vượt quá 5000 mm' })
  width_mm!: number;

  @ApiProperty({ example: 100 })
  @IsInt({ message: 'height_mm phải là số nguyên (mm)' })
  @Min(1, { message: 'height_mm phải lớn hơn 0' })
  @Max(5000, { message: 'height_mm không vượt quá 5000 mm' })
  height_mm!: number;
}

export class CreatePackagingBoxDto {
  @ApiProperty({ example: 'CARTON-M' })
  @IsString({ message: 'code phải là chuỗi' })
  @MinLength(1, { message: 'code không được để trống' })
  code!: string;

  @ApiProperty({ example: 'Thùng carton M 3 lớp' })
  @IsString({ message: 'name phải là chuỗi' })
  @MinLength(1, { message: 'name không được để trống' })
  name!: string;

  @ApiProperty({
    type: BoxDimensionsMmDto,
    description: 'Lòng thùng dùng được để xếp (mm)',
  })
  @ValidateNested()
  @Type(() => BoxDimensionsMmDto)
  inner!: BoxDimensionsMmDto;

  @ApiProperty({
    type: BoxDimensionsMmDto,
    description: 'Kích thước ngoài (mm), phải ≥ lòng thùng',
  })
  @ValidateNested()
  @Type(() => BoxDimensionsMmDto)
  outer!: BoxDimensionsMmDto;

  @ApiProperty({ example: 150, description: 'Cân bì thùng rỗng (g)' })
  @IsInt({ message: 'tare_g phải là số nguyên (g)' })
  @Min(0, { message: 'tare_g không được âm' })
  @Max(BOX_MAX_TARE_G, { message: `tare_g tối đa ${String(BOX_MAX_TARE_G)} g` })
  tare_g!: number;

  @ApiProperty({ example: 10000, description: 'Tải hàng tối đa (g)' })
  @IsInt({ message: 'max_load_g phải là số nguyên (g)' })
  @Min(1, { message: 'max_load_g phải lớn hơn 0' })
  @Max(BOX_MAX_LOAD_G, { message: `max_load_g tối đa ${String(BOX_MAX_LOAD_G)} g` })
  max_load_g!: number;

  @ApiPropertyOptional({
    example: 4500,
    nullable: true,
    description: 'Giá thùng (VND)',
  })
  @IsOptional()
  @IsInt({ message: 'price_vnd phải là số nguyên' })
  @Min(0, { message: 'price_vnd không được âm' })
  @Max(PACKAGING_MAX_PRICE_VND, { message: `price_vnd tối đa ${String(PACKAGING_MAX_PRICE_VND)} đ` })
  price_vnd?: number | null;

  @ApiPropertyOptional({
    example: 10,
    description: 'Còn ≤ mức này thì báo sắp hết (mặc định 10)',
  })
  @IsOptional()
  @IsInt({ message: 'reorder_level phải là số nguyên' })
  @Min(0, { message: 'reorder_level không được âm' })
  reorder_level?: number;

  @ApiPropertyOptional({
    example: 'Kệ A-01',
    nullable: true,
    description: 'Vị trí để thùng trong kho',
  })
  @IsOptional()
  @IsString({ message: 'storage_location phải là chuỗi' })
  @MaxLength(100, { message: 'storage_location tối đa 100 ký tự' }) // 07/12/2026 (rà nhập bậy 10.13) — giới hạn độ dài
  storage_location?: string | null;

  @ApiPropertyOptional({ example: '0201', nullable: true, description: 'AOFP-346: kiểu thùng theo mã FEFCO (4 chữ số)' })
  @IsOptional()
  @Matches(/^\d{4}$/, { message: 'fefco_code là 4 chữ số, VD 0201' })
  fefco_code?: string | null;

  @ApiPropertyOptional({ example: 3, nullable: true, description: 'AOFP-346: số lớp giấy (3, 5, 7)' })
  @IsOptional()
  @IsIn([3, 5, 7], { message: 'ply là 3, 5 hoặc 7' })
  ply?: number | null;
}

export class UpdatePackagingBoxDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString({ message: 'name phải là chuỗi' })
  @MinLength(1, { message: 'name không được để trống' })
  name?: string;

  @ApiPropertyOptional({ type: BoxDimensionsMmDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => BoxDimensionsMmDto)
  inner?: BoxDimensionsMmDto;

  @ApiPropertyOptional({ type: BoxDimensionsMmDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => BoxDimensionsMmDto)
  outer?: BoxDimensionsMmDto;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt({ message: 'tare_g phải là số nguyên (g)' })
  @Min(0, { message: 'tare_g không được âm' })
  @Max(BOX_MAX_TARE_G, { message: `tare_g tối đa ${String(BOX_MAX_TARE_G)} g` })
  tare_g?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt({ message: 'max_load_g phải là số nguyên (g)' })
  @Min(1, { message: 'max_load_g phải lớn hơn 0' })
  @Max(BOX_MAX_LOAD_G, { message: `max_load_g tối đa ${String(BOX_MAX_LOAD_G)} g` })
  max_load_g?: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt({ message: 'price_vnd phải là số nguyên' })
  @Min(0, { message: 'price_vnd không được âm' })
  @Max(PACKAGING_MAX_PRICE_VND, { message: `price_vnd tối đa ${String(PACKAGING_MAX_PRICE_VND)} đ` })
  price_vnd?: number | null;

  @ApiPropertyOptional({
    description: 'false = ngừng dùng thùng này (xóa mềm)',
  })
  @IsOptional()
  @IsBoolean({ message: 'is_active phải là true/false' })
  is_active?: boolean;

  @ApiPropertyOptional({
    example: 10,
    description: 'Còn ≤ mức này thì báo sắp hết',
  })
  @IsOptional()
  @IsInt({ message: 'reorder_level phải là số nguyên' })
  @Min(0, { message: 'reorder_level không được âm' })
  reorder_level?: number;

  @ApiPropertyOptional({
    example: 'Kệ A-01',
    nullable: true,
    description: 'Vị trí để thùng trong kho',
  })
  @IsOptional()
  @IsString({ message: 'storage_location phải là chuỗi' })
  @MaxLength(100, { message: 'storage_location tối đa 100 ký tự' }) // 07/12/2026 (rà nhập bậy 10.13) — giới hạn độ dài
  storage_location?: string | null;

  @ApiPropertyOptional({ example: '0201', nullable: true, description: 'AOFP-346: kiểu thùng theo mã FEFCO (4 chữ số)' })
  @IsOptional()
  @Matches(/^\d{4}$/, { message: 'fefco_code là 4 chữ số, VD 0201' })
  fefco_code?: string | null;

  @ApiPropertyOptional({ example: 3, nullable: true, description: 'AOFP-346: số lớp giấy (3, 5, 7)' })
  @IsOptional()
  @IsIn([3, 5, 7], { message: 'ply là 3, 5 hoặc 7' })
  ply?: number | null;
}

/**
 * MỚI (22/09/2026) — nhập thêm thùng. Tồn CHỈ đổi qua route này hoặc
 * lúc pack (mỗi lần 1 dòng sổ), PATCH không sửa trực tiếp.
 */
/** 11/11/2026 — kèm ảnh phiếu NCC (bắt buộc) + đối chiếu OCR, xem SupplierReceiptEvidenceDto. */
export class StockInPackagingBoxDto extends SupplierReceiptEvidenceDto {
  @ApiProperty({ example: 50, description: 'Số thùng nhập thêm' })
  @IsInt({ message: 'quantity phải là số nguyên' })
  @Min(1, { message: 'quantity phải lớn hơn 0' })
  @Max(MATERIAL_INTAKE_CAPS.box, { message: `Tối đa ${MATERIAL_INTAKE_CAPS.box.toLocaleString('vi-VN')} thùng mỗi lần nhập` }) // 07/12/2026 (10.6)
  quantity!: number;

  @ApiPropertyOptional({
    example: 'PO-2026-0922',
    description: 'Ghi chú (mã phiếu nhập...)',
  })
  @IsOptional()
  @IsString({ message: 'note phải là chuỗi' })
  @MaxLength(500, { message: 'note tối đa 500 ký tự' }) // 07/12/2026 (rà nhập bậy 10.13) — giới hạn độ dài
  note?: string;

  @ApiPropertyOptional({ description: 'AOFP-373 — kho nhận/xuất vật tư. Bỏ trống chỉ được khi hệ thống có đúng 1 kho đang dùng.' })
  @IsOptional()
  @IsMongoId({ message: 'warehouse_id phải là ObjectId hợp lệ' })
  warehouse_id?: string;
}
