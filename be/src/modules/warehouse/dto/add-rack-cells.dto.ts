import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsMongoId, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { LAYOUT_LIMITS, SIDE_VALUES } from '../warehouse-layout';

export class NewCellDto {
  @ApiPropertyOptional({ example: 'M', description: 'Size dự kiến, phải thuộc thang size của danh mục' })
  @IsOptional() @IsString() @MaxLength(20)
  size?: string;

  @ApiPropertyOptional({ example: 'DEN', description: 'Màu dự kiến' })
  @IsOptional() @Matches(/^[A-Z0-9]{2,10}$/)
  color_code?: string;
}

/** 02/01/2027 — thêm ô vào 1 tầng của kệ ĐÃ CÓ (tầng cũ hoặc tầng mới). Ô mới nối tiếp sau ô cuối của tầng. */
export class AddRackCellsDto {
  @ApiProperty({ example: 'D1' })
  @Matches(/^D[1-9][0-9]?$/)
  aisle!: string;

  @ApiProperty({ example: 'P', enum: SIDE_VALUES })
  @IsIn(SIDE_VALUES)
  side!: 'T' | 'P';

  @ApiProperty({ example: 2 })
  @IsInt() @Min(1) @Max(LAYOUT_LIMITS.MAX_BAY)
  bay!: number;

  @ApiProperty({ example: 1 })
  @IsInt() @Min(1) @Max(LAYOUT_LIMITS.MAX_TIER)
  tier!: number;

  @ApiProperty({ example: 'AOTHUN', description: 'Danh mục CẤP 2 của các ô mới' })
  @Matches(/^[A-Z0-9]{2,12}$/)
  category_code!: string;

  @ApiProperty({ type: [NewCellDto], description: 'Mỗi phần tử là 1 ô mới, theo thứ tự trái sang phải' })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(LAYOUT_LIMITS.MAX_CELL)
  @ValidateNested({ each: true }) @Type(() => NewCellDto)
  cells!: NewCellDto[];

  @ApiProperty({ example: 20 })
  @IsInt({ message: 'Nhập sức chứa mỗi ô (số nguyên)' }) @Min(1) @Max(500)
  capacity_per_cell!: number;
}

/** 02/01/2027 — nhân viên kho báo Admin: khu hết ô cho 1 loại hàng. */
export class RackRequestDto {
  @ApiProperty({ description: 'Khu đang hết ô' })
  @IsMongoId()
  zone_id!: string;

  @ApiProperty({ example: 'AOTHUN' })
  @Matches(/^[A-Z0-9]{2,12}$/)
  category_code!: string;
}
