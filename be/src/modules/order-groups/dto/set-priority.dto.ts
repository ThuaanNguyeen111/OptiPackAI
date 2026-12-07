import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

/** 07/12/2026 (rà nhập bậy 10.9) — hỏa tốc mà hạn quá 1 ngày thì không còn là hỏa tốc. */
export const MAX_EXPRESS_DEADLINE_HOURS = 24;

const PRIORITIES = ['normal', 'express'] as const;

export class SetPriorityDto {
  @ApiProperty({ enum: PRIORITIES })
  @IsIn(PRIORITIES)
  order_priority!: (typeof PRIORITIES)[number];

  @ApiPropertyOptional({
    description: 'Số giờ hành chính cho tới hạn đóng gói (1–24) — CHỈ áp dụng khi order_priority=express (mặc định 4h)',
    example: 4,
    minimum: 1,
    maximum: MAX_EXPRESS_DEADLINE_HOURS,
  })
  @IsOptional()
  @IsInt({ message: 'deadline_hours phải là số nguyên (giờ)' })
  @Min(1, { message: 'deadline_hours tối thiểu 1 giờ' })
  @Max(MAX_EXPRESS_DEADLINE_HOURS, { message: `Hạn đóng gói hỏa tốc tối đa ${String(MAX_EXPRESS_DEADLINE_HOURS)} giờ` })
  deadline_hours?: number;
}
