import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, Matches, Max, Min, ValidateNested,
} from 'class-validator';
import { CREATE_RACK_LIMITS, LAYOUT_LIMITS, SIDE_VALUES } from '../warehouse-layout';

export class RackTierDto {
  @ApiProperty({ example: 1, description: 'Số tầng, 1 = sát sàn' })
  @IsInt() @Min(1) @Max(LAYOUT_LIMITS.MAX_TIER)
  tier!: number;

  @ApiProperty({ example: 'L', description: 'Size của tầng — phải thuộc thang size của danh mục' })
  @IsString()
  size!: string;
}

/**
 * K2 — tạo 1 KỆ (1 bên của dãy, 1 số kệ) cùng toàn bộ ô bên trong, trong 1 lần gọi.
 * Số ô sinh ra = số tầng × cells_per_tier (tối đa 9 × 9 = 81) — thay cho
 * endpoint generate cũ không giới hạn khoảng (lỡ tay có thể sinh hàng nghìn kệ).
 */
export class CreateRackDto {
  @ApiProperty({ example: 'D1' })
  @Matches(/^D[1-5]$/, { message: 'Mỗi khu tối đa 5 dãy: aisle phải là D1..D5' }) // 09/12/2026 (CREATE_RACK_LIMITS)
  aisle!: string;

  @ApiProperty({ example: 'P', enum: SIDE_VALUES })
  @IsIn(SIDE_VALUES)
  side!: 'T' | 'P';

  @ApiProperty({ example: 2, description: 'Số thứ tự kệ ở bên đó của dãy (09/12/2026: tối đa 5 kệ mỗi bên)' })
  @IsInt() @Min(1) @Max(CREATE_RACK_LIMITS.MAX_BAY_PER_SIDE, { message: 'Mỗi bên dãy tối đa 5 kệ: bay 1..5' })
  bay!: number;

  @ApiProperty({ example: 'ATHUN', description: 'Danh mục CẤP 2 của kệ' })
  @Matches(/^[A-Z0-9]{2,12}$/)
  category_code!: string;

  @ApiProperty({ type: [RackTierDto], description: 'Mỗi tầng 1 size. Khuyến nghị: size bán chạy ở tầng 2-3 (tầm tay).' })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(LAYOUT_LIMITS.MAX_TIER)
  @ValidateNested({ each: true }) @Type(() => RackTierDto)
  tiers!: RackTierDto[];

  @ApiProperty({ example: 3, description: 'Số ô (thùng) mỗi tầng' })
  @IsInt() @Min(1) @Max(LAYOUT_LIMITS.MAX_CELL)
  cells_per_tier!: number;

  @ApiPropertyOptional({ example: ['DEN', 'TRANG', 'VANG'], description: 'Màu theo thứ tự ô 1..n, áp cho mọi tầng. Độ dài = cells_per_tier.' })
  @IsOptional() @IsArray() @ArrayMaxSize(LAYOUT_LIMITS.MAX_CELL)
  @Matches(/^[A-Z0-9]{2,10}$/, { each: true })
  cell_colors?: string[];

  @ApiProperty({ example: 30, description: 'Sức chứa mỗi ô (đơn vị sản phẩm). 07/12/2026 (10.15) — BẮT BUỘC. 10/12/2026 — khu lấy hàng 1–30, khu dự trữ 1–500 (service kiểm theo loại khu, lỗi WH_BIN_CAPACITY_LIMIT).' })
  @IsInt({ message: 'Nhập sức chứa mỗi ô (số nguyên 1–500; khu lấy hàng tối đa 30)' }) @Min(1) @Max(500)
  capacity_per_cell!: number;
}

/**
 * 10/10/2026 — xoá hẳn NGUYÊN KỆ hoặc NGUYÊN DÃY tạo nhầm trong 1 lần gọi
 * (tạo kệ là 1 lệnh thì xoá kệ cũng phải 1 lệnh — báo cáo Hải Phượng).
 *   - chỉ aisle            → cả dãy (mọi kệ, cả 2 bên)
 *   - aisle + side         → 1 bên của dãy
 *   - aisle + side + bay   → đúng 1 kệ (kệ chuẩn mới)
 *   - aisle + bay          → 1 kệ kiểu cũ (không có bên T/P)
 */
export class PurgeRackQueryDto {
  @ApiProperty({ example: 'D1', description: 'Mã dãy (kệ chuẩn mới D1..D99; kệ kiểu cũ dùng đúng mã dãy đang lưu)' })
  @Matches(/^[A-Za-z0-9]{1,10}$/, { message: 'aisle chỉ gồm chữ/số, tối đa 10 ký tự' })
  aisle!: string;

  @ApiPropertyOptional({ example: 'P', enum: SIDE_VALUES, description: 'Bên của dãy. Bỏ trống = cả 2 bên.' })
  @IsOptional() @IsIn(SIDE_VALUES)
  side?: 'T' | 'P';

  @ApiPropertyOptional({ example: 2, description: 'Số kệ. Bỏ trống = cả dãy (hoặc cả bên).' })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(LAYOUT_LIMITS.MAX_BAY)
  bay?: number;
}
