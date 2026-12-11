import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

/** AOFP-526 — một mã vạch điện thoại vừa quét. */
export class HandoffCodeDto {
  @ApiProperty({ maxLength: 100, example: 'QUANDAI-006-TRANG-L' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  code!: string;
}
