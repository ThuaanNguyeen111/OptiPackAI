import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { PROCEDURE_MAX_STEPS, PROCEDURE_REASONS, PROCEDURE_TEXT_MAX, type ProcedureReason } from '../utils/procedure.util';

export class ProcedureStepDto {
  @ApiPropertyOptional({ nullable: true, description: 'Mã bước. Bước mới thêm thì bỏ trống, BE tự cấp mã.' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  code?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Câu hướng dẫn (bỏ trống với khối `placements`).' })
  @IsOptional()
  @IsString()
  @MaxLength(PROCEDURE_TEXT_MAX, { message: `Câu hướng dẫn tối đa ${String(PROCEDURE_TEXT_MAX)} ký tự` })
  text?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(PROCEDURE_TEXT_MAX, { message: `Lưu ý tối đa ${String(PROCEDURE_TEXT_MAX)} ký tự` })
  tip?: string | null;
}

/** AOFP-772 — lưu quy trình mẫu (sửa thẳng, áp cho kiện sau). */
export class SaveProcedureDto {
  @ApiProperty({ description: 'Version đang xem (0 = quy trình mặc định). Khác bản hiện tại → 409.' })
  @IsInt({ message: 'expected_version phải là số nguyên' })
  @Min(0)
  expected_version!: number;

  @ApiProperty({ type: [ProcedureStepDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(PROCEDURE_MAX_STEPS, { message: `Quy trình tối đa ${String(PROCEDURE_MAX_STEPS)} bước` })
  @ValidateNested({ each: true })
  @Type(() => ProcedureStepDto)
  steps!: ProcedureStepDto[];

  @ApiProperty({ enum: PROCEDURE_REASONS })
  @IsIn(PROCEDURE_REASONS, { message: 'reason không hợp lệ' })
  reason!: ProcedureReason;

  @ApiPropertyOptional({ nullable: true, description: 'Bắt buộc khi reason = other.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

/** AOFP-772 — hoàn tác quy trình về một bản cũ (chỉ Admin). */
export class RevertProcedureDto {
  @ApiProperty({ description: 'Version đang xem.' })
  @IsInt()
  @Min(0)
  expected_version!: number;

  @ApiProperty({ description: 'Bản muốn quay về; 0 = quy trình mặc định.' })
  @IsInt()
  @Min(0)
  to_version!: number;
}
