import { accessoryFrameFor } from './accessory-frames';
import { ProductCategory } from '../../common/enums/product-category.enum';
import { HttpStatus, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import axios from 'axios';
import { Model } from 'mongoose';
import type { AiProviderConfig } from '../../config/ai.config';
import { AppException } from '../../common/exceptions/app-exception';
import { AiSettingsService } from '../ai-settings/ai-settings.service';
import { samplingBody } from '../ai-settings/ai-settings.presets';
import { extractJsonContent } from '../orders/consolidation-rule-ai.service';
import { PRODUCT_MODEL_ERROR_CODES as E } from './product-models.errors';
import { toModelResponse, type ProductModelLean } from './product-models.service';
import { ProductModel } from './schemas/product-model.schema';

/** Khung AI chọn trong thư viện. `type` giữ cho tab web mở từ trước bản này. */
export interface ModelPromptDraft {
  type: 'library';
  reason: string;
  model: Record<string, unknown>;
  model_name: string;
}

export interface LibraryCandidate {
  name: string;
  kind: string;
  category_key: string | null;
}

const MAX_CANDIDATES = 80;

/** Phụ kiện mềm chưa có khung riêng thì dùng khung phụ kiện chung. */
// \b của JS chỉ hiểu chữ ASCII ("mũ" không có ranh giới sau "ũ") — dùng lookaround theo chữ Unicode.
const SOFT_GOODS = /(?<!\p{L})(mũ|nón|lưỡi trai|dép|tất|vớ|khăn|thắt lưng|dây nịt|ví|găng|cà vạt|kẹp tóc|băng đô|bờm|khẩu trang)(?!\p{L})/iu;

/**
 * Sửa lựa chọn khung của AI cho phụ kiện. Trả chỉ số khung (0-based) cần dùng thay, hoặc null khi giữ nguyên.
 * - Câu mô tả khớp một khung cụ thể có trong thư viện (mũ, dép, ví…) mà AI không chọn gì hoặc chọn khung
 *   phụ kiện chung (kính + hộp) → dùng khung cụ thể.
 * - Không có khung cụ thể và AI không chọn gì → khung phụ kiện chung.
 * `aiPick`: chỉ số khung AI chọn, null khi AI thấy không khung nào hợp.
 */
export function softGoodsFallback(prompt: string, candidates: LibraryCandidate[], aiPick: number | null = null): number | null {
  const frame = accessoryFrameFor(prompt);
  const specific = frame ? candidates.findIndex((c) => c.name === frame.name) : -1;
  if (specific >= 0) return aiPick === null || candidates[aiPick]?.category_key === 'accessory' ? specific : null;
  if (aiPick !== null || !SOFT_GOODS.test(prompt)) return null;
  const i = candidates.findIndex((c) => c.category_key === 'accessory');
  return i >= 0 ? i : null;
}

function systemPrompt(candidates: LibraryCandidate[]): string {
  const list = candidates
    .map((c, i) => `${String(i + 1)}. ${c.name} (${c.kind === 'garment' ? 'quần áo, có bước gập' : 'hàng cứng'}${c.category_key ? `, loại ${c.category_key}` : ''})`)
    .join('\n');
  return [
    'Bạn chọn KHUNG DÁNG 3D cho một sản phẩm của shop thời trang từ câu mô tả tiếng Việt của nhân viên kho.',
    'Khung chỉ quyết định dáng; kích thước thật luôn lấy theo số đo của từng SKU khi gắn, nên KHÔNG cần đoán kích thước.',
    'Chọn một khung trong thư viện dưới đây, ghi số thứ tự vào "library_index".',
    'Quần áo, váy/đầm, áo khoác, túi xách, giày: chọn khung gần dáng nhất kể cả khi không trùng hẳn (VD "đầm suông" → khung váy/đầm).',
    'Mũ, nón, dép, tất, khăn, thắt lưng, ví: chọn khung cùng tên nếu có (VD "mũ lưỡi trai" → khung Mũ lưỡi trai); phụ kiện khác → khung phụ kiện (loại accessory).',
    'Không khung nào giống dáng món hàng (VD chai, lọ, đồ điện tử) → "library_index": 0.',
    '"reason": 1 câu tiếng Việt ngắn giải thích vì sao chọn khung này.',
    'Thư viện:',
    list || '(trống)',
    'Chỉ trả về JSON {"library_index": integer, "reason": string}, không kèm chữ nào khác.',
  ].join('\n');
}

const RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['library_index', 'reason'],
  properties: { library_index: { type: 'integer' }, reason: { type: 'string' } },
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Kiểm output AI: `index` 0-based, null = AI thấy không khung nào hợp. Sai định dạng / ngoài danh sách → null. */
export function parseModelPromptDraft(raw: unknown, candidateCount: number): { index: number | null; reason: string } | null {
  if (!isRecord(raw) || typeof raw.reason !== 'string' || typeof raw.library_index !== 'number') return null;
  const index = raw.library_index;
  if (!Number.isInteger(index) || index < 0 || index > candidateCount) return null;
  return { index: index === 0 ? null : index - 1, reason: raw.reason.trim().slice(0, 200) };
}

/**
 * Từ câu mô tả ("đầm suông dài", "mũ lưỡi trai") ra khung dáng 3D.
 * Cùng khuôn ConsolidationRuleAiService: CHỈ gửi câu chữ + tên khung trong thư viện, không gửi dữ liệu SKU/đơn.
 * AI không tạo bản ghi — FE cho Admin xem trước rồi mới gắn bằng các API sẵn có.
 */
@Injectable()
export class ModelPromptAiService implements OnModuleInit {
  private readonly logger = new Logger(ModelPromptAiService.name);

  constructor(
    private readonly aiSettings: AiSettingsService,
    @InjectModel(ProductModel.name) private readonly modelModel: Model<ProductModel>,
  ) {}

  /** AOFP-765 — ca mẫu cho nút Chạy thử: thư viện khung thật + câu mô tả mẫu. */
  onModuleInit(): void {
    this.aiSettings.registerTry('model_prompt', async () => ({
      messages: messagesOf(systemPrompt((await this.library()).candidates), 'mũ len'),
      schemaName: 'model_frame',
      schema: RESPONSE_SCHEMA,
    }));
  }

  private async library(): Promise<{ docs: ProductModelLean[]; candidates: LibraryCandidate[] }> {
    // Khung theo loại trước (dáng chuẩn, có bước gập), rồi file tải lên.
    const order: Record<string, number> = { category: 0, upload: 1 };
    // Hình đại diện và mô hình vật tư (thùng, túi, chống sốc) không phải dáng sản phẩm.
    const docs = (await this.modelModel.find({ status: 'active', source: { $ne: 'primitive' }, used_for: { $ne: 'material' } }).sort({ updated_at: -1 }).limit(MAX_CANDIDATES).lean<ProductModelLean[]>().exec())
      .sort((a, b) => (order[a.source] ?? 3) - (order[b.source] ?? 3));
    return { docs, candidates: docs.map((d) => ({ name: d.name, kind: d.kind, category_key: d.category_key ?? null })) };
  }

  async draft(prompt: string): Promise<ModelPromptDraft> {
    const provider = await this.aiSettings.getProvider();
    if (!provider) throw unavailable('Chưa cấu hình AI — hãy chọn khung trong thư viện hoặc tải file GLB.');
    const { docs, candidates } = await this.library();

    let raw: unknown;
    try {
      raw = await this.callProvider(provider, systemPrompt(candidates), prompt.trim());
    } catch (error: unknown) {
      this.logger.warn(`AI "${provider.name}" lỗi khi dựng khung 3D: ${error instanceof Error ? error.message : String(error)}`);
      throw unavailable('AI tạm thời không chọn được khung — hãy chọn trong thư viện hoặc tải file GLB.');
    }
    const parsed = parseModelPromptDraft(raw, docs.length);
    if (!parsed) {
      this.logger.warn(`AI "${provider.name}" trả khung 3D sai định dạng — bỏ qua.`);
      throw unavailable('AI trả kết quả không dùng được — hãy thử câu mô tả khác.');
    }
    const swapped = softGoodsFallback(prompt, candidates, parsed.index);
    const doc = docs[swapped ?? parsed.index ?? -1];
    if (!doc) {
      throw new AppException(E.PROMPT_NO_MATCH, 'Thư viện chưa có khung nào giống món này — hãy tải file GLB lên.', HttpStatus.UNPROCESSABLE_ENTITY);
    }
    let reason = parsed.reason;
    if (swapped !== null && swapped !== parsed.index) {
      reason =
        doc.category_key === ProductCategory.ACCESSORY
          ? `Chưa có khung riêng cho món này nên dùng khung "${doc.name}". Có file GLB thật thì tải lên để thay.`
          : `Dùng khung "${doc.name}" có sẵn trong thư viện.`;
    }
    return { type: 'library', reason, model: toModelResponse(doc), model_name: `${provider.name}/${provider.model}` };
  }

  private async callProvider(provider: AiProviderConfig, system: string, text: string): Promise<unknown> {
    const body = {
      model: provider.model,
      ...samplingBody(await this.aiSettings.getTaskParams('model_prompt')), // AOFP-765
      messages: messagesOf(system, text),
    };
    const post = async (responseFormat: object): Promise<unknown> => {
      const response = await axios.post<unknown>(
        `${provider.baseUrl}/chat/completions`,
        { ...body, response_format: responseFormat },
        { headers: { Authorization: `Bearer ${provider.apiKey}` }, timeout: provider.timeoutMs },
      );
      return extractJsonContent(response.data);
    };
    try {
      return await post({ type: 'json_schema', json_schema: { name: 'model_frame', strict: true, schema: RESPONSE_SCHEMA } });
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 400) return post({ type: 'json_object' });
      throw error;
    }
  }
}

/** Tin nhắn gửi AI — lượt thật và lượt chạy thử dùng chung. */
function messagesOf(system: string, text: string): { role: string; content: string }[] {
  return [
    { role: 'system', content: system },
    { role: 'user', content: text },
  ];
}

function unavailable(message: string): AppException {
  return new AppException(E.PROMPT_AI_UNAVAILABLE, message, HttpStatus.SERVICE_UNAVAILABLE);
}
