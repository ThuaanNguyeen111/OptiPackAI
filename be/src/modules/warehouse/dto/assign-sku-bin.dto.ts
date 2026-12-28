import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsInt, IsMongoId, IsOptional, IsString, Max, Min, ValidateIf } from 'class-validator';
import { MAX_RECEIPT_LINE_QUANTITY, MAX_UNIT_COST_VND, UNIT_COST_REQUIRED_MESSAGE } from './stock-receipt.dto';
import { IsReceiptPhotoUrls } from '../../proof-photos/is-proof-photo-urls.decorator';
import { MarketplacePlatform } from '../../marketplace-integration/enums/platform.enum';

export class AssignSkuBinDto {
  @ApiProperty({ enum: MarketplacePlatform })
  @IsEnum(MarketplacePlatform)
  platform!: MarketplacePlatform;

  @ApiProperty()
  @IsString()
  shop_id!: string;

  @ApiProperty()
  @IsString()
  seller_sku!: string;

  @ApiProperty({ description: 'ObjectId của bin_location đã tạo trước đó' })
  @IsMongoId()
  bin_location_id!: string;

  // BỔ SUNG (2026-09-10) — Điểm yếu #10 mục 1. Optional: gán vị trí
  // lần đầu có thể CHƯA có hàng thật (chờ nhập kho) — mặc định 0,
  // KHÔNG bắt buộc phải nhập ngay. Bổ sung hàng sau này dùng riêng
  // POST .../restock (nghiệp vụ khác: gán vị trí 1 lần, nhập hàng định kỳ).
  @ApiPropertyOptional({ description: 'Số lượng hàng có sẵn ngay lúc gán (mặc định 0, có thể nhập kho sau qua /restock)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_RECEIPT_LINE_QUANTITY, { message: `Tồn ban đầu tối đa ${String(MAX_RECEIPT_LINE_QUANTITY)}` }) // 06/12/2026
  initial_quantity?: number;

  @ApiPropertyOptional({ example: 90000, description: 'Giá nhập 1 cái (đồng), BẮT BUỘC khi initial_quantity > 0. Thiếu hoặc bằng 0 → 400.' })
  @ValidateIf((dto: AssignSkuBinDto) => (dto.initial_quantity ?? 0) > 0 || dto.unit_cost_vnd !== undefined)
  @IsInt({ message: UNIT_COST_REQUIRED_MESSAGE })
  @Min(1, { message: UNIT_COST_REQUIRED_MESSAGE })
  @Max(MAX_UNIT_COST_VND, { message: `Giá nhập tối đa ${String(MAX_UNIT_COST_VND)} đ mỗi cái` })
  unit_cost_vnd?: number;

  // AOFP-328 — initial_quantity > 0 là cộng tồn: bắt ảnh phiếu, thiếu → 400 WH_RECEIPT_PHOTO_REQUIRED.
  @ApiPropertyOptional({ type: [String], description: 'Ảnh phiếu NCC, BẮT BUỘC khi initial_quantity > 0 (POST /proof-photos?purpose=receipt).' })
  @IsOptional()
  @IsReceiptPhotoUrls()
  document_photo_urls?: string[];

  // K2 — vượt sức chứa ô thì bị chặn 409 WH_BIN_OVER_CAPACITY; gửi force=true
  // để xác nhận vẫn nhập (VD hàng về gấp, xếp tạm chồng lên).
  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  force?: boolean;

  // 22/10/2026 — mã đã gán ở ô khác trong kho → 409 WH_SKU_IN_OTHER_BIN; gửi true để xác nhận đặt thêm ô này.
  @ApiPropertyOptional({ example: false, description: 'Xác nhận gán thêm ô khi mã đã nằm ở ô khác (409 WH_SKU_IN_OTHER_BIN)' })
  @IsOptional()
  @IsBoolean()
  confirm_other_bin?: boolean;

  @ApiPropertyOptional({ example: false, description: 'Xác nhận giá nhập đúng dù khác lần nhập trước (409 WH_UNIT_COST_CHANGED)' })
  @IsOptional()
  @IsBoolean()
  confirm_cost_change?: boolean;
}
