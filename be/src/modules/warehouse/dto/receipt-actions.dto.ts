import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { IsReceiptPhotoUrls } from '../../proof-photos/is-proof-photo-urls.decorator';
import { TrimText } from './trim-text.transform';

/** 09/12/2026 — Admin / Store Owner huỷ phiếu nhập: bắt buộc lý do. */
export class CancelReceiptDto {
  @ApiProperty({ example: 'Ảnh không phải phiếu giao hàng, số lượng không có căn cứ' })
  @TrimText()
  @IsString({ message: 'Nhập lý do huỷ phiếu' })
  @MinLength(5, { message: 'Lý do huỷ tối thiểu 5 ký tự' })
  @MaxLength(500, { message: 'Lý do huỷ tối đa 500 ký tự' })
  reason!: string;
}

/** 09/12/2026 — Admin / Store Owner yêu cầu nhân viên chụp lại ảnh phiếu (không đổi tồn). */
export class RequestReceiptRetakeDto {
  @ApiPropertyOptional({ example: 'Ảnh mờ, chụp lại rõ cả phiếu' })
  @IsOptional()
  @TrimText()
  @IsString()
  @MaxLength(500, { message: 'Ghi chú tối đa 500 ký tự' })
  note?: string;
}

/** 09/12/2026 — nhân viên gửi ảnh phiếu mới cho đúng phiếu đã bị yêu cầu chụp lại. */
export class ResubmitReceiptPhotosDto {
  @ApiProperty({ type: [String], description: '1–3 ảnh phiếu NCC, URL lấy từ POST /proof-photos?purpose=receipt.' })
  @IsReceiptPhotoUrls()
  document_photo_urls!: string[];
}
