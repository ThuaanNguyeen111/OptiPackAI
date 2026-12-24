import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsEnum, IsIn, IsInt, IsMongoId, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { HANDOVER_MISSING_REASONS, type HandoverMissingReason } from '../pickup-handover.util';
import { IsProofPhotoUrls } from '../../proof-photos/is-proof-photo-urls.decorator';
import { DeliveryFailureReason } from '../enums/delivery-failure-reason.enum';
import { ToLocationDto } from '../../shipping/dto/shipping.dto';

export class StartShipmentDto {
  @ApiProperty({ example: '66f0...' })
  @IsMongoId()
  order_group_id!: string;

  @ApiPropertyOptional({ example: 'Giao buổi chiều' })
  @IsOptional() @IsString() @MaxLength(500)
  note?: string;

  // Gộp thi_dev (04/10/2026) — chọn hãng + dịch vụ để ghi cước/ETA lên vận đơn
  // (GET /shipping/quote/:groupId). 01/12/2026 — bắt buộc (bỏ shop tự giao), trừ đơn Tiki và nhóm hỏa tốc (tự chọn Ahamove).
  @ApiPropertyOptional({ example: 'GHN' })
  @IsOptional() @IsString() @MaxLength(30)
  carrier_code?: string;

  @ApiPropertyOptional({ example: 'LIGHT' })
  @IsOptional() @IsString() @MaxLength(30)
  service_code?: string;

  @ApiPropertyOptional({ example: '2026-10-05T09:00:00+07:00', description: 'Lịch hãng đến lấy hàng' })
  @IsOptional() @IsDateString()
  pickup_at?: string;

  @ApiPropertyOptional({ example: 202612231, description: 'AOFP-771 — mã ca từ GET /shipments/pickup-shifts; bỏ trống = ca sớm nhất' })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  pickup_shift_id?: number;

  // C4 (14/10/2026) — chỉ dùng khi hãng là API (GHN): sửa/bổ sung địa chỉ gửi hãng cho đơn bị che.
  @ApiPropertyOptional({ type: () => ToLocationDto })
  @IsOptional() @ValidateNested() @Type(() => ToLocationDto)
  to_location?: ToLocationDto;
  // 01/12/2026 — bỏ shop tự giao: không còn `shipper_id`; nhóm hỏa tốc bỏ trống hãng = tự chọn Ahamove.
}

/** C4 (14/10/2026) — PATCH /shipments/:id/to-location. */
export class UpdateToLocationDto extends ToLocationDto {
  @ApiPropertyOptional({ example: 202612231, description: 'AOFP-771 — ca mới khi ca đã hẹn qua giờ' })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  pickup_shift_id?: number;
}

/** C4 — POST /shipments/:id/carrier/cancel. */
export class CancelCarrierDto {
  @ApiPropertyOptional({ example: 'GHN-CO001', description: 'Mã lý do huỷ của GHN (GHN-CO001/CO002/CO003/GHN-CANCEL-OTHER). Bỏ trống = không gửi.' })
  @IsOptional() @IsString() @MaxLength(40)
  reason_code?: string;

  @ApiPropertyOptional({ example: 'Khách đổi địa chỉ, tạo lại vận đơn' })
  @IsOptional() @IsString() @MaxLength(500)
  note?: string;
}

/** C5 (14/10/2026) — POST /shipments/:id/carrier/simulate (chỉ môi trường demo). */
export class SimulateCarrierStatusDto {
  @ApiProperty({ example: 'picked', description: 'Trạng thái GHN muốn mô phỏng: picked, storing, transporting, delivering, delivered, delivery_fail, returning, returned, lost, damage... (không gồm cancel / ready_to_pick)' })
  @IsString() @MaxLength(40)
  status!: string;

  @ApiPropertyOptional({ example: 'GHN-DFC1A4', description: 'Mã lý do của GHN (giao thất bại: GHN-DFC1A4 không nghe máy, GHN-DCD0A8 khách đổi ý...)' })
  @IsOptional() @IsString() @MaxLength(40)
  reason_code?: string;

  @ApiPropertyOptional({ example: 'Khách không nghe máy' })
  @IsOptional() @IsString() @MaxLength(300)
  reason?: string;

  @ApiPropertyOptional({ example: 'L88K7P', description: 'Chỉ mô phỏng kiện mang mã hãng này (trang shipper quét nhãn). Bỏ trống = mọi kiện.' })
  @IsOptional() @IsString() @MaxLength(60)
  order_code?: string;
}

/** AOFP-771 — POST /shipments/:id/carrier/book: chọn ca mới khi ca cũ đã qua. */
export class BookCarrierDto {
  @ApiPropertyOptional({ example: 202612231 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  pickup_shift_id?: number;
}

/** AOFP-771 — POST /shipments/:id/carrier/pickup-shift. */
export class ChangePickupShiftDto {
  @ApiProperty({ example: 3, description: 'Mã ca từ GET /shipments/pickup-shifts' })
  @Type(() => Number) @IsInt() @Min(1)
  pickup_shift_id!: number;
}

/** POST /shipments/:id/parcels/:parcelNo/confirm-lost. */
export class ConfirmLostDto {
  @ApiProperty({ example: 'Đã gọi GHN, kho Tân Bình xác nhận không tìm thấy kiện.' })
  @IsString() @MinLength(5) @MaxLength(500)
  note!: string;
}

/** 25/12/2026 — PUT /shipments/:id/parcels/:parcelNo/compensation. */
export class SetCompensationDto {
  @ApiProperty({ example: 300000, nullable: true, description: 'Đồng, số thực nhận. null = bỏ số đã nhập.' })
  @ValidateIf((o: SetCompensationDto) => o.amount_vnd !== null) @IsInt() @Min(0) @Max(100_000_000)
  amount_vnd!: number | null;

  @ApiPropertyOptional({ example: 'GHN chuyển khoản ngày 23/12' }) @IsOptional() @IsString() @MaxLength(500)
  note?: string;
}

/** POST /shipments/lost/:lossId/answer. */
export class AnswerLostDto {
  @ApiProperty({ enum: ['resend', 'decline'], description: 'resend = khách muốn gửi lại; decline = khách không nhận nữa' })
  @IsIn(['resend', 'decline'])
  decision!: 'resend' | 'decline';
}

export class HandoverParcelDto {
  @ApiProperty() @IsMongoId()
  shipment_id!: string;

  @ApiProperty({ example: 1 }) @Type(() => Number) @IsInt() @Min(1)
  parcel_no!: number;
}

export class MissingParcelDto extends HandoverParcelDto {
  @ApiProperty({ enum: HANDOVER_MISSING_REASONS }) @IsIn(HANDOVER_MISSING_REASONS)
  reason!: HandoverMissingReason;
}

/** AOFP-771 — POST /shipments/handover. */
export class HandoverDto {
  @ApiProperty({ type: [HandoverParcelDto] })
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => HandoverParcelDto)
  items!: HandoverParcelDto[];

  @ApiPropertyOptional({ type: [MissingParcelDto] })
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => MissingParcelDto)
  missing?: MissingParcelDto[];
}

/** AOFP-771 — GET /shipments/pickup-schedule. */
export class PickupScheduleQueryDto {
  @ApiPropertyOptional({ example: '2026-12-23', description: 'Ngày theo giờ VN; bỏ trống = hôm nay' })
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date phải có dạng YYYY-MM-DD' })
  date?: string;
}

/** AOFP-771 — GET /shipments/pickup-shifts. */
export class PickupShiftQueryDto {
  @ApiProperty({ example: 'GHN' })
  @IsString() @MinLength(1) @MaxLength(30)
  carrier_code!: string;
}

export class SchedulePickupDto {
  @ApiProperty({ example: '2026-10-05T09:00:00+07:00' })
  @IsDateString()
  pickup_at!: string;
}

/** Mọi nút đổi trạng thái vận đơn đều gửi version đọc được lần gần nhất. */
export class ShipmentActionDto {
  @ApiProperty({ example: 0, description: 'Field "version" của vận đơn đọc được lần gần nhất' })
  @IsInt() @Min(0)
  expected_version!: number;

  @ApiPropertyOptional({ example: 'Khách nhận tại bảo vệ tòa nhà' })
  @IsOptional() @IsString() @MaxLength(500)
  note?: string;
}

const PHOTO_URLS_EXAMPLE = ['https://res.cloudinary.com/<cloud>/image/upload/v1/optipack/proof/abc.jpg'];

/** Giao thành công (vận đơn hãng bảng cước / Tiki tới lấy). 01/12/2026 — bỏ shop tự giao: ảnh không bắt buộc, bỏ quét nhãn kiện. */
export class DeliverShipmentDto extends ShipmentActionDto {
  @ApiPropertyOptional({ type: [String], example: PHOTO_URLS_EXAMPLE, description: 'Ảnh đính kèm (tối đa 3), URL lấy từ POST /proof-photos. Không bắt buộc.' })
  @IsOptional() @IsProofPhotoUrls()
  photo_urls?: string[];
}

export class FailShipmentDto extends ShipmentActionDto {
  @ApiPropertyOptional({ type: [String], example: PHOTO_URLS_EXAMPLE, description: 'Ảnh bằng chứng (tối đa 3), URL lấy từ POST /proof-photos. Không bắt buộc.' })
  @IsOptional() @IsProofPhotoUrls()
  photo_urls?: string[];

  @ApiProperty({ enum: DeliveryFailureReason, example: DeliveryFailureReason.CUSTOMER_UNREACHABLE })
  @IsEnum(DeliveryFailureReason)
  reason_code!: DeliveryFailureReason;

  @ApiPropertyOptional({ example: '2026-09-28T17:00:00+07:00', description: 'Giờ khách hẹn giao lại (dùng với customer_rescheduled). Nút "Giao lại" mở đúng giờ này.' })
  @IsOptional() @IsDateString()
  reschedule_at?: string;
}

export class RetryShipmentDto extends ShipmentActionDto {
  @ApiPropertyOptional({ example: 'Khách gọi lại, đang ở nhà', description: 'Bắt buộc nếu giao lại SỚM hơn giờ cho phép — ghi vào lịch sử.' })
  @IsOptional() @IsString() @MinLength(3) @MaxLength(300)
  override_reason?: string;
}
