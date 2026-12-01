import { accessoryFrameFor } from './accessory-frames';
import { ProductCategory } from '../../common/enums/product-category.enum';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import axios from 'axios';
import { Model } from 'mongoose';
import type { AiProviderConfig } from '../../config/ai.config';
import { AppException } from '../../common/exceptions/app-exception';
import { AiSettingsService } from '../ai-settings/ai-settings.service';
import { extractJsonContent } from '../orders/consolidation-rule-ai.service';
import { CLOSURES_BY_SHAPE, PRIMITIVE_PARAM_KEYS, PRIMITIVE_PARAM_RANGES, normalizeClosure, type PrimitiveParamKey } from './primitive-params';
import { PRODUCT_MODEL_ERROR_CODES as E } from './product-models.errors';
import { toModelResponse, type ProductModelLean } from './product-models.service';
import {
  PRIMITIVE_CLOSURES,
  PRIMITIVE_FINISHES,
  PRIMITIVE_SHAPES,
  ProductModel,
  type PrimitiveClosure,
  type PrimitiveFinish,
  type PrimitiveShape,
} from './schemas/product-model.schema';

/** Khung AI chọn: dùng lại một mô hình trong thư viện, hoặc dựng hình cơ bản với thông số AI đặt. */
export type ModelPromptDraft =
  | { type: 'library'; reason: string; model: Record<string, unknown> }
  | {
      type: 'primitive';
      reason: string;
      name: string;
      shape: PrimitiveShape;
      params: Partial<Record<PrimitiveParamKey, number>>;
      body_color: string;
      cap_color: string;
      finish: PrimitiveFinish;
      closure: PrimitiveClosure | null;
    };

export interface LibraryCandidate {
  name: string;
  kind: string;
  category_key: string | null;
}

const MAX_CANDIDATES = 80;
const HEX = /^#[0-9a-f]{6}$/i;

function paramGuide(): string {
  return PRIMITIVE_SHAPES.map((shape) => {
    const ranges = Object.entries(PRIMITIVE_PARAM_RANGES[shape])
      .map(([key, r]) => `${key} ${String(r.min)}–${String(r.max)}`)
      .join(', ');
    return `- "${shape}": ${ranges}`;
  }).join('\n');
}

/** Hàng mềm / dáng không phải chai-lọ-hũ-tuýp-hộp: hình cơ bản không vẽ đúng, dùng khung phụ kiện. */
// \b của JS chỉ hiểu chữ ASCII ("mũ" không có ranh giới sau "ũ") — dùng lookaround theo chữ Unicode.
const SOFT_GOODS = /(?<!\p{L})(mũ|nón|lưỡi trai|dép|tất|vớ|khăn|thắt lưng|dây nịt|ví|găng|cà vạt|kẹp tóc|băng đô|bờm|khẩu trang)(?!\p{L})/iu;

/**
 * Sửa lựa chọn khung của AI cho hàng mềm. Trả chỉ số khung (0-based) cần dùng thay, hoặc null khi giữ nguyên.
 * - Câu mô tả khớp một khung phụ kiện cụ thể có trong thư viện (mũ, dép, ví…) mà AI chọn hình cơ bản hoặc khung
 *   phụ kiện chung (kính + hộp) → dùng khung cụ thể.
 * - Không có khung cụ thể, AI chọn hình cơ bản cho hàng mềm (VD "mũ lưỡi trai" → hũ) → khung phụ kiện chung.
 * `aiPick`: chỉ số khung AI chọn, null khi AI chọn hình cơ bản.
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
    'Cách 1 — "type": "library": dùng lại một khung trong thư viện dưới đây, ghi số thứ tự vào "library_index".',
    'Quần áo, váy/đầm, áo khoác, túi xách, giày, phụ kiện LUÔN dùng cách 1 (khung quần áo có bước gập); chọn khung gần dáng nhất kể cả khi không trùng hẳn (VD "đầm suông" → khung váy/đầm).',
    'Mũ, nón, dép, tất, khăn, thắt lưng, ví: chọn khung cùng tên trong thư viện nếu có (VD "mũ lưỡi trai" → khung Mũ lưỡi trai); găng tay và hàng mềm khác không có khung riêng → khung phụ kiện (loại accessory). TUYỆT ĐỐI không dựng hàng mềm thành hũ, trụ hay chai.',
    'Cách 2 — "type": "primitive": CHỈ cho hàng cứng thật sự có dáng chai, lọ, hũ, tuýp hoặc hộp (mỹ phẩm, nước hoa, hộp quà…). Dáng ("shape") và thông số % ("params", số nguyên trong khoảng):',
    paramGuide(),
    `Ở cách 2 chọn "finish" (chất liệu thân): matte (nhựa nhám), satin, gloss (nhựa bóng), glass (thuỷ tinh trong), frosted_glass (thuỷ tinh mờ), metal (kim loại/nhôm). Chọn "closure" (kiểu nắp) hợp dáng: ${PRIMITIVE_SHAPES.filter((sh) => CLOSURES_BY_SHAPE[sh].length > 0).map((sh) => `${sh}: ${CLOSURES_BY_SHAPE[sh].join('/')}`).join('; ')} (screw = nắp vặn, flip = nắp bật, pump = vòi bơm, dropper = ống nhỏ giọt, spray = vòi xịt); hộp đặt "screw". Vòi bơm / ống nhỏ giọt cần cap_height_pct 22–35.`,
    'Ở cách 2 đặt "name" ngắn (≤ 60 ký tự, tiếng Việt), "body_color" và "cap_color" dạng #rrggbb theo màu câu nói tới (không nói thì màu trung tính). Thông số không thuộc dáng đã chọn đặt 0.',
    'Ở cách 1 đặt "shape": "box", mọi thông số 0, "name" "", màu "#000000", "finish": "satin", "closure": "screw".',
    '"reason": 1 câu tiếng Việt ngắn giải thích vì sao chọn khung này.',
    'Thư viện:',
    list || '(trống)',
    'Chỉ trả về JSON {"type": string, "library_index": integer, "name": string, "shape": string, "params": {...}, "body_color": string, "cap_color": string, "finish": string, "closure": string, "reason": string}, không kèm chữ nào khác.',
  ].join('\n');
}

const RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['type', 'library_index', 'name', 'shape', 'params', 'body_color', 'cap_color', 'finish', 'closure', 'reason'],
  properties: {
    type: { type: 'string', enum: ['library', 'primitive'] },
    library_index: { type: 'integer' },
    name: { type: 'string' },
    shape: { type: 'string', enum: [...PRIMITIVE_SHAPES] },
    params: {
      type: 'object',
      additionalProperties: false,
      required: [...PRIMITIVE_PARAM_KEYS],
      properties: Object.fromEntries(PRIMITIVE_PARAM_KEYS.map((k) => [k, { type: 'integer' }])),
    },
    body_color: { type: 'string' },
    cap_color: { type: 'string' },
    finish: { type: 'string', enum: [...PRIMITIVE_FINISHES] },
    closure: { type: 'string', enum: [...PRIMITIVE_CLOSURES] },
    reason: { type: 'string' },
  },
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Kiểm output AI. Sai định dạng / chỉ số thư viện ngoài danh sách → null (503, Admin dùng form).
 * Thông số hình cơ bản bị kẹp vào khoảng hợp lệ thay vì từ chối — Admin vẫn chỉnh được ở form trước khi tạo.
 */
export function parseModelPromptDraft(
  raw: unknown,
  candidateCount: number,
  prompt: string,
): { type: 'library'; index: number; reason: string } | Extract<ModelPromptDraft, { type: 'primitive' }> | null {
  if (!isRecord(raw) || typeof raw.reason !== 'string') return null;
  const reason = raw.reason.trim().slice(0, 200);
  if (raw.type === 'library') {
    const index = Number(raw.library_index);
    if (!Number.isInteger(index) || index < 1 || index > candidateCount) return null;
    return { type: 'library', index: index - 1, reason };
  }
  if (raw.type !== 'primitive') return null;
  const shape = raw.shape as PrimitiveShape;
  if (!PRIMITIVE_SHAPES.includes(shape)) return null;
  const input = isRecord(raw.params) ? raw.params : {};
  const params: Partial<Record<PrimitiveParamKey, number>> = {};
  for (const [key, range] of Object.entries(PRIMITIVE_PARAM_RANGES[shape]) as [PrimitiveParamKey, { min: number; max: number; default: number }][]) {
    const value = Number(input[key]);
    params[key] = Number.isFinite(value) ? Math.min(range.max, Math.max(range.min, Math.round(value))) : range.default;
  }
  const name = typeof raw.name === 'string' && raw.name.trim().length >= 2 ? raw.name.trim().slice(0, 80) : prompt.trim().slice(0, 80);
  return {
    type: 'primitive',
    reason,
    name,
    shape,
    params,
    body_color: typeof raw.body_color === 'string' && HEX.test(raw.body_color) ? raw.body_color : '#e2e8f0',
    cap_color: typeof raw.cap_color === 'string' && HEX.test(raw.cap_color) ? raw.cap_color : '#334155',
    finish: PRIMITIVE_FINISHES.includes(raw.finish as PrimitiveFinish) ? (raw.finish as PrimitiveFinish) : 'satin',
    closure: normalizeClosure(shape, PRIMITIVE_CLOSURES.includes(raw.closure as PrimitiveClosure) ? (raw.closure as PrimitiveClosure) : null),
  };
}

/**
 * Từ câu mô tả ("đầm suông dài", "chai serum cổ hẹp") ra khung dáng 3D.
 * Cùng khuôn ConsolidationRuleAiService: CHỈ gửi câu chữ + tên khung trong thư viện, không gửi dữ liệu SKU/đơn.
 * AI không tạo bản ghi — FE cho Admin xem trước rồi mới tạo/gắn bằng các API sẵn có.
 */
@Injectable()
export class ModelPromptAiService {
  private readonly logger = new Logger(ModelPromptAiService.name);

  constructor(
    private readonly aiSettings: AiSettingsService,
    @InjectModel(ProductModel.name) private readonly modelModel: Model<ProductModel>,
  ) {}

  async draft(prompt: string): Promise<ModelPromptDraft & { model_name: string }> {
    const provider = await this.aiSettings.getProvider();
    if (!provider) throw unavailable('Chưa cấu hình AI — hãy dựng khung bằng form "Dựng hình cơ bản" hoặc chọn trong thư viện.');

    // Khung theo loại trước (dáng chuẩn, có bước gập), rồi file tải lên, rồi hình cơ bản đã dựng.
    const order: Record<string, number> = { category: 0, upload: 1, primitive: 2 };
    // Mô hình vật tư (thùng, túi, chống sốc) không phải dáng sản phẩm.
    const docs = (await this.modelModel.find({ status: 'active', used_for: { $ne: 'material' } }).sort({ updated_at: -1 }).limit(MAX_CANDIDATES).lean<ProductModelLean[]>().exec())
      .sort((a, b) => (order[a.source] ?? 3) - (order[b.source] ?? 3));
    const candidates: LibraryCandidate[] = docs.map((d) => ({ name: d.name, kind: d.kind, category_key: d.category_key ?? null }));

    let raw: unknown;
    try {
      raw = await this.callProvider(provider, systemPrompt(candidates), prompt.trim());
    } catch (error: unknown) {
      this.logger.warn(`AI "${provider.name}" lỗi khi dựng khung 3D: ${error instanceof Error ? error.message : String(error)}`);
      throw unavailable('AI tạm thời không dựng được khung — hãy dùng form "Dựng hình cơ bản" hoặc chọn trong thư viện.');
    }
    const parsed = parseModelPromptDraft(raw, docs.length, prompt);
    if (!parsed) {
      this.logger.warn(`AI "${provider.name}" trả khung 3D sai định dạng — bỏ qua.`);
      throw unavailable('AI trả kết quả không dùng được — hãy thử câu mô tả khác hoặc dùng form.');
    }
    const modelName = `${provider.name}/${provider.model}`;
    const aiPick = parsed.type === 'library' ? parsed.index : null;
    const fallback = softGoodsFallback(prompt, candidates, aiPick);
    const doc = fallback === null || fallback === aiPick ? undefined : docs[fallback];
    if (doc) {
      const reason =
        doc.category_key === ProductCategory.ACCESSORY
          ? `Chưa có khung riêng cho món này — dùng khung "${doc.name}" (hình cơ bản như hũ, chai không đúng dáng). Có file GLB thật thì tải lên để thay.`
          : `Dùng khung "${doc.name}" có sẵn trong thư viện.`;
      return { type: 'library', reason, model: toModelResponse(doc), model_name: modelName };
    }
    if (parsed.type === 'library') {
      const doc = docs[parsed.index];
      if (!doc) throw unavailable('AI trả kết quả không dùng được — hãy thử câu mô tả khác hoặc dùng form.');
      return { type: 'library', reason: parsed.reason, model: toModelResponse(doc), model_name: modelName };
    }
    return { ...parsed, model_name: modelName };
  }

  private async callProvider(provider: AiProviderConfig, system: string, text: string): Promise<unknown> {
    const body = {
      model: provider.model,
      temperature: 0,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: text },
      ],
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

function unavailable(message: string): AppException {
  return new AppException(E.PROMPT_AI_UNAVAILABLE, message, HttpStatus.SERVICE_UNAVAILABLE);
}
