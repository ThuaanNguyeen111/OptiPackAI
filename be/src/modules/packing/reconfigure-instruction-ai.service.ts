import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import { AppException } from '../../common/exceptions/app-exception';
import type { AiProviderConfig } from '../../config/ai.config';
import { samplingBody } from '../ai-settings/ai-settings.presets';
import { AiSettingsService } from '../ai-settings/ai-settings.service';
import { extractJsonContent } from '../orders/consolidation-rule-ai.service';
import { PACKING_ERROR_CODES } from './packing.errors';
import { MAX_PAD_LAYERS, PAD_MATERIAL_TYPES, type PadMaterialType } from './utils/bottom-pad.util';

/** Việc người đóng nhờ bằng lời khi cấu hình lại, đã dịch sang dạng hệ thống áp được. */
export interface ReconfigureInstruction {
  /** `none` = câu không chứa yêu cầu nào hệ thống làm được (xem `unsupported`). */
  action: 'set_bottom_pad' | 'remove_bottom_pad' | 'none';
  /** Kiện được nhắc tới; null = mọi kiện thùng carton. */
  parcel_no: number | null;
  material_type: PadMaterialType | null;
  layers: number | null;
  /** Phần yêu cầu hệ thống chưa làm được, mỗi ý một câu ngắn. */
  unsupported: string[];
  model: string;
}

const SYSTEM_PROMPT = [
  'Bạn dịch câu tiếng Việt của nhân viên đóng gói thành 1 CHỈ DẪN CẤU HÌNH KIỆN dạng JSON. Bạn chỉ dịch câu chữ; hệ thống tự xếp hàng và vẽ hình 3D.',
  'Hiện hệ thống chỉ làm được MỘT loại chỉ dẫn: LÓT ĐÁY THÙNG trước khi đặt món.',
  '- "action": "set_bottom_pad" khi câu muốn lót / trải / đệm một lớp dưới đáy thùng; "remove_bottom_pad" khi câu muốn bỏ lớp lót đáy; còn lại "none".',
  '- "material_type": "bubble_wrap" (xốp hơi, xốp bóng khí, miếng chống sốc — mặc định khi câu chỉ nói "chống sốc" hoặc không nói vật liệu), "kraft_paper" (giấy kraft, giấy xi măng, giấy nâu), "air_pillow" (gối hơi, túi khí), "tissue_paper" (giấy pelure, giấy lụa, giấy mỏng).',
  `- "layers": số lớp, nguyên 1–${String(MAX_PAD_LAYERS)}; không nói thì 1.`,
  '- "parcel_no": số kiện nếu câu nói rõ (VD "kiện 2"); không nói hoặc nói "tất cả" thì 0.',
  '- Mọi yêu cầu khác trong câu (chèn hông, bọc từng món, đổi thùng, đổi thứ tự, dán tem…) KHÔNG làm được: ghi mỗi ý một câu ngắn tiếng Việt vào "unsupported", không bịa thêm.',
  '- Khi "action" không phải "set_bottom_pad" thì "material_type" là "bubble_wrap" và "layers" là 1 (giá trị giữ chỗ).',
  'Chỉ trả về JSON {"action": string, "parcel_no": integer, "material_type": string, "layers": integer, "unsupported": [string]}, không kèm chữ nào khác.',
].join('\n');

// Không dùng kiểu hợp (null) để tương thích nhiều model: parcel_no = 0 nghĩa là mọi kiện.
const RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['action', 'parcel_no', 'material_type', 'layers', 'unsupported'],
  properties: {
    action: { type: 'string', enum: ['set_bottom_pad', 'remove_bottom_pad', 'none'] },
    parcel_no: { type: 'integer' },
    material_type: { type: 'string', enum: [...PAD_MATERIAL_TYPES] },
    layers: { type: 'integer' },
    unsupported: { type: 'array', items: { type: 'string' } },
  },
} as const;

/** Kiểm output AI; sai định dạng → null. Số lớp ngoài khoảng thì kéo về 1–MAX, kiện không tồn tại thì coi như mọi kiện. */
export function parseReconfigureInstruction(raw: unknown, parcelCount: number): Omit<ReconfigureInstruction, 'model'> | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (r.action !== 'set_bottom_pad' && r.action !== 'remove_bottom_pad' && r.action !== 'none') return null;
  const unsupported = Array.isArray(r.unsupported)
    ? r.unsupported.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim().slice(0, 200)).slice(0, 5)
    : [];
  const no = typeof r.parcel_no === 'number' && Number.isInteger(r.parcel_no) && r.parcel_no >= 1 && r.parcel_no <= parcelCount ? r.parcel_no : null;
  if (r.action !== 'set_bottom_pad') return { action: r.action, parcel_no: no, material_type: null, layers: null, unsupported };
  if (!(PAD_MATERIAL_TYPES as readonly unknown[]).includes(r.material_type)) return null;
  const layers = typeof r.layers === 'number' && Number.isFinite(r.layers) ? Math.min(MAX_PAD_LAYERS, Math.max(1, Math.round(r.layers))) : 1;
  return { action: 'set_bottom_pad', parcel_no: no, material_type: r.material_type as PadMaterialType, layers, unsupported };
}

/**
 * AOFP-881 — dịch câu nói của người đóng ("tôi muốn lót 1 lớp dưới đáy thùng") thành chỉ dẫn có cấu trúc cho hộp Cấu
 * hình lại. Cùng khuôn ConsolidationRuleAiService: JSON schema chặt, 400 → thử lại `json_object`, BE tự kiểm kết quả.
 * CHỈ gửi câu chữ + số kiện; AI không thấy đơn hàng và không quyết định cách xếp — bộ xếp tính lại sau khi áp chỉ dẫn.
 */
@Injectable()
export class ReconfigureInstructionAiService {
  private readonly logger = new Logger(ReconfigureInstructionAiService.name);

  constructor(private readonly aiSettings: AiSettingsService) {}

  async translate(text: string, parcelCount: number): Promise<ReconfigureInstruction> {
    const provider = await this.aiSettings.getProvider();
    if (!provider) throw unavailable('Chưa cấu hình AI — hãy chọn lớp lót ngay trên thẻ kiện.');
    let raw: unknown;
    try {
      raw = await this.callProvider(provider, `Số kiện hiện có: ${String(parcelCount)}.\nCâu của nhân viên: ${text.trim()}`);
    } catch (error: unknown) {
      this.logger.warn(`AI "${provider.name}" lỗi khi dịch chỉ dẫn cấu hình: ${error instanceof Error ? error.message : String(error)}`);
      throw unavailable('AI tạm thời không dịch được — hãy chọn lớp lót ngay trên thẻ kiện.');
    }
    const parsed = parseReconfigureInstruction(raw, parcelCount);
    if (!parsed) {
      this.logger.warn(`AI "${provider.name}" trả chỉ dẫn cấu hình sai định dạng — bỏ qua.`);
      throw unavailable('AI trả kết quả không dùng được — hãy thử câu khác hoặc chọn lớp lót trên thẻ kiện.');
    }
    return { ...parsed, model: `${provider.name}/${provider.model}` };
  }

  private async callProvider(provider: AiProviderConfig, text: string): Promise<unknown> {
    const body = {
      model: provider.model,
      // shortcut: dùng chung tham số AI của việc "dịch câu thành quy tắc gộp đơn" (cùng kiểu việc: dịch câu → JSON cho máy đọc); cần chỉnh riêng thì thêm khoá việc mới ở ai-settings.
      ...samplingBody(await this.aiSettings.getTaskParams('consolidation_rule')),
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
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
      return await post({ type: 'json_schema', json_schema: { name: 'reconfigure_instruction', strict: true, schema: RESPONSE_SCHEMA } });
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 400) return post({ type: 'json_object' });
      throw error;
    }
  }
}

function unavailable(message: string): AppException {
  return new AppException(PACKING_ERROR_CODES.INSTRUCTION_AI_UNAVAILABLE, message, HttpStatus.SERVICE_UNAVAILABLE);
}
