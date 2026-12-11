import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { HANDOFF_KINDS, type HandoffKind } from '../photo-handoff.service';

/** AOFP-525 — nhãn hiện trên trang chụp ở điện thoại, vd "Kiện 2 · NG-…". AOFP-526 — thêm loại `scan`. */
export class CreatePhotoHandoffDto {
  @ApiPropertyOptional({ maxLength: 80, example: 'Kiện 1 · NG-261209-DFB32B' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  label?: string;

  @ApiPropertyOptional({ enum: HANDOFF_KINDS, default: 'photo', description: '`photo` = chụp ảnh (10 phút), `scan` = điện thoại làm máy quét mã vạch (60 phút).' })
  @IsOptional()
  @IsIn(HANDOFF_KINDS)
  kind?: HandoffKind;

  @ApiPropertyOptional({ minimum: 1, maximum: 10, description: 'AOFP-527 — số ảnh tối đa điện thoại được gửi (số chỗ ảnh còn trống của kiện). Mặc định 10. Bỏ qua với `scan`.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10)
  max?: number;
}
