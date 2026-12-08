import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsMongoId } from 'class-validator';

/** 07/12/2026 (10.4) — "Đã kiểm" nhiều phiếu nhập một lần (Store Owner / Admin, không bắt buộc). */
export class ReviewReceiptsDto {
  @ApiProperty({ type: [String], description: 'Id phiếu nhập (1–200).' })
  @IsArray()
  @ArrayMinSize(1, { message: 'Chọn ít nhất 1 phiếu' })
  @ArrayMaxSize(200, { message: 'Tối đa 200 phiếu mỗi lần' })
  @IsMongoId({ each: true, message: 'receipt_ids phải là ObjectId hợp lệ' })
  receipt_ids!: string[];
}
