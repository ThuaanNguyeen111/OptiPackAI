import { ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

/** K2 — sửa tên + thang size (+ AOFP-368 cờ cho vượt sức chứa). `code`, `parent_code` KHÔNG sửa được (gửi lên -> 400). */
export class UpdateCategoryDto {
  @ApiPropertyOptional({ example: 'Áo thun cổ tròn' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({ example: ['XS', 'S', 'M', 'L', 'XL', 'XXL'], description: 'Chỉ cấp 2. Bỏ size đang được kệ nào dùng -> 409.' })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @Matches(/^[A-Z0-9.]{1,6}$/, { each: true })
  size_scale?: string[];

  @ApiPropertyOptional({
    example: false,
    description: 'AOFP-368 — false = hàng cứng (giày, dép, túi): xếp vượt sức chứa ô bị chặn cứng, force không có tác dụng. Mặc định true. Chỉ có tác dụng ở cấp 2.',
  })
  @IsOptional()
  @IsBoolean()
  allow_over_capacity?: boolean;
}
