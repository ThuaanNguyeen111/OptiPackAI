import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import axios from 'axios';
import { RedisCacheService } from '../../common/redis/redis-cache.service';
import { AiSettingsService } from '../ai-settings/ai-settings.service';
import { samplingBody } from '../ai-settings/ai-settings.presets';
import type { AiProviderConfig } from '../../config/ai.config';
import { extractRawContent, parseContent } from '../packaging/packing-guide-ai.service';
import type { PackingPlanDocument } from './schemas/packing-plan.schema';
import { checkAiExplanation, choiceFacts, withFixedPoints, type ChoiceExplanation, type ChoiceFacts, type ChoiceOptions } from './solver/choice-explanation';

export type ChoiceExplanationFallback = 'no_api_key' | 'ai_error' | 'ai_invalid_output';
export interface ChoiceExplanationResult extends ChoiceExplanation {
  source: 'ai' | 'template';
  model: string | null;
  fallback_reason: ChoiceExplanationFallback | null;
}

export const CHOICE_EXPLANATION_SYSTEM_PROMPT = [
  'Bạn giải thích vì sao bộ giải đóng gói chọn một thùng/túi cho một kiện hàng.',
  'Người đọc: nhân viên kho và hội đồng chấm đồ án — cần hiểu ngay, nhưng phải đúng tinh thần khoa học.',
  'Chỉ dùng các dữ kiện được cho. KHÔNG thêm số, mã thùng hay sự kiện nào không có trong dữ kiện; không suy đoán.',
  'KHÔNG viết bất kỳ số tiền VND nào (đ, đồng, VND); nếu tiêu chí phân định là chi phí bao bì thì chỉ nói "chi phí bao bì thấp nhất" / "thấp hơn".',
  'KHÔNG viết mục bộ giải đã thử gì, mục lược dần các cách, mục cắt hạ thùng — hệ thống tự chèn bản đầy đủ. Mục có phương án tốt hơn không (chứng minh) cũng do hệ thống chèn. Chỉ viết mục vì sao chọn thùng này.',
  'Thuật ngữ: so theo thứ tự tiêu chí = như xếp từ điển, chỉ xét tiêu chí sau khi tiêu chí trước hòa; cận dưới = số kiện ít nhất không thể tránh;',
  'phép đo = điều kiện cần (thể tích, cân, kích thước) loại tổ hợp không thể chứa hàng; CP-SAT = bộ giải ràng buộc chứng minh chính xác một tổ hợp có xếp vừa hay không.',
  'Tổ hợp bị phép đo loại thì nói là phép đo loại. Câu nào nói CP-SAT chứng minh/loại phải nêu đúng mã CP-SAT đã kiểm trong dữ kiện, không gộp các loại khác vào câu đó.',
  'Chuỗi đếm ứng viên: "danh mục N loại → loại K loại không dùng được → còn U loại dùng được → ... → chọn X". CẤM đảo nghĩa kiểu "loại U loại dùng được".',
  'Các bước lọc nối tiếp nhau: mỗi bước chỉ xét các loại còn lại sau bước trước; nói đúng số loại còn lại, đừng nói một loại "duy nhất" khi dữ kiện ghi còn nhiều loại.',
  'Khi các tiêu chí chính hòa nhau, phải kể tên các tiêu chí đã hòa trước khi nêu tiêu chí phân định. Nếu dữ kiện có tiêu chí phụ phân định (trọng tâm, cân quy đổi, độ đều tải), không được nói "hòa mọi tiêu chí".',
  'Với kiện túi niêm phong, không gộp số cách thử thùng carton làm số cách so túi; chỉ nói túi được xét riêng rồi so với phương án thùng tốt nhất.',
  'Không mời người dùng "bấm Tính lại" — giao diện tự hiển thị thao tác theo trạng thái và quyền.',
  'Chỉ nói "tối ưu" hay "không có phương án tốt hơn" khi dữ kiện có câu Kết luận tối ưu; nếu dữ kiện ghi chế độ không chạy chứng minh thì nói rõ như vậy: phần nào chắc chắn, phần nào chưa, và "tốt nhất" chỉ trong các cách đã thử. Viết câu khẳng định dễ hiểu, tránh phủ định chồng phủ định.',
  'Gọi đúng "túi" hay "thùng" như dữ kiện. Ở mỗi bước, loại được chọn tốt hơn các loại bị loại — đừng viết nó "bằng" các loại khác.',
  'Viết tiếng Việt, câu ngắn, không dùng tên trường dữ liệu, không markdown.',
  'Trả JSON: {"summary": 1–2 câu nêu thùng được chọn và lý do chính, "points": 1 mục {"title": tối đa 8 từ, "body": 2–4 câu} nói vì sao thùng này}.',
].join('\n');

const RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'points'],
  properties: {
    summary: { type: 'string' },
    points: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['title', 'body'], properties: { title: { type: 'string' }, body: { type: 'string' } } },
    },
  },
};

/**
 * AOFP-765 — dữ kiện mẫu cho nút Chạy thử ở trang Cài đặt AI: `choiceFacts()` của một kiện 3 món, 3 loại thùng, vét cạn.
 * shortcut: chép cứng nên không tự đổi theo câu chữ của choiceFacts; lệch nhiều thì sinh lại từ một kế hoạch mẫu.
 */
const TRY_SAMPLE_FACTS = [
  'Chế độ tối ưu: Ít kiện nhất. Hai phương án được so theo thứ tự tiêu chí số kiện → số kiện lấp đầy dưới 80% → cân tính cước → số món phải gập; chỉ xét tiêu chí sau khi mọi tiêu chí trước hòa nhau.',
  'Kiện 1 trên tổng 1 kiện dùng thùng CTN-015 (Thùng 25×20×10).',
  'Phương pháp: vét cạn (thử lần lượt từng tổ hợp, không bỏ sót, rồi chọn cái tốt nhất) — đơn chỉ tối đa 3 món nên thử hết 46 cách xếp (mọi thứ tự đặt × hướng đặt, cách gập × loại thùng), không bỏ sót tổ hợp nào trong lưới thử.',
  'Kết quả: bỏ 6 cách còn sót món; còn 40 cách xếp đủ hàng và đều cần 1 kiện.',
  'Danh mục có 3 loại thùng/túi: 1 loại không vừa hàng hoặc quá tải, còn 2 loại dùng được.',
  'Các loại dùng được đều hòa ở: số kiện 1 kiện.',
  'Bước 1 — xét cân tính cước trong 2 loại còn lại: tốt nhất 0,8 kg; loại 1 loại kém hơn (vd CTN-020 1,6 kg); còn 1 loại cùng 0,8 kg là CTN-015.',
  'Tiêu chí quyết định cuối cùng: cân tính cước.',
  'Cận dưới: theo thể tích, cân nặng và kích thước món, cả đơn cần ít nhất 1 kiện; kế hoạch dùng 1 kiện, không thể ít hơn.',
  'Không tổ hợp thùng/túi nào có thể tốt hơn.',
  'Kết luận: chắc chắn tốt nhất (tối ưu toàn cục) — không thùng/túi nào khác có thể ít kiện hơn hay nhẹ cước hơn.',
].join('\n');

/** Bản AI lưu 7 ngày theo phiên bản kế hoạch (tính lại = version mới = viết lại); bản dự phòng 10 phút để thử lại AI sau. */
const AI_TTL_S = 7 * 24 * 3600;
const FALLBACK_TTL_S = 600;

@Injectable()
export class ChoiceExplanationService implements OnModuleInit {
  private readonly logger = new Logger(ChoiceExplanationService.name);

  constructor(
    private readonly aiSettings: AiSettingsService,
    private readonly cache: RedisCacheService,
  ) {}

  onModuleInit(): void {
    this.aiSettings.registerTry('choice_explanation', () =>
      Promise.resolve({ messages: messagesOf(TRY_SAMPLE_FACTS), schemaName: 'choice_explanation', schema: RESPONSE_SCHEMA }),
    );
  }

  async explain(plan: PackingPlanDocument, parcelNo: number, options: ChoiceOptions = {}): Promise<ChoiceExplanationResult | null> {
    const facts = choiceFacts(plan, parcelNo, options);
    if (!facts) return null;
    if (facts.skipAi) {
      return { ...facts.template, source: 'template', model: null, fallback_reason: null };
    }
    // v8: bỏ số tiền VND, sửa phân định tiêu chí phụ/túi/đơn gộp–chia, tách cache theo status & quyền tính lại.
    // CP-SAT chạy nền có thể ghi kết quả mà không tăng version → khoá kèm trạng thái chứng minh, kẻo giữ lời giải thích cũ 7 ngày.
    const proofState = plan.orders.map((o) => `${o.cp_sat}.${o.proof}`).join(',');
    const recomputeFlag = options.canRecompute ? 'r1' : 'r0';
    // AOFP-765: khoá kèm tham số AI, kẻo Admin đổi temperature xong vẫn thấy lời giải thích cũ 7 ngày.
    const params = await this.aiSettings.getTaskParams('choice_explanation');
    const key = `choice-explain:v8:${plan._id.toString()}:${String(plan.version)}:${plan.status}:${recomputeFlag}:${proofState}:${String(parcelNo)}:t${String(params.temperature)}:m${String(params.maxTokens ?? '-')}`;
    const hit = await this.cache.getTemp(key).catch((): null => null);
    if (hit) return JSON.parse(hit) as ChoiceExplanationResult;

    const result = await this.write(facts);
    await this.cache.setTemp(key, JSON.stringify(result), result.source === 'ai' ? AI_TTL_S : FALLBACK_TTL_S).catch((error: unknown) => {
      this.logger.warn(`Không lưu được giải thích vào Redis: ${error instanceof Error ? error.message : String(error)}`);
    });
    return result;
  }

  private async write(facts: ChoiceFacts): Promise<ChoiceExplanationResult> {
    const fallback = (reason: ChoiceExplanationFallback): ChoiceExplanationResult => ({ ...facts.template, source: 'template', model: null, fallback_reason: reason });
    const provider = await this.aiSettings.getProvider();
    if (!provider) return fallback('no_api_key');
    let raw: string;
    try {
      raw = await this.call(provider, facts.lines.join('\n'));
    } catch (error: unknown) {
      this.logger.warn(`AI "${provider.name}" lỗi khi giải thích chọn thùng: ${error instanceof Error ? error.message : String(error)}`);
      return fallback('ai_error');
    }
    let parsed: unknown;
    try {
      parsed = parseContent(raw);
    } catch {
      return fallback('ai_invalid_output');
    }
    const checked = checkAiExplanation(parsed, facts);
    if ('reason' in checked) {
      this.logger.warn(`AI "${provider.name}" trả giải thích không dùng được (${checked.reason}) — dùng bản viết sẵn.`);
      return fallback('ai_invalid_output');
    }
    return { ...withFixedPoints(checked.ok, facts), source: 'ai', model: `${provider.name}/${provider.model}`, fallback_reason: null };
  }

  private async call(provider: AiProviderConfig, facts: string): Promise<string> {
    const body = {
      model: provider.model,
      ...samplingBody(await this.aiSettings.getTaskParams('choice_explanation')), // AOFP-765
      messages: messagesOf(facts),
    };
    const post = async (responseFormat: object): Promise<string> => {
      const response = await axios.post<unknown>(`${provider.baseUrl}/chat/completions`, { ...body, response_format: responseFormat }, {
        headers: { Authorization: `Bearer ${provider.apiKey}` },
        timeout: provider.timeoutMs,
      });
      return extractRawContent(response.data);
    };
    try {
      return await post({ type: 'json_schema', json_schema: { name: 'choice_explanation', strict: true, schema: RESPONSE_SCHEMA } });
    } catch (error: unknown) {
      // Model không nhận json_schema (HTTP 400) → JSON thường; checkAiExplanation vẫn kiểm kỹ.
      if (axios.isAxiosError(error) && error.response?.status === 400) return post({ type: 'json_object' });
      throw error;
    }
  }
}

/** Tin nhắn gửi AI — lượt thật và lượt chạy thử dùng chung. */
function messagesOf(facts: string): { role: string; content: string }[] {
  return [
    { role: 'system', content: CHOICE_EXPLANATION_SYSTEM_PROMPT },
    { role: 'user', content: `Dữ kiện:\n${facts}` },
  ];
}
