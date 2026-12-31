import { PackagingInspectionLineDto } from '../../packaging-materials/dto/packaging-material.dto';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsMongoId, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested,
} from 'class-validator';
import { InspectionResult, ReturnReason, ReturnType } from '../enums/return.enums';
import { DeliveryFailureReason } from '../enums/delivery-failure-reason.enum';
import { RETURN_BOX_STATES, type ReturnBoxState } from '../return-cost.util';
import { IsProofPhotoUrls } from '../../proof-photos/is-proof-photo-urls.decorator';

export class ReturnItemDto {
  @ApiProperty({ example: 'ATD-M-01' }) @IsString() @MaxLength(100) seller_sku!: string;
  @ApiProperty({ example: 1 }) @IsInt() @Min(1) quantity!: number;
  @ApiProperty({ enum: ReturnReason }) @IsEnum(ReturnReason) reason_code!: ReturnReason;
}

export class ExchangeItemDto {
  @ApiProperty({ example: 'ATD-L-01' }) @IsString() @MaxLength(100) seller_sku!: string;
  @ApiProperty({ example: 1 }) @IsInt() @Min(1) quantity!: number;
}

/** [Admin — đóng vai khách] Giả lập khách yêu cầu trả hàng / hoàn tiền / đổi hàng. */
export class CreateReturnDto {
  @ApiProperty() @IsMongoId() order_group_id!: string;

  @ApiProperty({ enum: [ReturnType.RETURN_REFUND, ReturnType.REFUND_ONLY, ReturnType.EXCHANGE] })
  @IsIn([ReturnType.RETURN_REFUND, ReturnType.REFUND_ONLY, ReturnType.EXCHANGE])
  type!: ReturnType.RETURN_REFUND | ReturnType.REFUND_ONLY | ReturnType.EXCHANGE;

  @ApiPropertyOptional({ type: [ExchangeItemDto], description: 'BẮT BUỘC khi type = exchange: hàng khách muốn đổi sang' })
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ExchangeItemDto)
  exchange_items?: ExchangeItemDto[];

  @ApiProperty({ type: [ReturnItemDto] })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ReturnItemDto)
  items!: ReturnItemDto[];

  @ApiPropertyOptional({ example: 'Áo bị lỗi đường may' }) @IsOptional() @IsString() @MaxLength(1000)
  customer_note?: string;
}

export class ReturnActionDto {
  @ApiProperty({ example: 0 }) @IsInt() @Min(0) expected_version!: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class InspectionLineDto {
  @ApiProperty() @IsString() @MaxLength(100) seller_sku!: string;
  @ApiProperty({ example: 1 }) @IsInt() @Min(1) quantity!: number;
  /** Kiểm chỉ còn 2 kết quả: nhập lại ô bán hoặc loại bỏ (đã bỏ "cách ly" 19/12/2026). */
  @ApiProperty({ enum: [InspectionResult.RESTOCK, InspectionResult.DISCARD] })
  @IsIn([InspectionResult.RESTOCK, InspectionResult.DISCARD])
  result!: InspectionResult;
  @ApiPropertyOptional({ description: 'Bắt buộc khi result = restock' }) @IsOptional() @IsMongoId() warehouse_id?: string;
  @ApiPropertyOptional({ description: 'Bắt buộc khi result = restock — ô nhập lại' }) @IsOptional() @IsMongoId() bin_location_id?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) note?: string;
  /** 22/10/2026 — ô chọn chưa có mã này mà mã đang ở ô khác → 409 WH_SKU_IN_OTHER_BIN; true = xác nhận. */
  @ApiPropertyOptional({ example: false }) @IsOptional() @IsBoolean() confirm_other_bin?: boolean;
}

export class InspectReturnDto {
  @ApiProperty({ example: 2 }) @IsInt() @Min(0) expected_version!: number;

  @ApiProperty({ type: [InspectionLineDto], description: 'Tổng số lượng các dòng của mỗi SKU PHẢI bằng số lượng trả của SKU đó' })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => InspectionLineDto)
  lines!: InspectionLineDto[];

  @ApiPropertyOptional({ type: [PackagingInspectionLineDto], description: 'G4 — kiểm luôn thùng/xốp đi kèm hàng hoàn' })
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => PackagingInspectionLineDto)
  packaging?: PackagingInspectionLineDto[];

  @ApiPropertyOptional({
    enum: RETURN_BOX_STATES,
    description: '25/12/2026 — khách gửi về bằng gì: own_reusable = thùng của mình còn tốt (phải kèm dòng `packaging` để nhập lại kho), own_damaged = thùng của mình đã hỏng, other_packaging = bao bì khác.',
  })
  @IsOptional() @IsIn(RETURN_BOX_STATES)
  box_state?: ReturnBoxState;

  @ApiPropertyOptional({ type: [String], description: '10/11/2026 — ảnh hàng hoàn lúc kiểm (tối đa 3, URL từ POST /proof-photos). Không bắt buộc.' })
  @IsOptional() @IsProofPhotoUrls()
  photo_urls?: string[];
}

/** Địa chỉ giao vừa hỏi lại khách, chỉ dùng cho kiện này. */
export class RedeliverAddressDto {
  @ApiProperty({ example: '47/88 Nguyễn Văn Đậu' }) @IsString() @MinLength(3) @MaxLength(255) street!: string;
  @ApiProperty({ example: 'Phường Gia Định' }) @IsString() @MinLength(2) @MaxLength(120) ward_name!: string;
  @ApiProperty({ example: 'Thành phố Hồ Chí Minh' }) @IsString() @MinLength(2) @MaxLength(120) province_name!: string;
  @ApiProperty({ example: '0377168254' }) @Matches(/^0\d{9}$/, { message: 'Số điện thoại phải có 10 số, bắt đầu bằng 0.' }) phone!: string;
}

/** 31/12/2026 — [Admin, Chủ cửa hàng] giao lại nguyên kiện đang chờ ở kho. */
export class RedeliverDto {
  @ApiProperty({ example: 0 }) @IsInt() @Min(0) expected_version!: number;
  @ApiProperty({ enum: DeliveryFailureReason, description: 'Lý do giao chưa tới: khách không nghe máy, hẹn lại, từ chối, sai địa chỉ → khách trả phí; còn lại shop trả.' })
  @IsEnum(DeliveryFailureReason) reason_code!: DeliveryFailureReason;
  @ApiProperty({ description: 'Đã gọi khách và khách đồng ý số tiền mới. Bắt buộc true khi khách trả thêm phí.' }) @IsBoolean() customer_agreed!: boolean;
  @ApiProperty({ example: 260000, description: 'Số tiền thu khách đang hiện trên màn; khác số máy chủ tính → 409 RMA_REDELIVER_TOTAL_CHANGED.' })
  @IsInt() @Min(0) expected_total!: number;
  @ApiPropertyOptional({ type: RedeliverAddressDto }) @IsOptional() @ValidateNested() @Type(() => RedeliverAddressDto) to_location?: RedeliverAddressDto;
  @ApiPropertyOptional({ description: 'Ca hãng tới lấy (GET /shipments/pickup-shifts). Bỏ trống = ca sớm nhất.' }) @IsOptional() @IsInt() pickup_shift_id?: number;
  @ApiPropertyOptional({ example: 'sau 17h', description: 'Khách hẹn nhận lúc nào, gửi kèm cho hãng.' }) @IsOptional() @IsString() @MaxLength(100) delivery_note?: string;
}

/** 31/12/2026 — [Admin, Chủ cửa hàng] tạo đơn mới cho khách từ kiện đã nhập kho xong. */
export class RenewOrderDto {
  @ApiProperty({ example: 2 }) @IsInt() @Min(0) expected_version!: number;
  @ApiProperty() @IsBoolean() customer_agreed!: boolean;
  @ApiProperty({ example: 260000 }) @IsInt() @Min(0) expected_total!: number;
}

/** 25/12/2026 — [Admin, Chủ cửa hàng] ghi phí ship chuyến về thật của 1 phiếu trả. */
export class SetReturnFeeDto {
  @ApiProperty({ example: 25000, nullable: true, description: 'Đồng. null = bỏ số đã nhập, quay về số ước tính.' })
  @ValidateIf((o: SetReturnFeeDto) => o.amount_vnd !== null) @IsInt() @Min(0) @Max(10_000_000)
  amount_vnd!: number | null;
  @ApiPropertyOptional({ example: 'Theo hóa đơn GHN ngày 24/12' }) @IsOptional() @IsString() @MaxLength(500) note?: string;
}
