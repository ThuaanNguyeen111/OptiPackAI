import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { PROFIT_LINES, type ProfitLine } from './goods-cost.util';
import { MONEY_LINES, type MoneyLine } from './order-money.util';

const ENTRY_LINES = [...MONEY_LINES, ...PROFIT_LINES] as const;

/** 25/12/2026 — GET /dashboard/money/entries. */
export class MoneyEntriesQueryDto {
  @ApiProperty({ enum: ENTRY_LINES }) @IsIn(ENTRY_LINES, { message: 'line không hợp lệ' }) line!: MoneyLine | ProfitLine;
  @ApiPropertyOptional({ description: 'ISO; mặc định 30 ngày trước `to`' }) @IsOptional() @IsString() from?: string;
  @ApiPropertyOptional({ description: 'ISO; mặc định bây giờ' }) @IsOptional() @IsString() to?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() platform?: string;
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional({ default: 20, maximum: 100 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}
