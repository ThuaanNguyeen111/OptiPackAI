import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsString, Length, Max, Min } from 'class-validator';
import { MAX_UNIT_COST_VND, UNIT_COST_REQUIRED_MESSAGE } from './stock-receipt.dto';

/** Sửa giá nhập của lô đã nhập (gõ nhầm, hoặc thay giá ước tính bằng giá thật). */
export class UpdateLotCostDto {
  @ApiProperty({ example: 108000, minimum: 1, maximum: MAX_UNIT_COST_VND, description: 'Giá nhập 1 cái, đồng.' })
  @IsInt({ message: UNIT_COST_REQUIRED_MESSAGE })
  @Min(1, { message: UNIT_COST_REQUIRED_MESSAGE })
  @Max(MAX_UNIT_COST_VND, { message: UNIT_COST_REQUIRED_MESSAGE })
  unit_cost_vnd!: number;

  @ApiProperty({ example: 'Gõ nhầm thừa một số 0', minLength: 5, maxLength: 300 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Phải ghi lý do sửa giá.' })
  @Length(5, 300, { message: 'Lý do sửa giá dài từ 5 đến 300 ký tự.' })
  reason!: string;
}
