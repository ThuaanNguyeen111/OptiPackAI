import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';

export const BOARD_NOTE_TONES = ['success', 'danger', 'info'] as const;
export type BoardNoteTone = (typeof BOARD_NOTE_TONES)[number];

/** AOFP-534 — kết quả lần quét gần nhất, điện thoại hiện to ngay dưới camera. */
export class HandoffBoardNoteDto {
  @ApiProperty({ maxLength: 160, example: 'Đã lấy 1 × KHOAC-003-TRANG-L' })
  @IsString()
  @MaxLength(160)
  text!: string;

  @ApiProperty({ enum: BOARD_NOTE_TONES })
  @IsIn(BOARD_NOTE_TONES)
  tone!: BoardNoteTone;
}

/** AOFP-538 — nút điện thoại bấm được (vd Hoàn tất lấy hàng): điện thoại gửi `code` như một lần quét, web làm việc đó. */
export class HandoffBoardActionDto {
  @ApiProperty({ maxLength: 60, example: 'OPTIPACK:HOAN-TAT-LAY' })
  @IsString()
  @MaxLength(60)
  code!: string;

  @ApiProperty({ maxLength: 60, example: 'Hoàn tất lấy hàng' })
  @IsString()
  @MaxLength(60)
  label!: string;
}

/** AOFP-534 — một dòng cần quét (vd một SKU cần lấy). */
export class HandoffBoardItemDto {
  @ApiProperty({ maxLength: 100, example: 'KHOAC-003-TRANG-L' })
  @IsString()
  @MaxLength(100)
  title!: string;

  @ApiPropertyOptional({ maxLength: 120, example: 'Ô KA-D2-T03-T02-2 · Khu KA' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  subtitle?: string;

  @ApiPropertyOptional({ maxLength: 160, example: 'Lô PN-261127-1RBD · Khay B ×1' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  detail?: string;

  @ApiProperty({ minimum: 0 })
  @IsInt()
  @Min(0)
  done!: number;

  @ApiProperty({ minimum: 0 })
  @IsInt()
  @Min(0)
  total!: number;

  @ApiPropertyOptional({ description: 'Dòng đang lấy (điện thoại tô nổi).' })
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

/** AOFP-534 — web gửi danh sách cần quét + kết quả gần nhất cho điện thoại đang làm máy quét. */
export class HandoffBoardDto {
  @ApiPropertyOptional({ type: HandoffBoardNoteDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => HandoffBoardNoteDto)
  note?: HandoffBoardNoteDto;

  @ApiPropertyOptional({ type: HandoffBoardActionDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => HandoffBoardActionDto)
  action?: HandoffBoardActionDto;

  @ApiProperty({ type: [HandoffBoardItemDto], maxItems: 100 })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => HandoffBoardItemDto)
  items!: HandoffBoardItemDto[];
}
