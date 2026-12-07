import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsMongoId, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { MISMATCH_REASONS, OtherNeedsMeaningfulNote, type MismatchReasonCode } from '../../../common/reasons/reason-codes';
import { IsReceiptPhotoUrls } from '../../proof-photos/is-proof-photo-urls.decorator';

/**
 * 11/11/2026 — phần "phiếu NCC" dùng chung cho mọi lần nhập vật tư từ nhà cung cấp:
 * POST /packaging-materials/:code/purchase, /packaging/boxes|materials|bags/:id/stock-in.
 * `document_photo_urls` bắt buộc (service trả PKG_PURCHASE_PHOTO_REQUIRED).
 */
export class SupplierReceiptEvidenceDto {
  @ApiPropertyOptional({ type: [String], description: 'BẮT BUỘC 1–3 URL ảnh phiếu NCC từ POST /proof-photos?purpose=receipt' })
  @IsOptional()
  @IsReceiptPhotoUrls()
  document_photo_urls?: string[];

  @ApiPropertyOptional({ example: 'Bao Bì Sài Gòn' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  supplier?: string;

  @ApiPropertyOptional({
    example: 'PX-0456',
    description: '07/12/2026 (10.6) — số phiếu NCC in trên phiếu, KHÔNG bắt buộc. Có gõ thì cùng NCC + cùng số đã nhập vật tư rồi → 409 PKG_SUPPLIER_DOCUMENT_REUSED. Không lấy số AI đọc.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  supplier_document_no?: string;

  @ApiPropertyOptional({ description: '`scanId` của POST /receipt-ocr' })
  @IsOptional()
  @IsMongoId({ message: 'ocr_scan_id phải là ObjectId hợp lệ' })
  ocr_scan_id?: string;

  @ApiPropertyOptional({ description: 'Dòng số mấy trên phiếu (`lines[].index`)', example: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  ocr_line_index?: number;

  @ApiPropertyOptional({ enum: Object.keys(MISMATCH_REASONS), description: '07/12/2026 (10.5) — BẮT BUỘC khi quantity khác số trên phiếu: chọn lý do có sẵn; `other` thì phải ghi `mismatch_reason_note`.', example: 'supplier_short' })
  @IsOptional()
  @IsIn(Object.keys(MISMATCH_REASONS), { message: `mismatch_reason_code chỉ nhận: ${Object.keys(MISMATCH_REASONS).join(', ')}` })
  @OtherNeedsMeaningfulNote('mismatch_reason_note')
  mismatch_reason_code?: MismatchReasonCode;

  @ApiPropertyOptional({ description: 'Ghi chú lý do lệch — bắt buộc khi chọn `other`.' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  mismatch_reason_note?: string;
}
