import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { BIN_OCCUPANCY_VALUES } from '../bin-occupancy.util';

/**
 * AOFP-359 — query của `GET /warehouse/warehouses/:warehouseId/bin-locations` và
 * `GET /warehouse/zones/:zoneId/bin-locations`. `occupancy` sai giá trị → service trả
 * 400 `WH_INVALID_OCCUPANCY` (mã riêng, không phải lỗi validate chung).
 */
export class ListBinLocationsQueryDto {
  @ApiPropertyOptional({ enum: BIN_OCCUPANCY_VALUES, description: 'Lọc theo tình trạng chứa hàng của ô. Bỏ trống = mọi ô.' })
  @IsOptional()
  @IsString({ message: 'occupancy phải là chuỗi' })
  occupancy?: string;

  @ApiPropertyOptional({ enum: ['true', 'false'], description: 'true = gồm cả ô đã tắt (mặc định chỉ ô đang dùng).' })
  @IsOptional()
  @IsIn(['true', 'false'], { message: 'include_inactive chỉ nhận true/false' })
  include_inactive?: 'true' | 'false';
}
