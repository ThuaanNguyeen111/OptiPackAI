import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsMongoId, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { IsReceiptPhotoUrls } from '../../proof-photos/is-proof-photo-urls.decorator';
import { OtherNeedsMeaningfulNote, REJECT_LOT_REASONS, type RejectLotReasonCode } from '../../../common/reasons/reason-codes';
import { TrimText } from './trim-text.transform';
import { MAX_RECEIPT_LINE_QUANTITY } from './stock-receipt.dto';

/** 11/12/2026 — 1 dòng hàng nhân viên đếm được khi "Từ chối lô" (chỉ lưu làm bằng chứng, không cộng tồn). */
export class RejectedReceiptLineDto {
  @ApiProperty({ example: 'ATHUN-021-TRANG-M', description: 'Mã SKU / tên hàng nhân viên ghi.' })
  @TrimText()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  label!: string;

  @ApiProperty({ example: 30, description: 'Số đếm được (0 = không có hàng của dòng phiếu này).' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_RECEIPT_LINE_QUANTITY)
  quantity!: number;

  @ApiPropertyOptional({ example: 0, description: 'Dòng phiếu (AI đọc) mà dòng này ứng với.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  ocr_line_index?: number;
}

/**
 * 11/12/2026 — "Từ chối lô / Sai lô" (Warehouse Staff, Admin): hàng NCC giao không khớp phiếu → KHÔNG nhập kho.
 * Lưu phiếu trạng thái "Từ chối nhận" (giữ ảnh, NCC, số phiếu, lý do), khoá số phiếu NCC, báo Admin + Store Owner.
 */
export class RejectStockReceiptDto {
  @ApiProperty({ type: [String], description: '1–3 ảnh phiếu NCC, URL lấy từ POST /proof-photos?purpose=receipt.' })
  @IsReceiptPhotoUrls()
  document_photo_urls!: string[];

  @ApiPropertyOptional({ description: '`scanId` của POST /receipt-ocr.' })
  @IsOptional()
  @IsMongoId({ message: 'ocr_scan_id phải là ObjectId hợp lệ' })
  ocr_scan_id?: string;

  @ApiPropertyOptional({ description: 'AI lỗi tạm thời: `details.ocrAttemptId` của lỗi POST /receipt-ocr (như phiếu nhập).' })
  @IsOptional()
  @IsMongoId({ message: 'ocr_attempt_id phải là ObjectId hợp lệ' })
  ocr_attempt_id?: string;

  @ApiProperty({ example: 'Xưởng may Bình Tân' })
  @TrimText()
  @IsString({ message: 'Nhập tên nhà cung cấp' })
  @MinLength(2, { message: 'Tên nhà cung cấp tối thiểu 2 ký tự' })
  @MaxLength(120, { message: 'Tên nhà cung cấp tối đa 120 ký tự' })
  supplier!: string;

  @ApiProperty({ example: 'PX-9001', description: 'Số phiếu NCC — bị khoá sau khi từ chối: NCC giao lại phải dùng tờ phiếu (số) mới.' })
  @TrimText()
  @IsString({ message: 'Nhập số phiếu NCC' })
  @MinLength(3, { message: 'Số phiếu NCC tối thiểu 3 ký tự' })
  @MaxLength(60, { message: 'Số phiếu NCC tối đa 60 ký tự' })
  supplier_document_no!: string;

  @ApiPropertyOptional({ example: 'LO-2612-A', description: 'Mã lô in trên phiếu (nếu có).' })
  @IsOptional()
  @Matches(/^[A-Za-z0-9-]{3,40}$/, { message: 'Mã lô chỉ gồm chữ, số, gạch ngang (3–40 ký tự)' })
  lot_code?: string;

  @ApiProperty({ enum: Object.keys(REJECT_LOT_REASONS), example: 'count_short' })
  @IsIn(Object.keys(REJECT_LOT_REASONS), { message: `reason_code chỉ nhận: ${Object.keys(REJECT_LOT_REASONS).join(', ')}` })
  @OtherNeedsMeaningfulNote('reason_note')
  reason_code!: RejectLotReasonCode;

  @ApiPropertyOptional({ description: 'Ghi chú lý do — bắt buộc khi chọn `other`.', example: 'NCC giao 30, phiếu ghi 37' })
  @IsOptional()
  @TrimText()
  @IsString()
  @MaxLength(500)
  reason_note?: string;

  @ApiPropertyOptional({ type: [RejectedReceiptLineDto], description: 'Số nhân viên đếm được từng dòng (bằng chứng). Không bắt buộc.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => RejectedReceiptLineDto)
  lines?: RejectedReceiptLineDto[];

  @ApiPropertyOptional({ description: 'Mã thao tác do app sinh (UUID). Gửi lại cùng mã → trả phiếu cũ.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  client_event_id?: string;
}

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
