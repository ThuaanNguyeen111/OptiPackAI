import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Matches, Max, Min, ValidateIf } from 'class-validator';

/**
 * K2 — sửa 1 ô: sức chứa + thuộc tính đăng ký (danh mục/size/màu).
 * bin_code và vị trí vật lý KHÔNG sửa được (đã in nhãn).
 * 07/12/2026 (10.15) — ô BẮT BUỘC có sức chứa: không còn gửi `capacity: null` để bỏ giới hạn
 * (null → 400 "Ô phải có sức chứa"). Chỉ đổi sang số khác 1–100.000.
 */
export class UpdateBinDto {
  @ApiPropertyOptional({ example: 40, description: '1–100.000. 07/12/2026 (10.15) — không nhận null (ô phải có sức chứa).' })
  @ValidateIf((o: { capacity?: unknown }) => o.capacity !== undefined)
  @IsInt({ message: 'Ô phải có sức chứa (số nguyên 1–100.000)' }) @Min(1) @Max(100000)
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
