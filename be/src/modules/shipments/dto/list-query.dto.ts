import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsISO8601, IsMongoId, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ShipmentStatus } from '../enums/shipment-status.enum';
import { ReturnReason, ReturnStatus } from '../enums/return.enums';
import { RETURN_TABS, type ReturnTab } from '../return-list.util';

/** (09/10/2026) Phân trang chung — trước đây đọc chuỗi trần, id sai định dạng lọt thành 500. */
class PageQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'page phải là số nguyên' })
  @Min(1, { message: 'page phải ≥ 1' })
  page?: number;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit phải ≥ 1' })
  @Max(100, { message: 'limit tối đa 100' })
  limit?: number;
}

export class ListShipmentsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ShipmentStatus })
  @IsOptional()
  @IsEnum(ShipmentStatus, { message: 'status không hợp lệ' })
  status?: ShipmentStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsMongoId({ message: 'order_group_id phải là ObjectId hợp lệ' })
  order_group_id?: string;

  @ApiPropertyOptional({ enum: ['true', 'false'], description: 'true = chỉ vận đơn quá hạn giao' })
  @IsOptional()
  @IsIn(['true', 'false'], { message: 'overdue chỉ nhận true/false' })
  overdue?: 'true' | 'false';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  trip_code?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  carrier_code?: string;

  /** 10/11/2026 — Phân trang kiểu con trỏ cho app: truyền `updatedAt` của vận đơn cuối trang trước. */
  @ApiPropertyOptional({ description: 'Con trỏ phân trang: `updatedAt` của vận đơn cuối trang trước (ISO). Có `before` thì bỏ qua `page`.' })
  @IsOptional()
  @IsISO8601({}, { message: 'before phải là thời điểm ISO' })
  before?: string;
}

/** 25/12/2026 — GET /shipments/lost-parcels. */
export class LostParcelsQueryDto extends PageQueryDto {}

export class ListReturnsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ReturnStatus })
  @IsOptional()
  @IsEnum(ReturnStatus, { message: 'status không hợp lệ' })
  status?: ReturnStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsMongoId({ message: 'order_group_id phải là ObjectId hợp lệ' })
  order_group_id?: string;

  /** 25/12/2026 — lọc theo lý do của món trong phiếu. */
  @ApiPropertyOptional({ enum: ReturnReason })
  @IsOptional()
  @IsEnum(ReturnReason, { message: 'reason_code không hợp lệ' })
  reason_code?: ReturnReason;

  @ApiPropertyOptional({ description: 'Phiếu tạo từ lúc này (ISO)' })
  @IsOptional()
  @IsISO8601({}, { message: 'from phải là thời điểm ISO' })
  from?: string;

  @ApiPropertyOptional({ description: 'Phiếu tạo trước lúc này (ISO)' })
  @IsOptional()
  @IsISO8601({}, { message: 'to phải là thời điểm ISO' })
  to?: string;

  @ApiPropertyOptional({
    enum: ['loss_desc', 'loss_asc', 'newest', 'work_first'],
    description: 'loss_* = theo tiền lỗ (chỉ Admin, Chủ cửa hàng); newest = mới tạo trước; work_first = Cần xử lý, Kho đang xử lý, Đã xong. Không truyền = mới cập nhật trước.',
  })
  @IsOptional()
  @IsIn(['loss_desc', 'loss_asc', 'newest', 'work_first'], { message: 'sort chỉ nhận loss_desc / loss_asc / newest / work_first' })
  sort?: 'loss_desc' | 'loss_asc' | 'newest' | 'work_first';

  @ApiPropertyOptional({ enum: RETURN_TABS, description: 'need_action = chờ duyệt hoặc chưa tạo được đơn thay thế; warehouse = chờ hàng về, kho đã nhận; done = còn lại' })
  @IsOptional()
  @IsIn(RETURN_TABS, { message: 'tab chỉ nhận need_action / warehouse / done' })
  tab?: ReturnTab;

  @ApiPropertyOptional({ description: 'Tìm trong mã phiếu, mã đơn, mã nhóm, SKU, tên hàng; không cần gõ dấu' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}
