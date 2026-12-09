import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsProofPhotoUrls } from '../../proof-photos/is-proof-photo-urls.decorator';

/** Một sản phẩm hỏng trong lần báo. */
export class DamagedItemDto {
  @ApiProperty({ example: 'ABC-123' })
  @IsString()
  sku!: string;

  @ApiProperty({ description: 'Số món hỏng', example: 1 })
  @IsInt()
  @Min(1)
  @Max(1000)
  quantity!: number;

  @ApiProperty({
    required: false,
    description: 'Ô nằm món hỏng (nên gửi khi món chưa quét); bỏ trống = tự chọn ô có lô cũ nhất.',
  })
  @IsOptional()
  @IsMongoId()
  bin_location_id?: string;

  @ApiProperty({
    description:
      'true = món hỏng đã quét (kho đã trừ 1 lúc quét): chỉ bỏ khỏi số đã lấy. false = món hỏng còn trên kệ: trừ 1 xuất hủy. Cả hai cộng với 1 lần quét món thay = trừ 2.',
  })
  @IsBoolean()
  already_scanned!: boolean;
}

/** Báo hàng hỏng khi lấy hàng (kho) — bỏ món hỏng, lấy món mới thay: tổng trừ 2 trong kho cho mỗi món. */
export class ReportDamagedDto {
  @ApiProperty({ type: [DamagedItemDto], description: 'Các sản phẩm hỏng (1–50), cùng một nhóm đơn.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => DamagedItemDto)
  items!: DamagedItemDto[];

  @ApiProperty({ description: 'ObjectId của kho đang lấy hàng' })
  @IsMongoId()
  warehouse_id!: string;

  @ApiProperty({ required: false, description: 'Ghi chú chung (tối đa 500 ký tự)' })
  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'Ghi chú tối đa 500 ký tự' })
  note?: string;

  @ApiProperty({ required: false, type: [String], description: 'Ảnh tình trạng món hỏng (tối đa 3, URL từ POST /proof-photos).' })
  @IsOptional()
  @IsProofPhotoUrls()
  photo_urls?: string[];

  @ApiProperty({ description: 'Version hiện tại của nhóm đơn (Rule #18)', example: 1 })
  @IsInt()
  @Min(0)
  expected_version!: number;
}
