import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMinSize, IsArray, IsMongoId, IsOptional } from 'class-validator';
import { IsReceiptPhotoUrls } from '../../proof-photos/is-proof-photo-urls.decorator';

export class ScanReceiptDto {
  @ApiProperty({ type: [String], description: '1–3 URL ảnh phiếu lấy từ POST /proof-photos?purpose=receipt (nhiều ảnh = nhiều trang của 1 phiếu)' })
  @IsArray()
  @ArrayMinSize(1, { message: 'Gửi ít nhất 1 ảnh phiếu' })
  @IsReceiptPhotoUrls()
  photo_urls!: string[];

  @ApiPropertyOptional({ description: '11/12/2026 — kho đang lập phiếu. Có thì mỗi dòng dò được SKU trả thêm các ô đang chứa mã đó ở kho này.' })
  @IsOptional()
  @IsMongoId({ message: 'warehouse_id phải là ObjectId hợp lệ' })
  warehouse_id?: string;
}
