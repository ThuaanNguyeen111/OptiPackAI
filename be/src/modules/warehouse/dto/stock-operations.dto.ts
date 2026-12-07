import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsInt, IsMongoId, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { StockAdjustReason } from '../schemas/inventory-movement.schema';
import { OtherNeedsMeaningfulNote } from '../../../common/reasons/reason-codes';
import { MAX_RECEIPT_LINE_QUANTITY } from './stock-receipt.dto';

/** K3 — kiểm kê: nhập SỐ ĐẾM THỰC TẾ, hệ thống tự tính chênh lệch. */
export class AdjustStockDto {
  @ApiProperty({ example: 11, description: 'Số lượng đếm được thực tế trên ô. 07/12/2026 (10.1) — tối đa 10.000 (bằng 1 dòng phiếu nhập).' })
  @IsInt() @Min(0) @Max(MAX_RECEIPT_LINE_QUANTITY, { message: `Số đếm tối đa ${MAX_RECEIPT_LINE_QUANTITY.toLocaleString('vi-VN')}` })
  counted_quantity!: number;

  @ApiProperty({ enum: StockAdjustReason, description: '07/12/2026 (10.5) — `other` thì `note` phải ≥ 10 ký tự và ≥ 2 từ có ≥ 2 chữ cái.' })
  @IsEnum(StockAdjustReason)
  @OtherNeedsMeaningfulNote('note')
  reason_code!: StockAdjustReason;

  @ApiPropertyOptional({ example: '1 cái rách bao bì, đã loại' })
  @IsOptional() @IsString() @MaxLength(500)
  note?: string;

  // 07/12/2026 (10.1) — kiểm kê làm tồn TĂNG mà vượt sức chứa ô: hàng mềm gửi force=true để xác nhận (tối đa +30%).
  @ApiPropertyOptional({ example: false, description: '07/12/2026 (10.1) — xác nhận kiểm kê tăng vượt sức chứa ô (chỉ hàng mềm, tối đa +30%).' })
  @IsOptional() @IsBoolean()
  force?: boolean;

  // 08/11/2026 — chống ghi trùng khi app gửi lại.
  @ApiPropertyOptional({
    example: '0b6f7c1e-3a5d-4c1e-9a52-7d1f0c2b9e11',
    description: 'Mã thao tác do app sinh (UUID). Gửi lại cùng mã → trả kết quả cũ, không ghi lần 2.',
  })
  @IsOptional() @IsString({ message: 'client_event_id phải là chuỗi' }) @MaxLength(100, { message: 'client_event_id tối đa 100 ký tự' })
  client_event_id?: string;
}

/** K3 — chuyển hàng sang ô khác (cùng kho), ghi sổ cái 2 chiều. */
export class TransferStockDto {
  @ApiProperty({ example: '66f0...' })
  @IsMongoId()
  to_bin_location_id!: string;

  @ApiProperty({ example: 5 })
  @IsInt() @Min(1) @Max(1000000)
  quantity!: number;

  @ApiPropertyOptional({ example: false, description: 'Bỏ qua chặn vượt sức chứa ô đích' })
  @IsOptional() @IsBoolean()
  force?: boolean;

  @ApiPropertyOptional()
  @IsOptional() @IsString() @MaxLength(500)
  note?: string;

  // 08/11/2026 — chống ghi trùng khi app gửi lại.
  @ApiPropertyOptional({
    example: '0b6f7c1e-3a5d-4c1e-9a52-7d1f0c2b9e11',
    description: 'Mã thao tác do app sinh (UUID). Gửi lại cùng mã → trả kết quả cũ, không ghi lần 2.',
  })
  @IsOptional() @IsString({ message: 'client_event_id phải là chuỗi' }) @MaxLength(100, { message: 'client_event_id tối đa 100 ký tự' })
  client_event_id?: string;
}

/**
 * 10/10/2026 — sửa gán nhầm: dời 1 dòng "SKU trên ô" sang ô khác.
 * Ô hết hàng → chỉ đổi ô. Ô còn hàng → chuyển TOÀN BỘ số đang có (ghi sổ cái
 * như "chuyển ô") rồi bỏ dòng cũ.
 */
export class MoveAssignmentDto {
  @ApiProperty({ example: '66f0...', description: 'Ô đúng (cùng kho)' })
  @IsMongoId()
  to_bin_location_id!: string;

  @ApiPropertyOptional({ example: false, description: 'Bỏ qua chặn vượt sức chứa ô đích' })
  @IsOptional() @IsBoolean()
  force?: boolean;

  @ApiPropertyOptional({ example: 'Gán nhầm ô lúc thiết lập kho' })
  @IsOptional() @IsString() @MaxLength(500)
  note?: string;
}

/** 06/12/2026 — mức tối thiểu của mã ở ô lấy hàng (null = thôi theo dõi bổ sung). */
export class SetMinQuantityDto {
  @ApiProperty({ example: 20, nullable: true, description: 'Tồn ≤ mức này → vào danh sách "Cần bổ sung" và báo Warehouse Staff. null = không theo dõi.' })
  @ValidateIf((o: SetMinQuantityDto) => o.min_quantity !== null)
  @IsInt({ message: 'min_quantity phải là số nguyên hoặc null' })
  @Min(0)
  @Max(100_000)
  min_quantity!: number | null;
}
