import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Matches, Max, Min, ValidateIf } from 'class-validator';

/**
 * K2 — sửa 1 ô: sức chứa + thuộc tính đăng ký (danh mục/size/màu).
 * bin_code và vị trí vật lý KHÔNG sửa được (đã in nhãn).
 * 07/12/2026 (10.15) — ô BẮT BUỘC có sức chứa: không còn gửi `capacity: null` để bỏ giới hạn
 * (null → 400 "Ô phải có sức chứa"). Chỉ đổi sang số khác 1–500 (10/12/2026: khu lấy hàng ≤ 30, khu dự trữ ≤ 500 — service kiểm).
 */
export class UpdateBinDto {
  @ApiPropertyOptional({ example: 20, description: '10/12/2026 — khu lấy hàng 1–30, khu dự trữ 1–500. 07/12/2026 (10.15) — không nhận null (ô phải có sức chứa).' })
  @ValidateIf((o: { capacity?: unknown }) => o.capacity !== undefined)
  @IsInt({ message: 'Ô phải có sức chứa (số nguyên 1–500; khu lấy hàng tối đa 30)' }) @Min(1) @Max(500)
  capacity?: number;

  @ApiPropertyOptional({ example: 'ATHUN' })
  @IsOptional() @Matches(/^[A-Z0-9]{2,12}$/)
  designated_category_code?: string;

  @ApiPropertyOptional({ example: 'M' })
  @IsOptional() @IsString()
  designated_size?: string;

  @ApiPropertyOptional({ example: 'DEN', nullable: true })
  @IsOptional() @ValidateIf((_o, v) => v !== null) @Matches(/^[A-Z0-9]{2,10}$/)
  designated_color_code?: string | null;
}
