import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsMongoId,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { SupplierReceiptEvidenceDto } from '../../receipt-ocr/dto/supplier-receipt-evidence.dto';
import { PACKAGING_MAX_PRICE_VND } from './packaging-box.dto';
import { MATERIAL_INTAKE_CAPS } from '../../receipt-ocr/receipt-ocr.util';

export class CreatePackagingBagDto {
  @ApiProperty({ example: 'ZIP-M' })
  @IsString({ message: 'code phải là chuỗi' })
  @MinLength(1, { message: 'code không được để trống' })
  code!: string;

  @ApiProperty({ example: 'Túi zip M 35×45 cm' })
  @IsString({ message: 'name phải là chuỗi' })
  @MinLength(1, { message: 'name không được để trống' })
  name!: string;

  @ApiProperty({ example: 350, description: 'Chiều rộng túi trải phẳng (mm)' })
  @IsInt({ message: 'width_mm phải là số nguyên (mm)' })
  @Min(1, { message: 'width_mm phải lớn hơn 0' })
  @Max(2000, { message: 'width_mm không vượt quá 2000 mm' })
  width_mm!: number;

  @ApiProperty({ example: 450, description: 'Chiều dài túi trải phẳng (mm)' })
  @IsInt({ message: 'length_mm phải là số nguyên (mm)' })
  @Min(1, { message: 'length_mm phải lớn hơn 0' })
  @Max(2000, { message: 'length_mm không vượt quá 2000 mm' })
  length_mm!: number;

  @ApiPropertyOptional({
    example: 800,
    nullable: true,
    description: 'Giá túi (VND)',
  })
  @IsOptional()
  @IsInt({ message: 'price_vnd phải là số nguyên' })
  @Min(0, { message: 'price_vnd không được âm' })
  @Max(PACKAGING_MAX_PRICE_VND, { message: `price_vnd tối đa ${String(PACKAGING_MAX_PRICE_VND)} đ` })
  price_vnd?: number | null;

  @ApiPropertyOptional({ example: 20, description: 'Mức cảnh báo tồn túi (mặc định 20)' })
  @IsOptional()
  @IsInt({ message: 'reorder_level phải là số nguyên' })
  @Min(0, { message: 'reorder_level không được âm' })
  reorder_level?: number;
}

export class UpdatePackagingBagDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString({ message: 'name phải là chuỗi' })
  @MinLength(1, { message: 'name không được để trống' })
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt({ message: 'width_mm phải là số nguyên (mm)' })
  @Min(1, { message: 'width_mm phải lớn hơn 0' })
  @Max(2000, { message: 'width_mm không vượt quá 2000 mm' })
  width_mm?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt({ message: 'length_mm phải là số nguyên (mm)' })
  @Min(1, { message: 'length_mm phải lớn hơn 0' })
  @Max(2000, { message: 'length_mm không vượt quá 2000 mm' })
  length_mm?: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt({ message: 'price_vnd phải là số nguyên' })
  @Min(0, { message: 'price_vnd không được âm' })
  @Max(PACKAGING_MAX_PRICE_VND, { message: `price_vnd tối đa ${String(PACKAGING_MAX_PRICE_VND)} đ` })
  price_vnd?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt({ message: 'reorder_level phải là số nguyên' })
  @Min(0, { message: 'reorder_level không được âm' })
  reorder_level?: number;

  @ApiPropertyOptional({ description: 'false = ngừng dùng túi này (xóa mềm)' })
  @IsOptional()
  @IsBoolean({ message: 'is_active phải là true/false' })
  is_active?: boolean;
}

/** 11/11/2026 — kèm ảnh phiếu NCC (bắt buộc) + đối chiếu OCR, xem SupplierReceiptEvidenceDto. */
export class StockInBagDto extends SupplierReceiptEvidenceDto {
  @ApiProperty({ example: 200, description: 'Số túi nhập thêm' })
  @IsInt({ message: 'quantity phải là số nguyên' })
  @Min(1, { message: 'quantity phải ≥ 1' })
  @Max(MATERIAL_INTAKE_CAPS.mailer, { message: `Tối đa ${MATERIAL_INTAKE_CAPS.mailer.toLocaleString('vi-VN')} túi mỗi lần nhập` }) // 07/12/2026 (10.6)
  quantity!: number;

  @ApiPropertyOptional({ description: 'Ghi chú nhập (nhà cung cấp, số phiếu...)' })
  @IsOptional()
  @IsString({ message: 'note phải là chuỗi' })
  @MaxLength(500, { message: 'note tối đa 500 ký tự' }) // 07/12/2026 (rà nhập bậy 10.13) — giới hạn độ dài
  note?: string;
  @ApiPropertyOptional({ description: 'AOFP-373 — kho nhận túi. Bỏ trống chỉ được khi hệ thống có đúng 1 kho đang dùng.' })
  @IsOptional()
  @IsMongoId({ message: 'warehouse_id phải là ObjectId hợp lệ' })
  warehouse_id?: string;
}
