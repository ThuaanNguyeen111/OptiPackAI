import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/** AOFP-525 — nhãn hiện trên trang chụp ở điện thoại, vd "Kiện 2 · NG-…". */
export class CreatePhotoHandoffDto {
  @ApiPropertyOptional({ maxLength: 80, example: 'Kiện 1 · NG-261209-DFB32B' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  label?: string;
}
