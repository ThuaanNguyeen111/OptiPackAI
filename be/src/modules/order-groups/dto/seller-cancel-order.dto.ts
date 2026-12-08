import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsMongoId, IsNotEmpty, IsString, MaxLength } from 'class-validator';

/** 22/10/2026 — Người bán hủy 1 đơn website; lý do hiện cho khách trên website. */
export class SellerCancelOrderDto {
  @ApiProperty({ description: 'Lý do hủy (khách thấy trên trang đơn hàng)', example: 'Sản phẩm đã hết hàng' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason!: string;
}

/** 08/12/2026 — Người bán hủy cả nhóm gộp. */
export class SellerCancelGroupDto extends SellerCancelOrderDto {
  @ApiProperty({ type: [String], description: 'Mọi đơn còn xử lý của nhóm mà người bán đang thấy. Lệch với hiện tại → 409, không hủy đơn nào.' })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @IsMongoId({ each: true })
  order_ids!: string[];
}
