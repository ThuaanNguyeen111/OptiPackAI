import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  MinLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MarketplacePlatform } from '../../marketplace-integration/enums/platform.enum';
import { IsReceiptPhotoUrls } from '../../proof-photos/is-proof-photo-urls.decorator';
import { TrimText } from './trim-text.transform';
import { OCR_STATUSES, type OcrStatus } from '../../receipt-ocr/schemas/receipt-ocr-scan.schema';
import { BACKDATE_REASONS, DOCUMENT_NO_MISMATCH_REASONS, MISMATCH_REASONS, OtherNeedsMeaningfulNote, PARTIAL_REASONS, type BackdateReasonCode, type DocumentNoMismatchReasonCode, type MismatchReasonCode, type PartialReasonCode } from '../../../common/reasons/reason-codes';

/** 06/12/2026 — số lượng tối đa của 1 dòng phiếu nhập / 1 lần nhập thêm. */
export const MAX_RECEIPT_LINE_QUANTITY = 10_000;
/** Giá nhập 1 cái tối đa — chặn gõ thừa số 0. */
export const MAX_UNIT_COST_VND = 50_000_000;
/** Không có giá nhập thì không cho nhập kho (0 đồng cũng coi là không có giá). */
export const UNIT_COST_REQUIRED_MESSAGE = 'Nhập giá nhập của 1 cái (số nguyên, đơn vị đồng) — không có giá thì không nhập kho được';

/**
 * 1 dòng phiếu nhập: chỉ định dòng tồn bằng `assignment_id`, HOẶC bằng
 * ô + sàn + shop + SKU sàn (SKU phải đã được gán vào ô đó trước).
 */
export class StockReceiptLineDto {
  @ApiPropertyOptional({ description: 'Id dòng "SKU trên ô" (sku_bin_assignments)' })
  @IsOptional()
  @IsMongoId({ message: 'assignment_id phải là ObjectId hợp lệ' })
  assignment_id?: string;

  @ApiPropertyOptional({ description: 'Ô nhận hàng (khi không gửi assignment_id)' })
  @IsOptional()
  @IsMongoId({ message: 'bin_location_id phải là ObjectId hợp lệ' })
  bin_location_id?: string;

  @ApiPropertyOptional({ enum: MarketplacePlatform })
  @IsOptional()
  @IsEnum(MarketplacePlatform, { message: 'platform không hợp lệ' })
  platform?: MarketplacePlatform;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  shop_id?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  seller_sku?: string;

  @ApiProperty({ example: 40, description: '06/12/2026 — tối đa 10.000 mỗi dòng; lô lớn hơn thì chia nhiều dòng / nhiều ô (GET .../putaway-suggestions).' })
  @IsInt({ message: 'Số lượng phải là số nguyên' })
  @Min(1, { message: 'Số lượng tối thiểu là 1' })
  @Max(MAX_RECEIPT_LINE_QUANTITY, { message: `Mỗi dòng tối đa ${String(MAX_RECEIPT_LINE_QUANTITY)} — chia lô ra nhiều dòng / nhiều ô` })
  quantity!: number;

  @ApiProperty({
    example: 90000,
    description:
      'BẮT BUỘC — giá nhập 1 cái (đồng), theo phiếu của nhà cung cấp. Thiếu hoặc bằng 0 → 400, không nhập kho được. ' +
      'Cùng 1 mã trên 1 phiếu chỉ có 1 giá, khác giá → 400 WH_RECEIPT_PRICE_CONFLICT.',
  })
  @IsInt({ message: UNIT_COST_REQUIRED_MESSAGE })
  @Min(1, { message: UNIT_COST_REQUIRED_MESSAGE })
  @Max(MAX_UNIT_COST_VND, { message: `Giá nhập tối đa ${String(MAX_UNIT_COST_VND)} đ mỗi cái` })
  // Bắt buộc ở API. Kiểu TS để `?` như `supplier` bên dưới.
  unit_cost_vnd?: number;

  @ApiPropertyOptional({ description: '11/11/2026 — dòng số mấy trên phiếu (`lines[].index` của POST /receipt-ocr). Cần `ocr_scan_id`.', example: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  ocr_line_index?: number;

  @ApiPropertyOptional({
    enum: Object.keys(MISMATCH_REASONS),
    description: '07/12/2026 (10.5) — BẮT BUỘC khi `quantity` khác số trên phiếu: chọn lý do có sẵn. `other` (Khác) thì phải ghi `mismatch_reason_note`.',
    example: 'supplier_short',
  })
  @IsOptional()
  @IsIn(Object.keys(MISMATCH_REASONS), { message: `mismatch_reason_code chỉ nhận: ${Object.keys(MISMATCH_REASONS).join(', ')}` })
  @OtherNeedsMeaningfulNote('mismatch_reason_note')
  mismatch_reason_code?: MismatchReasonCode;

  @ApiPropertyOptional({ description: 'Ghi chú lý do lệch — bắt buộc khi chọn `other` (≥ 10 ký tự, ≥ 2 từ có ≥ 2 chữ cái).', example: 'Thùng bị ướt 5 cái' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  mismatch_reason_note?: string;

  @ApiPropertyOptional({
    description:
      '06/12/2026 — dòng chỉ định bằng ô + sàn + shop + SKU mà SKU CHƯA gán vào ô đó: true = tự gán SKU vào ô (ô phải trống hoặc đang chứa đúng mã này) trong cùng lần lưu phiếu, không phải chờ Admin gán. Thiếu → 422 WH_RECEIPT_LINE_NOT_ASSIGNED như cũ.',
    example: true,
  })
  @IsOptional()
  @IsBoolean()
  assign_if_missing?: boolean;

  @ApiPropertyOptional({ description: '06/12/2026 — đi kèm assign_if_missing: mã đã có ở ô khác → 409 WH_SKU_IN_OTHER_BIN; gửi true để xác nhận đặt thêm ô này (chia lô ra nhiều ô).', example: true })
  @IsOptional()
  @IsBoolean()
  confirm_other_bin?: boolean;

  @ApiPropertyOptional({
    description:
      '11/12/2026 — HÀNG MỀM: ô lấy hàng sắp đầy thì giữ phần dư trong ô tới sức chứa + 30% (VD ô 20 → tối đa 26), phần còn lại vẫn vào khu lưu trữ. ' +
      'Không gửi / false = đổ đầy ô đúng sức chứa, phần dư vào khu lưu trữ. Giày, dép, túi (danh mục không cho vượt) bỏ qua cờ này.',
    example: true,
  })
  @IsOptional()
  @IsBoolean()
  keep_extra_in_bin?: boolean;
}

export class CreateStockReceiptDto {
  @ApiPropertyOptional({
    description: 'Ngày nhập kho của lô (ISO). Bỏ trống = bây giờ. Không được ở tương lai. Lấy hàng trừ lô có ngày này CŨ NHẤT trước (FIFO).',
    example: '2026-10-15T08:00:00+07:00',
  })
  @IsOptional()
  @IsDateString({}, { message: 'received_at phải là ngày giờ ISO hợp lệ' })
  received_at?: string;

  @ApiPropertyOptional({
    enum: Object.keys(BACKDATE_REASONS),
    description: '07/12/2026 (10.3) — chỉ ADMIN, khi `received_at` cũ hơn 30 ngày (trước 00:00 giờ VN của ngày hôm nay − 30): chọn lý do. Thiếu → 400 WH_BACKDATE_REASON_REQUIRED. Không phải Admin → 400 WH_RECEIPT_DATE_TOO_OLD. `other` thì phải ghi `backdate_reason_note`.',
    example: 'opening_stock',
  })
  @IsOptional()
  @IsIn(Object.keys(BACKDATE_REASONS), { message: `backdate_reason_code chỉ nhận: ${Object.keys(BACKDATE_REASONS).join(', ')}` })
  @OtherNeedsMeaningfulNote('backdate_reason_note')
  backdate_reason_code?: BackdateReasonCode;

  @ApiPropertyOptional({ description: 'Ghi chú lý do ngày nhập cũ — bắt buộc khi chọn `other`.' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  backdate_reason_note?: string;

  @ApiPropertyOptional({ description: 'Mã lô (chữ HOA, số, gạch ngang). Bỏ trống = mã phiếu nhập.', example: 'LO-2026-10-A' })
  @IsOptional()
  @Matches(/^[A-Za-z0-9-]{3,40}$/, { message: 'Mã lô chỉ gồm chữ, số, gạch ngang (3–40 ký tự)' })
  lot_code?: string;

  @ApiProperty({ example: 'Xưởng may Bình Tân', description: '09/12/2026 — BẮT BUỘC (2–120 ký tự).' })
  @TrimText()
  @IsString({ message: 'Nhập tên nhà cung cấp' })
  @MinLength(2, { message: 'Tên nhà cung cấp tối thiểu 2 ký tự' })
  @MaxLength(120, { message: 'Tên nhà cung cấp tối đa 120 ký tự' })
  // 09/12/2026 — bắt buộc ở API (ValidationPipe chặn khi thiếu). Kiểu TS để `?` vì service vẫn xử lý phiếu thiếu
  // (spec cũ + dữ liệu cũ); thiếu thì vẫn gắn cờ như trước.
  supplier?: string;

  @ApiProperty({
    example: 'PX-000123',
    description:
      '06/12/2026 — số phiếu / số chứng từ in trên phiếu NCC (FE điền sẵn số AI đọc `documentNo` của POST /receipt-ocr). ' +
      'Cùng NCC + cùng số đã nhập rồi → 409 WH_RECEIPT_DOCUMENT_REUSED. 09/12/2026 — BẮT BUỘC (3–60 ký tự).',
  })
  @TrimText()
  @IsString({ message: 'Nhập số phiếu NCC' })
  @MinLength(3, { message: 'Số phiếu NCC tối thiểu 3 ký tự' })
  @MaxLength(60, { message: 'Số phiếu NCC tối đa 60 ký tự' })
  supplier_document_no?: string; // 09/12/2026 — bắt buộc ở API, xem ghi chú `supplier`

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional({
    description: '09/12/2026 — KHÔNG CÒN TÁC DỤNG ở phiếu nhập lô (bỏ hỏi WH_RESERVE_HAS_SAME_SKU); giữ trường để client cũ gửi lên không bị 400. Chỉ "Nhập thêm" (restock) còn hỏi.',
    example: false,
  })
  @IsOptional()
  @IsBoolean()
  confirm_new_stock?: boolean;

  @ApiPropertyOptional({ description: 'Xác nhận xếp vượt sức chứa ô (chỉ hàng mềm, tối đa +30%)', example: false })
  @IsOptional()
  @IsBoolean()
  force?: boolean;

  @ApiProperty({ type: [String], description: '11/11/2026 — BẮT BUỘC 1–3 ảnh phiếu NCC, URL lấy từ POST /proof-photos?purpose=receipt. Thiếu → 400 WH_RECEIPT_PHOTO_REQUIRED.' })
  @IsOptional()
  @IsReceiptPhotoUrls()
  document_photo_urls?: string[];

  @ApiPropertyOptional({
    description:
      '07/12/2026 (10.4 b) — `details.ocrAttemptId` của lỗi POST /receipt-ocr (503 WH_RECEIPT_OCR_FAILED). Khi công tắc "bắt buộc thử đọc AI" bật và không có `ocr_scan_id`: ' +
      'phải gửi mã này (đúng người đã bấm đọc, đúng ảnh, trong 30 phút) — thiếu → 400 WH_RECEIPT_OCR_REQUIRED, sai → 400 WH_RECEIPT_OCR_ATTEMPT_INVALID. Phiếu gắn cờ `aiUnverified`.',
  })
  @IsOptional()
  @IsMongoId({ message: 'ocr_attempt_id phải là ObjectId hợp lệ' })
  ocr_attempt_id?: string;

  @ApiPropertyOptional({
    enum: Object.keys(DOCUMENT_NO_MISMATCH_REASONS),
    description: '07/12/2026 (10.4 a) — BẮT BUỘC khi số phiếu gõ khác số AI đọc (và cả 2 số chưa từng nhập). Thiếu → 400 WH_DOCUMENT_NO_MISMATCH_REASON_REQUIRED. `other` thì ghi `document_no_mismatch_reason_note`.',
    example: 'ai_misread_document_no',
  })
  @IsOptional()
  @IsIn(Object.keys(DOCUMENT_NO_MISMATCH_REASONS), { message: `document_no_mismatch_reason_code chỉ nhận: ${Object.keys(DOCUMENT_NO_MISMATCH_REASONS).join(', ')}` })
  @OtherNeedsMeaningfulNote('document_no_mismatch_reason_note')
  document_no_mismatch_reason_code?: DocumentNoMismatchReasonCode;

  @ApiPropertyOptional({ description: 'Ghi chú lý do số phiếu khác ảnh — bắt buộc khi chọn `other`.' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  document_no_mismatch_reason_note?: string;

  @ApiPropertyOptional({ description: '11/11/2026 — `scanId` của POST /receipt-ocr. Bỏ trống (OCR lỗi / không đọc) → phiếu "chưa đối chiếu".' })
  @IsOptional()
  @IsMongoId({ message: 'ocr_scan_id phải là ObjectId hợp lệ' })
  ocr_scan_id?: string;

  @ApiPropertyOptional({
    enum: Object.keys(PARTIAL_REASONS),
    description: '07/12/2026 (10.5) — BẮT BUỘC khi phiếu chỉ khớp một phần (phiếu NCC có dòng chưa gắn, hoặc dòng nhập không gắn dòng phiếu). Thiếu → 400 WH_RECEIPT_PARTIAL_REASON_REQUIRED. `other` thì phải ghi `partial_reason_note`.',
    example: 'supplier_missing_item',
  })
  @IsOptional()
  @IsIn(Object.keys(PARTIAL_REASONS), { message: `partial_reason_code chỉ nhận: ${Object.keys(PARTIAL_REASONS).join(', ')}` })
  @OtherNeedsMeaningfulNote('partial_reason_note')
  partial_reason_code?: PartialReasonCode;

  @ApiPropertyOptional({ description: 'Ghi chú phiếu khớp một phần — bắt buộc khi chọn `other`.', example: 'NCC giao bù 1 mã vào tuần sau' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  partial_reason_note?: string;

  @ApiPropertyOptional({
    description:
      '11/12/2026 — nhân viên bấm "AI đọc sai": nhận lô theo số đếm tay dù khác số AI đọc (bỏ luật khớp phiếu). Phiếu gắn cờ `aiMisread`, báo Admin xem ảnh. ' +
      'Không gửi + số đếm khác phiếu → 409 WH_RECEIPT_COUNT_MISMATCH. Chỉ có tác dụng khi có `ocr_scan_id`.',
    example: false,
  })
  @IsOptional()
  @IsBoolean()
  ai_misread?: boolean;

  @ApiPropertyOptional({ description: '11/12/2026 — ghi chú kèm "AI đọc sai" (VD "Dòng 2 phiếu ghi 37, AI đọc 87").', example: 'Dòng 2 phiếu ghi 37, AI đọc 87' })
  @IsOptional()
  @TrimText()
  @IsString()
  @MaxLength(300)
  ai_misread_note?: string;

  @ApiPropertyOptional({ description: 'AOFP-328 — mã thao tác do app sinh (UUID). Gửi lại cùng mã → trả phiếu cũ, tồn không cộng lần 2.', example: '0b6f7c1e-3a5d-4c1e-9a52-7d1f0c2b9e11' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  client_event_id?: string;

  @ApiPropertyOptional({ example: false, description: 'Xác nhận giá nhập đúng dù khác lần nhập trước (409 WH_UNIT_COST_CHANGED)' })
  @IsOptional()
  @IsBoolean()
  confirm_cost_change?: boolean;

  @ApiProperty({ type: [StockReceiptLineDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Phiếu nhập phải có ít nhất 1 dòng' })
  @ArrayMaxSize(200, { message: 'Tối đa 200 dòng mỗi phiếu' })
  @ValidateNested({ each: true })
  @Type(() => StockReceiptLineDto)
  lines!: StockReceiptLineDto[];
}

export class ListStockLotsQueryDto {
  @ApiPropertyOptional({ description: 'Lọc theo SKU nội bộ' })
  @IsOptional()
  @IsString()
  master_sku?: string;

  @ApiPropertyOptional({ description: 'Lọc theo SKU sàn (không phân biệt hoa/thường)' })
  @IsOptional()
  @IsString()
  seller_sku?: string;

  @ApiPropertyOptional({ description: 'Mã lô' })
  @IsOptional()
  @IsString()
  lot_code?: string;

  @ApiPropertyOptional({ description: 'true = gồm cả lô đã xuất hết', enum: ['true', 'false'] })
  @IsOptional()
  @IsIn(['true', 'false'])
  include_empty?: 'true' | 'false';
}

export class ListStockReceiptsQueryDto {
  @ApiPropertyOptional({ example: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;

  @ApiPropertyOptional({ enum: OCR_STATUSES, description: '11/11/2026 — mismatch = chỉ phiếu lệch số với phiếu NCC' })
  @IsOptional()
  @IsIn(OCR_STATUSES)
  ocr_status?: OcrStatus;

  @ApiPropertyOptional({ enum: ['true'], description: '06/12/2026 — true = chỉ phiếu cần xem lại (thiếu số phiếu NCC, số phiếu khác ảnh, hoặc xếp vượt sức chứa)' })
  @IsOptional()
  @IsIn(['true'])
  flagged?: 'true';
}
