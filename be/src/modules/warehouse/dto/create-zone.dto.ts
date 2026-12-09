import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { ZONE_TYPES, type ZoneType } from '../schemas/warehouse-zone.schema';
import { TrimText } from './trim-text.transform';

export class CreateZoneDto {
  @ApiProperty({ example: 'KA', description: '🔄 K2: bắt buộc dạng K + 1 chữ hoa (KA..KZ). Khu cũ đã tạo giữ nguyên.' })
  @Matches(/^K[A-Z]$/, { message: 'zone_code phải dạng KA..KZ (chuẩn kho mới từ 26/09/2026)' })
  zone_code!: string;

  @ApiProperty({ example: 'Phụ kiện điện tử' })
  @TrimText() // 09/12/2026 — tên khu 2–60 ký tự, không toàn dấu cách
  @IsString()
  @MinLength(2, { message: 'Tên khu tối thiểu 2 ký tự' })
  @MaxLength(60, { message: 'Tên khu tối đa 60 ký tự' })
  zone_name!: string;

  @ApiPropertyOptional({ example: 'Khu chứa cáp sạc, tai nghe, phụ kiện nhỏ' })
  @IsOptional()
  @TrimText()
  @IsString()
  @MaxLength(500) // 07/12/2026 (rà nhập bậy 10.13) — giới hạn độ dài (khớp UpdateZoneDto)
  description?: string;

  @ApiPropertyOptional({ enum: ZONE_TYPES, default: 'pick', description: '06/12/2026 — pick = khu lấy hàng; reserve = khu dự trữ (hàng nguyên lô, bổ sung sang khu lấy hàng).' })
  @IsOptional()
  @IsIn(ZONE_TYPES, { message: 'zone_type chỉ nhận pick hoặc reserve' })
  zone_type?: ZoneType;
}
