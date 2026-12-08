import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsNotEmpty, IsString, Max, Min } from 'class-validator';
import { MarketplacePlatform } from '../../marketplace-integration/enums/platform.enum';

/** 06/12/2026 — GET .../putaway-suggestions: chia 1 mã hàng (số lượng lớn) vào các ô còn chỗ. */
export class PutawaySuggestionsQueryDto {
  @ApiProperty({ enum: MarketplacePlatform })
  @IsEnum(MarketplacePlatform, { message: 'platform không hợp lệ' })
  platform!: MarketplacePlatform;

  @ApiProperty({ example: 'shop-1' })
  @IsString()
  @IsNotEmpty({ message: 'shop_id là bắt buộc' })
  shop_id!: string;

  @ApiProperty({ example: 'QUAN-JEAN-32' })
  @IsString()
  @IsNotEmpty({ message: 'seller_sku là bắt buộc' })
  seller_sku!: string;

  @ApiProperty({ example: 5000, description: 'Tổng số cần cất' })
  @Type(() => Number)
  @IsInt({ message: 'quantity phải là số nguyên' })
  @Min(1, { message: 'quantity tối thiểu là 1' })
  @Max(1_000_000, { message: 'quantity tối đa 1.000.000' })
  quantity!: number;
}
