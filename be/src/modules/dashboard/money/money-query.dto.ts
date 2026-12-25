import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { MONEY_LINES, type MoneyLine } from './order-money.util';

/** 25/12/2026 — GET /dashboard/money/entries. */
export class MoneyEntriesQueryDto {
  @ApiProperty({ enum: MONEY_LINES }) @IsIn(MONEY_LINES, { message: 'line không hợp lệ' }) line!: MoneyLine;
  @ApiPropertyOptional({ description: 'ISO; mặc định 30 ngày trước `to`' }) @IsOptional() @IsString() from?: string;
  @ApiPropertyOptional({ description: 'ISO; mặc định bây giờ' }) @IsOptional() @IsString() to?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() platform?: string;
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional({ default: 20, maximum: 100 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}
