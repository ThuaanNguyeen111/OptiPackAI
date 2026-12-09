import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { TrimText } from './trim-text.transform';

/**
 * K1 (26/09/2026) — `warehouse_code` KHÔNG có trong DTO -> ValidationPipe (forbidNonWhitelisted) trả 400 nếu
 * FE gửi lên: mã kho khóa sau khi tạo (đã in trên nhãn/tài liệu vận hành).
 * 09/12/2026 — sửa được tỉnh + quận (gửi cả 2 cùng lúc) và số nhà/đường; BE ghép lại địa chỉ đầy đủ.
 */
export class UpdateWarehouseDto {
  @ApiPropertyOptional({ example: 'Kho TP.HCM - Quận 7 (mở rộng)' })
  @IsOptional()
  @TrimText()
  @IsString()
  @MinLength(2, { message: 'Tên kho tối thiểu 2 ký tự' })
  @MaxLength(120, { message: 'Tên kho tối đa 120 ký tự' })
  warehouse_name?: string;

  @ApiPropertyOptional({ example: '456 Đường XYZ, Phường Tân Phú' })
  @IsOptional()
  @TrimText()
  @IsString()
  @MinLength(5, { message: 'Địa chỉ tối thiểu 5 ký tự' })
  @MaxLength(255, { message: 'Địa chỉ tối đa 255 ký tự' })
  address?: string;

  @ApiPropertyOptional({ example: '79' })
  @IsOptional()
  @Matches(/^\d{2}$/, { message: 'Chọn tỉnh/thành phố' })
  province_code?: string;

  @ApiPropertyOptional({ example: '778' })
  @IsOptional()
  @Matches(/^\d{3}$/, { message: 'Chọn quận/huyện' })
  district_code?: string;
}
