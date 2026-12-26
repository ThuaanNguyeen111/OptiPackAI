/**
 * 13/11/2026 — Nhà cung cấp AI chọn được ở trang Cài đặt đóng gói & AI. Tất cả đều nói
 * chuẩn OpenAI Chat Completions (`POST {baseUrl}/chat/completions`, `GET {baseUrl}/models`),
 * nên đổi nhà cung cấp chỉ là đổi URL + key + tên model. "custom" = tự nhập URL.
 * Model mặc định chỉ là gợi ý ban đầu; Admin chọn lại từ danh sách nút "Kiểm tra" trả về.
 */
export const AI_PROVIDER_VALUES = ['groq', 'openai', 'gemini', 'openrouter', 'custom'] as const;
export type AiProviderKey = (typeof AI_PROVIDER_VALUES)[number];

export interface AiProviderPreset {
  key: AiProviderKey;
  label: string;
  /** Rỗng với "custom": bắt buộc nhập. */
  baseUrl: string;
  defaultModel: string;
  defaultVisionModel: string;
  /** Trang lấy API key, để FE dẫn link. */
  keyUrl: string | null;
}

const CUSTOM_PRESET: AiProviderPreset = {
  key: 'custom',
  label: 'Tự nhập (chuẩn OpenAI)',
  baseUrl: '',
  defaultModel: '',
  defaultVisionModel: '',
  keyUrl: null,
};

export const AI_PROVIDER_PRESETS: readonly AiProviderPreset[] = [
  {
    key: 'groq',
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'openai/gpt-oss-120b',
    defaultVisionModel: 'qwen/qwen3.8-27b',
    keyUrl: 'https://console.groq.com/keys',
  },
  {
    key: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1-mini',
    defaultVisionModel: 'gpt-4.1-mini',
    keyUrl: 'https://platform.openai.com/api-keys',
  },
  {
    key: 'gemini',
    label: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    defaultVisionModel: 'gemini-2.5-flash',
    keyUrl: 'https://aistudio.google.com/apikey',
  },
  {
    key: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4.1-mini',
    defaultVisionModel: 'openai/gpt-4.1-mini',
    keyUrl: 'https://openrouter.ai/keys',
  },
  CUSTOM_PRESET,
];

export function presetOf(key: AiProviderKey): AiProviderPreset {
  return AI_PROVIDER_PRESETS.find((p) => p.key === key) ?? CUSTOM_PRESET;
}

export const AI_TIMEOUT_MIN_MS = 3000;
export const AI_TIMEOUT_MAX_MS = 120000;
export const AI_TIMEOUT_DEFAULT_MS = 20000;

/**
 * 22/12/2026 (AOFP-765) — các việc gọi AI, mỗi việc có temperature / max_tokens riêng.
 * Mặc định = đúng số trước đây viết cứng trong từng service, nên chưa lưu gì thì hành vi không đổi.
 * `machineRead`: việc trả dữ liệu cho máy xử lý (không phải câu cho người đọc) → mặc định temperature 0.
 * AOFP-791: không còn khoá cứng; Admin đặt 0–1 cho mọi việc, giao diện chỉ cảnh báo khi việc loại này khác 0.
 */
export const AI_TASK_VALUES = ['packing_guide', 'choice_explanation', 'consolidation_rule', 'model_prompt', 'receipt_ocr'] as const;
export type AiTaskKey = (typeof AI_TASK_VALUES)[number];

export interface AiTaskDefault {
  task: AiTaskKey;
  machineRead: boolean;
  temperature: number;
  /** null = không gửi max_tokens (nhà cung cấp tự quyết). */
  maxTokens: number | null;
}

export const AI_TASK_DEFAULTS: readonly AiTaskDefault[] = [
  { task: 'packing_guide', machineRead: false, temperature: 0.3, maxTokens: null },
  { task: 'choice_explanation', machineRead: false, temperature: 0.2, maxTokens: null },
  { task: 'consolidation_rule', machineRead: true, temperature: 0, maxTokens: null },
  { task: 'model_prompt', machineRead: true, temperature: 0, maxTokens: null },
  // Groq vẫn bị kẹp dưới trần OTPM (GROQ_VISION_MAX_TOKENS) trong receipt-ocr.service.
  { task: 'receipt_ocr', machineRead: true, temperature: 0, maxTokens: null },
];

export const AI_TEMPERATURE_MAX = 1;
export const AI_MAX_TOKENS_MIN = 200;
export const AI_MAX_TOKENS_MAX = 8000;

/** Tham số gửi kèm body Chat Completions của một việc. */
export interface AiTaskParams {
  temperature: number;
  maxTokens: number | null;
}

/** `{ temperature, max_tokens? }` để trải vào body; không có max_tokens thì không gửi trường đó. */
/**
 * AOFP-837 — minh hoạ tác dụng của temperature. Câu hỏi mở, câu trả lời rất ngắn: đo 26/12/2026 với gpt-oss-120b trên Groq,
 * ở 0 ra cùng một tên cả 4 lần, ở 1 ra tên khác nhau. Ca mẫu của các việc thật trả lời dài và bị ràng buộc chặt nên không thấy rõ.
 */
export const AI_TEMPERATURE_DEMO_PROMPT = 'Đặt một cái tên ngắn, vui cho chú robot đóng gói của kho. Chỉ trả cái tên.';
export const AI_TEMPERATURE_DEMO_LEVELS = [0, 1] as const;
export const AI_TEMPERATURE_DEMO_RUNS = 3;

export function samplingBody(params: AiTaskParams): { temperature: number; max_tokens?: number } {
  return params.maxTokens === null ? { temperature: params.temperature } : { temperature: params.temperature, max_tokens: params.maxTokens };
}
