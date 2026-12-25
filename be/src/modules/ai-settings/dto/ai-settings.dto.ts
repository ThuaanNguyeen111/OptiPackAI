import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  AI_MAX_TOKENS_MAX,
  AI_MAX_TOKENS_MIN,
  AI_PROVIDER_VALUES,
  AI_TASK_VALUES,
  AI_TEMPERATURE_MAX,
  AI_TIMEOUT_MAX_MS,
  AI_TIMEOUT_MIN_MS,
  type AiProviderKey,
  type AiTaskKey,
} from '../ai-settings.presets';

const URL_OPTS = { require_tld: false, require_protocol: true, protocols: ['http', 'https'] };

/** 22/12/2026 (AOFP-765) — temperature / max_tokens của 1 việc. */
export class AiTaskParamsDto {
  @ApiProperty({ minimum: 0, maximum: AI_TEMPERATURE_MAX })
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'temperature phải là số' })
  @Min(0)
  @Max(AI_TEMPERATURE_MAX)
  temperature!: number;

  @ApiPropertyOptional({ minimum: AI_MAX_TOKENS_MIN, maximum: AI_MAX_TOKENS_MAX, description: 'null = không gửi max_tokens.' })
  @IsOptional()
  @ValidateIf((o: AiTaskParamsDto) => o.max_tokens !== null)
  @IsInt({ message: 'max_tokens phải là số nguyên' })
  @Min(AI_MAX_TOKENS_MIN)
  @Max(AI_MAX_TOKENS_MAX)
  max_tokens?: number | null;

  @ApiPropertyOptional({ description: 'AOFP-791 — true = Admin mở khoá temperature của việc bị khoá (chỉ việc `unlockable`).' })
  @IsOptional()
  @IsBoolean()
  unlocked?: boolean;
}

export class AiTaskSettingsDto extends AiTaskParamsDto {
  @ApiProperty({ enum: AI_TASK_VALUES })
  @IsIn(AI_TASK_VALUES, { message: 'Việc AI không hợp lệ' })
  task!: AiTaskKey;
}

/** Lưu cấu hình AI. Trường không gửi giữ nguyên. */
export class UpdateAiSettingsDto {
  @ApiPropertyOptional({ enum: AI_PROVIDER_VALUES })
  @IsOptional()
  @IsIn(AI_PROVIDER_VALUES, { message: 'Nhà cung cấp AI không hợp lệ' })
  provider?: AiProviderKey;

  @ApiPropertyOptional({ description: 'Bỏ trống = URL mặc định của nhà cung cấp. Bắt buộc với "custom".' })
  @IsOptional()
  @IsUrl(URL_OPTS, { message: 'base_url phải là URL http(s)' })
  @MaxLength(300)
  base_url?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  model?: string;

  @ApiPropertyOptional({ description: 'null hoặc rỗng = dùng chung model chính.' })
  @IsOptional()
  @ValidateIf((o: UpdateAiSettingsDto) => o.vision_model !== null)
  @IsString()
  @MaxLength(200)
  vision_model?: string | null;

  @ApiPropertyOptional({ description: 'Không gửi = giữ key cũ. null = xoá key (tắt AI).' })
  @IsOptional()
  @ValidateIf((o: UpdateAiSettingsDto) => o.api_key !== null)
  @IsString()
  @MaxLength(500)
  api_key?: string | null;

  @ApiPropertyOptional({ minimum: AI_TIMEOUT_MIN_MS, maximum: AI_TIMEOUT_MAX_MS })
  @IsOptional()
  @IsInt()
  @Min(AI_TIMEOUT_MIN_MS)
  @Max(AI_TIMEOUT_MAX_MS)
  timeout_ms?: number;

  @ApiPropertyOptional({ description: '07/12/2026 (10.4) — true = phiếu nhập kho hàng bán BẮT BUỘC thử đọc phiếu bằng AI trước khi lưu (AI lỗi thì gửi `ocr_attempt_id`). Mặc định false.' })
  @IsOptional()
  @IsBoolean()
  require_receipt_ocr?: boolean;

  @ApiPropertyOptional({ type: [AiTaskSettingsDto], description: 'AOFP-765 — chỉ các việc gửi lên bị thay; việc không gửi giữ nguyên.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(AI_TASK_VALUES.length)
  @ValidateNested({ each: true })
  @Type(() => AiTaskSettingsDto)
  tasks?: AiTaskSettingsDto[];
}

/** Thử kết nối với giá trị đang nhập (chưa lưu). api_key bỏ trống = dùng key đã lưu. */
export class TestAiSettingsDto {
  @ApiPropertyOptional({ enum: AI_PROVIDER_VALUES })
  @IsOptional()
  @IsIn(AI_PROVIDER_VALUES, { message: 'Nhà cung cấp AI không hợp lệ' })
  provider?: AiProviderKey;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl(URL_OPTS, { message: 'base_url phải là URL http(s)' })
  @MaxLength(300)
  base_url?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  model?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  api_key?: string;
}

/** Nhập lại mật khẩu tài khoản đang đăng nhập để xem API key thật. */
export class RevealAiKeyDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Hãy nhập mật khẩu' })
  @MaxLength(200)
  password!: string;
}
