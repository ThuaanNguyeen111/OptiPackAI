import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { TrimText } from './trim-text.transform';

/**
 * 09/12/2026 — tạo kho: chọn Tỉnh/TP → Quận/Huyện (GET warehouse-locations/provinces …), gõ số nhà + đường.
 * Mã kho BE tự sinh WH-{viết tắt tỉnh}-{số} (VD WH-HCM-001). FE có thể gửi lại mã đã xem trước
 * (GET warehouse-locations/next-code) — mã đó vừa bị kho khác lấy thì 409 WH_WAREHOUSE_CODE_IN_USE ngay.
 */
export class CreateWarehouseDto {
  @ApiPropertyOptional({ example: 'WH-HCM-001', description: 'Bỏ trống = BE tự sinh. Gửi thì phải đúng dạng và đúng viết tắt của tỉnh đã chọn.' })
  @IsOptional()
  @TrimText()
  @Matches(/^WH-[A-Z]{2,3}-\d{3}$/, { message: 'Mã kho phải dạng WH-XXX-001 (chữ in hoa)' })
  warehouse_code?: string;

  @ApiProperty({ example: 'Kho TP.HCM - Quận 7' })
  @TrimText()
  @IsString()
  @MinLength(2, { message: 'Tên kho tối thiểu 2 ký tự' })
  @MaxLength(120, { message: 'Tên kho tối đa 120 ký tự' })
  warehouse_name!: string;

  @ApiProperty({ example: '79', description: 'Mã tỉnh/TP (GSO, 2 số) — lấy từ GET warehouse-locations/provinces.' })
  @Matches(/^\d{2}$/, { message: 'Chọn tỉnh/thành phố' })
  province_code!: string;

  @ApiProperty({ example: '778', description: 'Mã quận/huyện (GSO, 3 số) thuộc tỉnh đã chọn.' })
  @Matches(/^\d{3}$/, { message: 'Chọn quận/huyện' })
  district_code!: string;

  @ApiProperty({ example: '123 Đường Nguyễn Thị Thập, Phường Tân Phú', description: 'Số nhà, đường, phường (gõ tay). BE ghép thêm quận + tỉnh vào địa chỉ đầy đủ.' })
  @TrimText()
  @IsString()
  @MinLength(5, { message: 'Địa chỉ tối thiểu 5 ký tự' })
  @MaxLength(255, { message: 'Địa chỉ tối đa 255 ký tự' })
  address!: string;
}
