import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import axios from 'axios';
import * as bcrypt from 'bcrypt';
import { Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { describeError } from '../../common/utils/log-error.util';
import type { AiProviderConfig } from '../../config/ai.config';
import { recordActivity } from '../activity-log/activity-log.util';
import { ActivityLog, type ActivityLogDocument } from '../activity-log/schemas/activity-log.schema';
import { User, type UserDocument } from '../users/schemas';
import {
  decryptToken,
  encryptToken,
} from '../marketplace-integration/common/utils/token-encryption.util';
import {
  AI_PROVIDER_PRESETS,
  AI_TASK_DEFAULTS,
  AI_TEMPERATURE_DEMO_LEVELS,
  AI_TEMPERATURE_DEMO_PROMPT,
  AI_TEMPERATURE_DEMO_RUNS,
  AI_TIMEOUT_DEFAULT_MS,
  type AiProviderKey,
  type AiProviderPreset,
  type AiTaskKey,
  type AiTaskParams,
  presetOf,
  samplingBody,
} from './ai-settings.presets';
import type { AiTaskParamsDto, AiTaskSettingsDto, RevealAiKeyDto, TestAiSettingsDto, UpdateAiSettingsDto } from './dto/ai-settings.dto';
import { AiSettings, type AiSettingsDocument, type AiTaskSettings } from './schemas/ai-settings.schema';

/** Nguồn cấu hình đang có hiệu lực: web (DB), biến môi trường của server, hoặc chưa có gì (AI tắt). */
export type AiSettingsSource = 'db' | 'env' | 'none';

export interface AiSettingsView {
  provider: AiProviderKey;
  baseUrl: string;
  model: string;
  /** null = dùng chung `model`. */
  visionModel: string | null;
  timeoutMs: number;
  hasApiKey: boolean;
  /** 4 ký tự cuối key đã lưu trên web; null nếu key đến từ .env hoặc chưa có. */
  apiKeyLast4: string | null;
  /** 07/12/2026 (10.4) — phiếu nhập kho bắt buộc thử đọc AI trước khi lưu. */
  requireReceiptOcr: boolean;
  source: AiSettingsSource;
  presets: readonly AiProviderPreset[];
  /** AOFP-765 — tham số đang có hiệu lực của từng việc. */
  tasks: AiTaskView[];
  updatedAt: Date | null;
}

export interface AiTemperatureDemoResult {
  ok: boolean;
  prompt: string;
  runs: { temperature: number; outputs: string[] }[];
  error: string | null;
}

export interface AiTaskView {
  task: AiTaskKey;
  temperature: number;
  maxTokens: number | null;
  /** true = việc trả kết quả cho máy đọc: mặc định temperature 0, nên giữ 0 (AOFP-791: Admin vẫn đổi được). */
  machineRead: boolean;
  defaultTemperature: number;
  defaultMaxTokens: number | null;
  /** true = Admin đã lưu số riêng (khác dòng mặc định). */
  customized: boolean;
}

export interface AiTaskTryResult {
  ok: boolean;
  latencyMs: number;
  /** Câu trả lời của AI (cắt tối đa TRY_MAX_CHARS ký tự). */
  content: string | null;
  /** "stop" = trả lời xong · "length" = bị cắt vì max_tokens · "invalid_json" = nhà cung cấp từ chối vì JSON dở dang (thường cũng do max_tokens). */
  finishReason: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  error: string | null;
}

export interface RevealedAiKey {
  apiKey: string;
  /** Key đang có hiệu lực lấy từ đâu. */
  source: Exclude<AiSettingsSource, 'none'>;
}

export interface AiConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  /** id model nhà cung cấp trả về (đã sắp xếp, tối đa MAX_MODELS). */
  models: string[];
  /** Model đang nhập có trong danh sách không; null khi không kiểm được. */
  modelFound: boolean | null;
  error: string | null;
}

interface Resolved {
  provider: AiProviderConfig | null;
  visionModel: string;
}

/**
 * Ca mẫu cho nút Chạy thử: đúng prompt + khung JSON của việc thật, dữ liệu đầu vào là ca mẫu cố định (không có dữ liệu khách).
 * Service của từng việc tự đăng ký qua `registerTry` — module này không import ngược các service đó (tránh vòng lặp).
 */
export interface AiTryRequest {
  messages: { role: string; content: string }[];
  schemaName: string;
  schema: object;
}
const TRY_MAX_CHARS = 4000;

// shortcut: cache riêng từng pod, pod khác thấy cấu hình mới chậm tối đa 30s; nhiều pod cần tức thì thì chuyển sang Redis pub/sub.
const CACHE_TTL_MS = 30_000;
const TEST_TIMEOUT_MS = 10_000;
const MAX_MODELS = 500;
const SETTINGS_KEY = 'default';

/** Gemini trả "models/gemini-2.5-flash"; chat completions nhận "gemini-2.5-flash". */
export function parseModelIds(body: unknown): string[] {
  const data = (body as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return [];
  const ids = data
    .map((row) => (row as { id?: unknown } | null)?.id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0)
    .map((id) => id.replace(/^models\//, ''));
  return [...new Set(ids)].sort((a, b) => a.localeCompare(b)).slice(0, MAX_MODELS);
}

/** Lỗi nhà cung cấp → câu tiếng Việt cho Admin; không bao giờ kèm key. */
export function describeConnectionError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (status === 401 || status === 403) return 'API key sai hoặc không có quyền.';
    if (status === 404) return 'Không tìm thấy endpoint — kiểm tra lại URL.';
    if (status === 429) return 'Nhà cung cấp đang giới hạn số lần gọi, thử lại sau.';
    if (status !== undefined) return `Nhà cung cấp trả lỗi HTTP ${String(status)}.`;
    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') return 'Hết thời gian chờ phản hồi.';
    return 'Không kết nối được tới URL này.';
  }
  return 'Không kết nối được tới nhà cung cấp.';
}

function trimmed(value: string | null | undefined): string | null {
  const t = value?.trim();
  return t === undefined || t === '' ? null : t;
}

@Injectable()
export class AiSettingsService {
  private readonly logger = new Logger(AiSettingsService.name);
  private cache: { value: Resolved; expiresAt: number } | null = null;

  constructor(
    private readonly configService: ConfigService,
    @InjectModel(AiSettings.name) private readonly model: Model<AiSettingsDocument>,
    @InjectModel(ActivityLog.name) private readonly activityModel: Model<ActivityLogDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
  ) {}

  private readonly tryBuilders = new Map<AiTaskKey, () => Promise<AiTryRequest>>();

  /** AOFP-765 — service của một việc đăng ký ca mẫu (prompt thật) cho nút Chạy thử. */
  registerTry(task: AiTaskKey, build: () => Promise<AiTryRequest>): void {
    this.tryBuilders.set(task, build);
  }

  /** Nhà cung cấp AI đang dùng; null = AI tắt (dịch vụ dùng câu mẫu / bắt nhập tay). */
  async getProvider(): Promise<AiProviderConfig | null> {
    return (await this.resolve()).provider;
  }

  /** 07/12/2026 (10.4) — phiếu nhập kho hàng bán có bắt buộc thử đọc AI trước khi lưu không (mặc định không). */
  async isReceiptOcrRequired(): Promise<boolean> {
    return (await this.findDoc())?.require_receipt_ocr === true;
  }

  /** AOFP-765 — temperature / max_tokens của 1 việc: số Admin lưu, chưa lưu thì mặc định (= số viết cứng trước đây). */
  async getTaskParams(task: AiTaskKey): Promise<AiTaskParams> {
    const saved = (await this.findDoc())?.tasks?.find((t) => t.task === task);
    return effectiveTask(task, saved).params;
  }

  /** Model đọc ảnh phiếu NCC. */
  async getVisionModel(): Promise<string> {
    return (await this.resolve()).visionModel;
  }

  async view(): Promise<AiSettingsView> {
    const doc = await this.findDoc();
    const presets = AI_PROVIDER_PRESETS;
    if (doc?.api_key_enc) {
      return {
        provider: doc.provider,
        baseUrl: doc.base_url,
        model: doc.model,
        visionModel: doc.vision_model,
        timeoutMs: doc.timeout_ms,
        hasApiKey: true,
        apiKeyLast4: doc.api_key_last4,
        requireReceiptOcr: doc.require_receipt_ocr === true, // document cũ (lean) chưa có field → false
        source: 'db',
        presets,
        tasks: taskViews(doc.tasks),
        updatedAt: doc.updatedAt,
      };
    }
    const env = this.envResolved();
    const base = doc ?? null;
    const fallbackPreset = presetOf('groq');
    return {
      provider: base?.provider ?? 'groq',
      baseUrl: base?.base_url ?? env.provider?.baseUrl ?? fallbackPreset.baseUrl,
      model: base?.model ?? env.provider?.model ?? fallbackPreset.defaultModel,
      visionModel: base ? base.vision_model : env.visionModel,
      timeoutMs: base?.timeout_ms ?? env.provider?.timeoutMs ?? AI_TIMEOUT_DEFAULT_MS,
      hasApiKey: env.provider !== null,
      apiKeyLast4: null,
      requireReceiptOcr: base?.require_receipt_ocr === true,
      source: env.provider ? 'env' : 'none',
      presets,
      tasks: taskViews(base?.tasks),
      updatedAt: base?.updatedAt ?? null,
    };
  }

  async update(dto: UpdateAiSettingsDto, actorId: string): Promise<AiSettingsView> {
    const current = await this.view();
    const provider = dto.provider ?? current.provider;
    const switched = provider !== current.provider;
    const preset = presetOf(provider);

    const baseUrl = (trimmed(dto.base_url) ?? (switched ? preset.baseUrl : current.baseUrl)).replace(/\/+$/, '');
    if (!baseUrl) {
      throw new AppException('AI_BASE_URL_REQUIRED', 'Nhà cung cấp tự nhập cần có URL API.', HttpStatus.BAD_REQUEST);
    }
    const model = trimmed(dto.model) ?? (switched ? preset.defaultModel : current.model);
    if (!model) {
      throw new AppException('AI_MODEL_REQUIRED', 'Hãy chọn hoặc nhập tên model.', HttpStatus.BAD_REQUEST);
    }
    const visionModel =
      dto.vision_model === undefined ? (switched ? null : current.visionModel) : trimmed(dto.vision_model);

    const $set: Partial<AiSettings> = {
      provider,
      base_url: baseUrl,
      model,
      vision_model: visionModel,
      timeout_ms: dto.timeout_ms ?? current.timeoutMs,
      require_receipt_ocr: dto.require_receipt_ocr ?? current.requireReceiptOcr, // 07/12/2026 (10.4)
      updated_by: new Types.ObjectId(actorId),
    };
    if (dto.tasks !== undefined) {
      const stored = (await this.findDoc())?.tasks ?? [];
      $set.tasks = mergeTasks(stored, dto.tasks);
    }
    if (dto.api_key !== undefined) {
      const key = trimmed(dto.api_key);
      $set.api_key_enc = key ? encryptToken(key) : null;
      $set.api_key_last4 = key ? key.slice(-4) : null;
    }
    await this.model.updateOne({ key: SETTINGS_KEY }, { $set }, { upsert: true });
    this.cache = null;

    const keyNote =
      (dto.api_key === undefined ? '' : trimmed(dto.api_key) ? ', đổi API key' : ', xoá API key') +
      (dto.require_receipt_ocr === undefined ? '' : dto.require_receipt_ocr ? ', bật bắt buộc đọc phiếu AI' : ', tắt bắt buộc đọc phiếu AI') +
      (dto.tasks?.length
        ? `, tham số: ${dto.tasks.map((t) => `${t.task} t=${String(t.temperature)} max=${String(t.max_tokens ?? '-')}`).join('; ')}`
        : '');
    await recordActivity(this.activityModel, {
      category: 'auth',
      action: 'ai_settings.updated',
      summary: `Cập nhật cấu hình AI: ${preset.label} · ${model}${keyNote}`,
      actorId,
      entityType: 'ai_settings',
      entityCode: provider,
    });
    return this.view();
  }

  /**
   * Trả API key thật đang dùng (web hoặc .env) sau khi Admin nhập lại mật khẩu.
   * Mọi lần thử — đúng hay sai — đều ghi activity log; không bao giờ ghi key vào log.
   */
  async revealKey(dto: RevealAiKeyDto, actorId: string): Promise<RevealedAiKey> {
    const user = await this.userModel
      .findById(new Types.ObjectId(actorId))
      .select({ password: 1 })
      .lean<{ password?: string } | null>();
    if (!user?.password) {
      throw new AppException(
        'AI_REVEAL_PASSWORD_NOT_SET',
        'Tài khoản này chưa có mật khẩu (đăng nhập bằng Google). Đặt mật khẩu ở Hồ sơ rồi thử lại.',
        HttpStatus.BAD_REQUEST,
      );
    }
    // 400 thay vì 401: FE coi 401 là hết phiên và tự đăng xuất.
    if (!(await bcrypt.compare(dto.password, user.password))) {
      await this.logReveal(actorId, 'ai_settings.key_reveal_failed', 'Nhập sai mật khẩu khi xem API key AI');
      throw new AppException('AI_REVEAL_PASSWORD_INVALID', 'Mật khẩu không đúng.', HttpStatus.BAD_REQUEST);
    }
    const doc = await this.findDoc();
    const fromDb = doc?.api_key_enc ? this.decrypt(doc.api_key_enc) : null;
    const apiKey = fromDb ?? this.envResolved().provider?.apiKey ?? null;
    if (!apiKey) {
      throw new AppException('AI_KEY_MISSING', 'Chưa có API key nào trên web hay trong .env.', HttpStatus.NOT_FOUND);
    }
    const source = fromDb ? 'db' : 'env';
    await this.logReveal(
      actorId,
      'ai_settings.key_revealed',
      `Xem API key AI (${source === 'db' ? 'lưu trên web' : 'lấy từ .env'}) ••••${apiKey.slice(-4)}`,
    );
    return { apiKey, source };
  }

  private async logReveal(actorId: string, action: string, summary: string): Promise<void> {
    await recordActivity(this.activityModel, {
      category: 'auth',
      action,
      summary,
      actorId,
      entityType: 'ai_settings',
      entityCode: 'api_key',
    });
  }

  /** Gọi `GET {baseUrl}/models` bằng giá trị đang nhập (chưa lưu). Không ném lỗi — trả ok:false kèm lý do. */
  async test(dto: TestAiSettingsDto): Promise<AiConnectionTestResult> {
    const current = await this.view();
    const provider = dto.provider ?? current.provider;
    const preset = presetOf(provider);
    const baseUrl = (
      trimmed(dto.base_url) ?? (provider === current.provider ? current.baseUrl : preset.baseUrl)
    ).replace(/\/+$/, '');
    const apiKey = trimmed(dto.api_key) ?? (await this.storedOrEnvKey());
    if (!baseUrl) {
      throw new AppException('AI_BASE_URL_REQUIRED', 'Nhà cung cấp tự nhập cần có URL API.', HttpStatus.BAD_REQUEST);
    }
    if (!apiKey) {
      throw new AppException('AI_KEY_MISSING', 'Chưa có API key để kiểm tra.', HttpStatus.BAD_REQUEST);
    }
    const model = trimmed(dto.model);
    const started = Date.now();
    try {
      const res = await axios.get<unknown>(`${baseUrl}/models`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        timeout: TEST_TIMEOUT_MS,
      });
      const models = parseModelIds(res.data);
      return {
        ok: true,
        latencyMs: Date.now() - started,
        models,
        modelFound: model && models.length > 0 ? models.includes(model) : null,
        error: null,
      };
    } catch (error: unknown) {
      this.logger.warn(`Kiểm tra kết nối AI (${provider}) thất bại: ${describeError(error)}`);
      return {
        ok: false,
        latencyMs: Date.now() - started,
        models: [],
        modelFound: null,
        error: describeConnectionError(error),
      };
    }
  }

  /**
   * AOFP-765 — gửi 1 ca mẫu của việc `task` với tham số đang nhập (chưa lưu), để Admin thấy tác dụng trước khi lưu.
   * Không ném lỗi nhà cung cấp — trả ok:false kèm lý do.
   */
  async tryTask(task: AiTaskKey, dto: AiTaskParamsDto): Promise<AiTaskTryResult> {
    const build = this.tryBuilders.get(task);
    if (!build) {
      // Đọc phiếu không đăng ký ca mẫu: cần ảnh thật.
      throw new AppException('AI_TASK_TRY_UNSUPPORTED', 'Đọc phiếu cần ảnh thật — hãy thử ở màn nhập kho.', HttpStatus.BAD_REQUEST);
    }
    const provider = await this.getProvider();
    if (!provider) {
      throw new AppException('AI_KEY_MISSING', 'Chưa có API key để chạy thử.', HttpStatus.BAD_REQUEST);
    }
    const started = Date.now();
    try {
      const { messages, schemaName, schema } = await build();
      const body = { model: provider.model, ...samplingBody({ temperature: dto.temperature, maxTokens: dto.max_tokens ?? null }), messages };
      const post = (responseFormat: object): Promise<{ data: unknown }> =>
        axios.post<unknown>(
          `${provider.baseUrl}/chat/completions`,
          { ...body, response_format: responseFormat },
          { headers: { Authorization: `Bearer ${provider.apiKey}` }, timeout: provider.timeoutMs },
        );
      const res = await post({ type: 'json_schema', json_schema: { name: schemaName, strict: true, schema } }).catch((error: unknown) => {
        // Model không nhận json_schema (HTTP 400) → JSON thường, đúng như lượt gọi thật.
        if (axios.isAxiosError(error) && error.response?.status === 400 && rejectedJson(error) === undefined) return post({ type: 'json_object' });
        throw error;
      });
      return { ok: true, latencyMs: Date.now() - started, ...parseTryResponse(res.data), error: null };
    } catch (error: unknown) {
      this.logger.warn(`Chạy thử AI (${task}) thất bại: ${describeError(error)}`);
      const rejected = rejectedJson(error);
      if (rejected !== undefined) {
        // Không phải lỗi kết nối: AI có trả lời nhưng câu dở dang — báo như một câu bị bỏ để Admin biết cần nới max tokens.
        return { ok: true, latencyMs: Date.now() - started, content: rejected, finishReason: 'invalid_json', promptTokens: null, completionTokens: null, error: null };
      }
      return {
        ok: false,
        latencyMs: Date.now() - started,
        content: null,
        finishReason: null,
        promptTokens: null,
        completionTokens: null,
        error: describeConnectionError(error),
      };
    }
  }

  /**
   * AOFP-837 — hỏi cùng một câu ngắn vài lần ở temperature 0 và 1 để Admin thấy tận mắt: ở 0 lặp lại, ở 1 mỗi lần một khác.
   * Không lưu gì. Một lượt lỗi (thường là 429) thì báo ok:false cho cả lần minh hoạ.
   */
  async temperatureDemo(): Promise<AiTemperatureDemoResult> {
    const provider = await this.getProvider();
    if (!provider) {
      throw new AppException('AI_KEY_MISSING', 'Chưa có API key để chạy thử.', HttpStatus.BAD_REQUEST);
    }
    const ask = async (temperature: number): Promise<string> => {
      const res = await axios.post<unknown>(
        `${provider.baseUrl}/chat/completions`,
        { model: provider.model, temperature, messages: [{ role: 'user', content: AI_TEMPERATURE_DEMO_PROMPT }] },
        { headers: { Authorization: `Bearer ${provider.apiKey}` }, timeout: provider.timeoutMs },
      );
      return (parseTryResponse(res.data).content ?? '').trim();
    };
    try {
      const runs = await Promise.all(
        AI_TEMPERATURE_DEMO_LEVELS.map(async (temperature) => ({
          temperature,
          outputs: await Promise.all(Array.from({ length: AI_TEMPERATURE_DEMO_RUNS }, () => ask(temperature))),
        })),
      );
      return { ok: true, prompt: AI_TEMPERATURE_DEMO_PROMPT, runs, error: null };
    } catch (error: unknown) {
      this.logger.warn(`Minh hoạ temperature thất bại: ${describeError(error)}`);
      return { ok: false, prompt: AI_TEMPERATURE_DEMO_PROMPT, runs: [], error: describeConnectionError(error) };
    }
  }

  private async resolve(): Promise<Resolved> {
    if (this.cache && this.cache.expiresAt > Date.now()) return this.cache.value;
    const doc = await this.findDoc();
    let value = this.envResolved();
    if (doc?.api_key_enc) {
      const apiKey = this.decrypt(doc.api_key_enc);
      if (apiKey) {
        value = {
          provider: {
            name: doc.provider,
            apiKey,
            baseUrl: doc.base_url,
            model: doc.model,
            timeoutMs: doc.timeout_ms,
          },
          visionModel: doc.vision_model ?? doc.model,
        };
      }
    }
    this.cache = { value, expiresAt: Date.now() + CACHE_TTL_MS };
    return value;
  }

  private envResolved(): Resolved {
    const provider = this.configService.get<AiProviderConfig | null>('ai.provider', null) ?? null;
    const visionModel = this.configService.get<string>('ai.visionModel') ?? provider?.model ?? '';
    return { provider, visionModel };
  }

  private async storedOrEnvKey(): Promise<string | null> {
    const doc = await this.findDoc();
    if (doc?.api_key_enc) return this.decrypt(doc.api_key_enc);
    return this.envResolved().provider?.apiKey ?? null;
  }

  private decrypt(value: string): string | null {
    try {
      return decryptToken(value);
    } catch (error: unknown) {
      // Đổi TOKEN_ENCRYPTION_KEY thì key cũ không giải được — Admin phải nhập lại.
      this.logger.error(`Không giải mã được API key AI đã lưu: ${describeError(error)}`);
      return null;
    }
  }

  private async findDoc(): Promise<AiSettings | null> {
    return this.model
      .findOne({ key: SETTINGS_KEY })
      .select({
        provider: 1,
        base_url: 1,
        model: 1,
        vision_model: 1,
        api_key_enc: 1,
        api_key_last4: 1,
        timeout_ms: 1,
        require_receipt_ocr: 1,
        tasks: 1,
        updatedAt: 1,
      })
      .lean<AiSettings>();
  }
}

function defaultOf(task: AiTaskKey): (typeof AI_TASK_DEFAULTS)[number] {
  const found = AI_TASK_DEFAULTS.find((d) => d.task === task);
  if (!found) throw new Error(`Thiếu mặc định cho việc AI "${task}"`);
  return found;
}

/** Tham số hiệu lực: số Admin đã lưu, chưa lưu thì mặc định. */
function effectiveTask(task: AiTaskKey, saved: AiTaskSettings | undefined): { params: AiTaskParams; customized: boolean } {
  const def = defaultOf(task);
  if (!saved) return { params: { temperature: def.temperature, maxTokens: def.maxTokens }, customized: false };
  return { params: { temperature: saved.temperature, maxTokens: saved.max_tokens ?? null }, customized: true };
}

export function taskViews(saved: AiTaskSettings[] | undefined): AiTaskView[] {
  return AI_TASK_DEFAULTS.map((def) => {
    const { params, customized } = effectiveTask(def.task, saved?.find((t) => t.task === def.task));
    return {
      task: def.task,
      temperature: params.temperature,
      maxTokens: params.maxTokens,
      machineRead: def.machineRead,
      defaultTemperature: def.temperature,
      defaultMaxTokens: def.maxTokens,
      customized,
    };
  });
}

/** Thay các việc được gửi lên; việc trùng mặc định thì bỏ dòng (quay về mặc định). */
export function mergeTasks(stored: AiTaskSettings[], incoming: AiTaskSettingsDto[]): AiTaskSettings[] {
  const byTask = new Map(stored.map((t) => [t.task, t]));
  for (const t of incoming) {
    const def = defaultOf(t.task);
    const maxTokens = t.max_tokens ?? null;
    if (t.temperature === def.temperature && maxTokens === def.maxTokens) byTask.delete(t.task);
    else byTask.set(t.task, { task: t.task, temperature: t.temperature, max_tokens: maxTokens });
  }
  return AI_TASK_DEFAULTS.flatMap((d) => byTask.get(d.task) ?? []);
}

/**
 * Groq trả HTTP 400 `json_validate_failed` khi câu trả lời không khớp khung JSON — đo thật 25/12: max_tokens 200 cho hướng dẫn đóng gói
 * ra lỗi này chứ không phải finish_reason "length". Trả phần AI đã viết (null nếu không kèm); undefined = lỗi khác.
 */
// shortcut: chỉ nhận mã lỗi của Groq; nhà cung cấp khác báo kiểu khác thì vẫn hiện "HTTP 400" — gặp thì thêm mã vào đây.
export function rejectedJson(error: unknown): string | null | undefined {
  if (!axios.isAxiosError(error)) return undefined;
  const body = (error.response?.data as { error?: { code?: unknown; failed_generation?: unknown } } | undefined)?.error;
  if (body?.code !== 'json_validate_failed') return undefined;
  return typeof body.failed_generation === 'string' ? body.failed_generation.slice(0, TRY_MAX_CHARS) : null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Đọc `choices[0]` + `usage` của Chat Completions; trường nào thiếu thì null. */
export function parseTryResponse(body: unknown): Pick<AiTaskTryResult, 'content' | 'finishReason' | 'promptTokens' | 'completionTokens'> {
  const root = (body ?? {}) as { choices?: unknown; usage?: { prompt_tokens?: unknown; completion_tokens?: unknown } };
  const first = (Array.isArray(root.choices) ? root.choices[0] : undefined) as
    | { message?: { content?: unknown }; finish_reason?: unknown }
    | undefined;
  const content = typeof first?.message?.content === 'string' ? first.message.content.slice(0, TRY_MAX_CHARS) : null;
  return {
    content,
    finishReason: typeof first?.finish_reason === 'string' ? first.finish_reason : null,
    promptTokens: numberOrNull(root.usage?.prompt_tokens),
    completionTokens: numberOrNull(root.usage?.completion_tokens),
  };
}
