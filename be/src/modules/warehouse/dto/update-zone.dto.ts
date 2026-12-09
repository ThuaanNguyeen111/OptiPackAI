import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { ZONE_TYPES, type ZoneType } from '../schemas/warehouse-zone.schema';
import { TrimText } from './trim-text.transform';

/**
 * K1 (26/09/2026) — CHỈ cho sửa tên + mô tả. `zone_code` KHÔNG sửa được:
 * nó nằm trong mọi bin_code của khu (VD "A-03-01-01") đã in nhãn dán lên
 * kệ thật — đổi mã trên hệ thống mà nhãn vẫn cũ thì nhân viên đi nhầm chỗ.
 */
export class UpdateZoneDto {
  @ApiPropertyOptional({ example: 'Phụ kiện điện thoại' })
  @IsOptional()
  @TrimText()
  @IsString()
  @MinLength(2, { message: 'Tên khu tối thiểu 2 ký tự' })
  @MaxLength(60, { message: 'Tên khu tối đa 60 ký tự' }) // 09/12/2026 — khớp CreateZoneDto
  zone_name?: string;

  @ApiPropertyOptional({ example: 'Khu chứa ốp lưng, cáp sạc' })
  @IsOptional()
  @TrimText()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ enum: ZONE_TYPES, description: '06/12/2026 — pick = khu lấy hàng; reserve = khu dự trữ.' })
  @IsOptional()
  @IsIn(ZONE_TYPES, { message: 'zone_type chỉ nhận pick hoặc reserve' })
  zone_type?: ZoneType;
}
