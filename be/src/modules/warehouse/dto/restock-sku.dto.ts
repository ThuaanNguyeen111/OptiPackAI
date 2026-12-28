import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsReceiptPhotoUrls } from '../../proof-photos/is-proof-photo-urls.decorator';
import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { BACKDATE_REASONS, NO_PHOTO_REASONS, OtherNeedsMeaningfulNote, type BackdateReasonCode, type NoPhotoReasonCode } from '../../../common/reasons/reason-codes';
import { MAX_RECEIPT_LINE_QUANTITY, MAX_UNIT_COST_VND, UNIT_COST_REQUIRED_MESSAGE } from './stock-receipt.dto';

export class RestockSkuDto {
  @ApiProperty({ description: 'Số lượng NHẬP THÊM (cộng dồn, không phải set lại toàn bộ). 06/12/2026 — tối đa 10.000.', example: 50 })
  @IsInt()
  @Min(1)
  @Max(MAX_RECEIPT_LINE_QUANTITY, { message: `Mỗi lần nhập tối đa ${String(MAX_RECEIPT_LINE_QUANTITY)}` })
  quantity!: number;

  @ApiProperty({ example: 90000, description: 'BẮT BUỘC — giá nhập 1 cái (đồng). Thiếu hoặc bằng 0 → 400, không nhập kho được.' })
  @IsInt({ message: UNIT_COST_REQUIRED_MESSAGE })
  @Min(1, { message: UNIT_COST_REQUIRED_MESSAGE })
  @Max(MAX_UNIT_COST_VND, { message: `Giá nhập tối đa ${String(MAX_UNIT_COST_VND)} đ mỗi cái` })
  unit_cost_vnd!: number;

  // K2 — vượt sức chứa ô thì bị chặn 409 WH_BIN_OVER_CAPACITY; gửi force=true
  // để xác nhận vẫn nhập (VD hàng về gấp, xếp tạm chồng lên).
  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  force?: boolean;

  // 15/10/2026 — lô hàng: ngày nhập kho (FIFO) + mã lô. Bỏ trống = bây giờ / mã phiếu nhập.
  @ApiPropertyOptional({ description: 'Ngày nhập kho của lô (ISO, không ở tương lai)', example: '2026-10-15T08:00:00+07:00' })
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

  @ApiPropertyOptional({ example: 'LO-2026-10-A' })
  @IsOptional()
  @Matches(/^[A-Za-z0-9-]{3,40}$/, { message: 'Mã lô chỉ gồm chữ, số, gạch ngang (3–40 ký tự)' })
  lot_code?: string;

  // 08/11/2026 — chống ghi trùng khi app gửi lại.
  @ApiPropertyOptional({
    example: '0b6f7c1e-3a5d-4c1e-9a52-7d1f0c2b9e11',
    description: 'Mã thao tác do app sinh (UUID). Gửi lại cùng mã → trả kết quả cũ, không ghi lần 2.',
  })
  @IsOptional() @IsString({ message: 'client_event_id phải là chuỗi' }) @MaxLength(100, { message: 'client_event_id tối đa 100 ký tự' })
  client_event_id?: string;

  // AOFP-328 — nhập thêm là cộng tồn từ NCC: bắt ảnh phiếu như phiếu nhập.
  @ApiPropertyOptional({ type: [String], description: 'Ảnh phiếu NCC (POST /proof-photos?purpose=receipt). Thiếu → 400 WH_RECEIPT_PHOTO_REQUIRED, trừ ADMIN kèm no_photo_reason_code.' })
  @IsOptional()
  @IsReceiptPhotoUrls()
  document_photo_urls?: string[];

  @ApiPropertyOptional({
    enum: Object.keys(NO_PHOTO_REASONS),
    description: '07/12/2026 (10.5) — chỉ ADMIN: lý do nhập không có ảnh phiếu, chọn từ danh sách. Thiếu cả ảnh lẫn lý do → 400 WH_NO_PHOTO_REASON_REQUIRED. `other` thì phải ghi `no_photo_reason_note`.',
    example: 'opening_stock',
  })
  @IsOptional()
  @IsIn(Object.keys(NO_PHOTO_REASONS), { message: `no_photo_reason_code chỉ nhận: ${Object.keys(NO_PHOTO_REASONS).join(', ')}` })
  @OtherNeedsMeaningfulNote('no_photo_reason_note')
  no_photo_reason_code?: NoPhotoReasonCode;

  @ApiPropertyOptional({ description: 'Ghi chú lý do không có ảnh — bắt buộc khi chọn `other`.', example: 'Chuyển tồn từ file Excel cũ' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  no_photo_reason_note?: string;

  // 06/12/2026 — số phiếu NCC (giống phiếu nhập nhiều dòng): trùng NCC + số → 409 WH_RECEIPT_DOCUMENT_REUSED.
  @ApiPropertyOptional({ example: 'Xưởng may Bình Tân' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  supplier?: string;

  @ApiPropertyOptional({ example: 'PX-000123', description: 'Số phiếu NCC. Không có → vẫn lưu, phiếu gắn cờ documentNoMissing.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  supplier_document_no?: string;

  // 06/12/2026 — ô lấy hàng mà khu dự trữ còn cùng mã → 409 WH_RESERVE_HAS_SAME_SKU; true = đúng là hàng mới từ NCC.
  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  confirm_new_stock?: boolean;

  @ApiPropertyOptional({ example: false, description: 'Xác nhận giá nhập đúng dù khác lần nhập trước (409 WH_UNIT_COST_CHANGED)' })
  @IsOptional()
  @IsBoolean()
  confirm_cost_change?: boolean;
}
