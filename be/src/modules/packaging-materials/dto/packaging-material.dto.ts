import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { PACKAGING_MATERIAL_KINDS, type PackagingMaterialKind } from '../schemas/packaging-material.schema';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsMongoId, ValidateIf, ValidateNested, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { SupplierReceiptEvidenceDto } from '../../receipt-ocr/dto/supplier-receipt-evidence.dto';
import { STOCK_POOLS, type StockPool } from '../schemas/packaging-stock.schema';
import { MATERIAL_INTAKE_CAPS } from '../../receipt-ocr/receipt-ocr.util';

export class CreatePackagingMaterialDto {
  @ApiProperty({ example: 'CTN-012' }) @Matches(/^[A-Z0-9-]{2,20}$/, { message: 'code 2-20 ký tự CHỮ HOA/số/gạch ngang' }) code!: string;
  @ApiProperty({ example: 'Thùng carton Medium 35x25x20' }) @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @ApiProperty({ enum: PACKAGING_MATERIAL_KINDS }) @IsIn(PACKAGING_MATERIAL_KINDS) kind!: PackagingMaterialKind;
  @ApiPropertyOptional({ example: 35 }) @IsOptional() @IsNumber() @Min(1) @Max(500) length_cm?: number;
  @ApiPropertyOptional({ example: 25 }) @IsOptional() @IsNumber() @Min(1) @Max(500) width_cm?: number;
  // AOFP-881 — vật liệu đệm khai độ dày ở đây (xốp hơi 0,5 cm, giấy lụa 0,01 cm) nên sàn là 0,01; thùng vẫn phải ≥ 1 cm (kiểm ở service).
  @ApiPropertyOptional({ example: 20 }) @IsOptional() @IsNumber() @Min(0.01) @Max(500) height_cm?: number;
  @ApiPropertyOptional({ example: 'Bubble Wrap', description: 'Vật liệu đệm: khớp material_type của gợi ý đóng gói' })
  @IsOptional() @IsString() @MaxLength(60) match_material_type?: string;
  @ApiProperty({ example: 6500 }) @IsInt() @Min(0) @Max(10_000_000) unit_cost_vnd!: number;
  @ApiPropertyOptional({ example: true }) @IsOptional() @IsBoolean() reusable?: boolean;
  @ApiPropertyOptional({ example: 3 }) @IsOptional() @IsInt() @Min(1) @Max(20) max_reuse_cycles?: number;
  @ApiPropertyOptional({ example: 8, description: 'Túi niêm phong: khối lượng 1 túi (g) — bắt buộc khi kind = mailer' })
  @IsOptional() @IsInt() @Min(0) @Max(2000) tare_g?: number;
  @ApiPropertyOptional({ example: 3000, description: 'Túi niêm phong: tải hàng tối đa (g), mặc định 3000' })
  @IsOptional() @IsInt() @Min(1) @Max(30_000) max_load_g?: number;
  @ApiPropertyOptional({ example: '0201', description: 'Thùng: mã kiểu FEFCO (4 chữ số)' })
  @IsOptional() @Matches(/^\d{4}$/, { message: 'fefco_code là 4 chữ số, VD 0201' }) fefco_code?: string;
  @ApiPropertyOptional({ example: 3, description: 'Thùng: số lớp giấy (3, 5, 7)' }) @IsOptional() @IsIn([3, 5, 7]) ply?: number;
}

/** Không sửa được code/kind/kích thước (đã gắn với gợi ý đóng gói và lịch sử). */
export class UpdatePackagingMaterialDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(10_000_000) unit_cost_vnd?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() reusable?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(20) max_reuse_cycles?: number;
  /** 08/11/2026 — ngưỡng cảnh báo tồn (tồn dùng được ≤ mức này → cảnh báo; báo sớm từ ngưỡng + 20%). */
  @ApiPropertyOptional({ example: 50 }) @IsOptional() @IsInt() @Min(0) @Max(1_000_000) reorder_level?: number;
  @ApiPropertyOptional({ example: '0201' }) @IsOptional() @Matches(/^\d{4}$/, { message: 'fefco_code là 4 chữ số, VD 0201' }) fefco_code?: string;
  @ApiPropertyOptional({ example: 3 }) @IsOptional() @IsIn([3, 5, 7]) ply?: number;
  /** AOFP-881 — kích thước một đơn vị vật liệu đệm (tấm / tờ / cái). CHỈ vật liệu đệm sửa được; thùng và túi phải tạo mã mới. */
  @ApiPropertyOptional({ example: 40, description: 'Dài (cm) của một đơn vị vật liệu đệm.' }) @IsOptional() @IsNumber() @Min(1) @Max(500) length_cm?: number;
  @ApiPropertyOptional({ example: 30, description: 'Rộng (cm) của một đơn vị vật liệu đệm.' }) @IsOptional() @IsNumber() @Min(1) @Max(500) width_cm?: number;
  @ApiPropertyOptional({ example: 0.5, description: 'Độ dày (cm) của một lớp vật liệu đệm; lớp lót đáy thùng dùng số này.' }) @IsOptional() @IsNumber() @Min(0.01) @Max(50) height_cm?: number;
}

export class PurchasePackagingDto extends SupplierReceiptEvidenceDto {
  // 07/12/2026 (10.6) — trần chung 10.000; service áp trần theo loại (thùng 2.000, túi 5.000, vật tư chèn 10.000).
  @ApiProperty({ example: 100 }) @IsInt() @Min(1) @Max(MATERIAL_INTAKE_CAPS.cushioning, { message: `Tối đa ${MATERIAL_INTAKE_CAPS.cushioning.toLocaleString('vi-VN')} mỗi lần nhập` }) quantity!: number;
  @ApiPropertyOptional({ example: 'Nhập từ NCC Bao Bì Sài Gòn' }) @IsOptional() @IsString() @MaxLength(500) note?: string;

  @ApiPropertyOptional({ description: 'AOFP-373 — kho nhận/xuất vật tư. Bỏ trống chỉ được khi hệ thống có đúng 1 kho đang dùng.' })
  @IsOptional()
  @IsMongoId({ message: 'warehouse_id phải là ObjectId hợp lệ' })
  warehouse_id?: string;
}

/** Dùng trong form kiểm hàng hoàn (G3) — kiểm luôn thùng/xốp đi kèm. */
export class PackagingInspectionLineDto {
  @ApiProperty({ example: 'CTN-009' }) @IsString() @MaxLength(20) material_code!: string;
  @ApiProperty({ example: 1 }) @IsInt() @Min(1) @Max(1000) quantity!: number;
  @ApiProperty({ enum: ['A', 'B', 'C'], description: 'A: dùng lại được (nhập vào tồn) · C: không dùng được (bỏ). Web chỉ gửi A/C; B (dùng nội bộ) còn nhận cho app mobile' }) @IsIn(['A', 'B', 'C']) grade!: 'A' | 'B' | 'C';
  @ApiPropertyOptional({ example: 1, description: 'Số lần đã tái sử dụng ghi trên nắp thùng (R1, R2...). Không ghi = 0' })
  @IsOptional() @IsInt() @Min(0) @Max(50) reuse_cycle_seen?: number;
  @ApiPropertyOptional({ example: true, description: 'BẮT BUỘC true khi dùng lại được (A) — nhãn cũ chứa tên/SĐT/địa chỉ khách trước' })
  @IsOptional() @IsBoolean() old_label_removed?: boolean;

  @ApiPropertyOptional({ description: 'AOFP-373 — kho nhận/xuất vật tư. Bỏ trống chỉ được khi hệ thống có đúng 1 kho đang dùng.' })
  @IsOptional()
  @IsMongoId({ message: 'warehouse_id phải là ObjectId hợp lệ' })
  warehouse_id?: string;
}

/** Vật liệu nhân viên THỰC TẾ đã dùng khi đóng gói (khai ở bước pack). */
export class MaterialUsedDto {
  @ApiProperty({ example: 'CTN-011' }) @IsString() @MaxLength(20) material_code!: string;
  @ApiProperty({ example: 1 }) @IsInt() @Min(1) @Max(100) quantity!: number;
  @ApiProperty({ enum: ['new', 'reused'], description: 'Lấy từ kệ vật liệu mới hay kệ tái sử dụng' }) @IsIn(['new', 'reused']) condition!: 'new' | 'reused';
}

export class InternalUseDto {
  @ApiProperty({ example: 5 }) @IsInt() @Min(1) @Max(100000) quantity!: number;
  @ApiProperty({ example: 'Làm thùng chia hàng khu KA' }) @IsString() @MinLength(3) @MaxLength(300) purpose!: string;

  @ApiPropertyOptional({ description: 'AOFP-373 — kho nhận/xuất vật tư. Bỏ trống chỉ được khi hệ thống có đúng 1 kho đang dùng.' })
  @IsOptional()
  @IsMongoId({ message: 'warehouse_id phải là ObjectId hợp lệ' })
  warehouse_id?: string;
}

export class MaterialsUsedListDto {
  @ApiPropertyOptional({ type: [MaterialUsedDto] })
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => MaterialUsedDto)
  materials_used?: MaterialUsedDto[];
}

/** 27/11/2026 — gắn mô hình 3D (thư viện /product-models) cho vật tư; null = về hình mặc định. */
export class SetMaterialModelDto {
  @ApiProperty({ nullable: true, example: '665f1c2e9b1e8a0012345678' })
  @ValidateIf((_o, v) => v !== null)
  @IsMongoId({ message: 'model_id không hợp lệ' })
  model_id!: string | null;
}

/** 27/11/2026 — cấu hình hình 3D của một mã vật tư (màu, độ đục túi zip, gập, chuyển động, tốc độ). */
export class SetMaterialLookDto {
  @ApiProperty({ nullable: true, example: '#b98a55' })
  @ValidateIf((_o, v) => v !== null)
  @Matches(/^#[0-9a-fA-F]{6}$/, { message: 'color phải dạng #rrggbb' })
  color!: string | null;

  @ApiProperty({ nullable: true, example: 0.4 })
  @ValidateIf((_o, v) => v !== null)
  @IsNumber() @Min(0.1) @Max(1)
  opacity!: number | null;

  @ApiProperty() @IsBoolean() fold!: boolean;
  @ApiProperty() @IsBoolean() animate!: boolean;

  @ApiProperty({ example: 1 })
  @IsNumber() @Min(0.25) @Max(3)
  speed!: number;
}

/** AOFP-373 — chuyển vật tư giữa 2 kho (không phiếu NCC; tổng tồn không đổi). */
export class TransferPackagingDto {
  @ApiProperty() @IsMongoId({ message: 'from_warehouse_id phải là ObjectId hợp lệ' }) from_warehouse_id!: string;
  @ApiProperty() @IsMongoId({ message: 'to_warehouse_id phải là ObjectId hợp lệ' }) to_warehouse_id!: string;
  @ApiProperty({ enum: STOCK_POOLS, description: 'Ngăn chuyển: qty_new (mới) · qty_reused (tái sử dụng) · qty_internal (nội bộ)' })
  @IsIn(STOCK_POOLS) pool!: StockPool;
  @ApiProperty({ example: 20 }) @IsInt() @Min(1) @Max(1_000_000) quantity!: number;
  @ApiPropertyOptional({ example: 'Kho B thiếu thùng' }) @IsOptional() @IsString() @MaxLength(500) note?: string;
}
