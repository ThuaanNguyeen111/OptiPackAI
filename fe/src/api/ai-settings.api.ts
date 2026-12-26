import { apiRequest } from '../lib/api'

export type AiProviderKey = 'groq' | 'openai' | 'gemini' | 'openrouter' | 'custom'

export type AiProviderPreset = {
  key: AiProviderKey
  label: string
  baseUrl: string
  defaultModel: string
  defaultVisionModel: string
  keyUrl: string | null
}

/** db = nhập trên web · env = biến AI_* của server · none = chưa có key, AI tắt. */
export type AiSettingsSource = 'db' | 'env' | 'none'

/** AOFP-765 — các việc gọi AI, mỗi việc có tham số riêng. */
export type AiTaskKey = 'packing_guide' | 'choice_explanation' | 'consolidation_rule' | 'model_prompt' | 'receipt_ocr'

export type AiTaskSettings = {
  task: AiTaskKey
  temperature: number
  /** null = không gửi max_tokens. */
  maxTokens: number | null
  /** true = việc trả kết quả cho máy đọc: mặc định temperature 0, nên giữ 0 (AOFP-791: vẫn đổi được). */
  machineRead: boolean
  defaultTemperature: number
  defaultMaxTokens: number | null
  customized: boolean
}

export type AiTaskTry = {
  ok: boolean
  latencyMs: number
  content: string | null
  /** "length" = bị cắt vì max_tokens · "invalid_json" = nhà cung cấp từ chối vì JSON dở dang (thường cũng do max_tokens). */
  finishReason: string | null
  promptTokens: number | null
  completionTokens: number | null
  error: string | null
}

export type AiSettings = {
  provider: AiProviderKey
  baseUrl: string
  model: string
  visionModel: string | null
  timeoutMs: number
  hasApiKey: boolean
  apiKeyLast4: string | null
  source: AiSettingsSource
  presets: AiProviderPreset[]
  /** Bắt buộc thử đọc phiếu bằng AI khi nhập kho. */
  requireReceiptOcr?: boolean
  tasks: AiTaskSettings[]
  updatedAt: string | null
}

export type AiConnectionTest = {
  ok: boolean
  latencyMs: number
  models: string[]
  modelFound: boolean | null
  error: string | null
}

export type AiSettingsInput = {
  provider?: AiProviderKey
  base_url?: string
  model?: string
  vision_model?: string | null
  /** Không gửi = giữ key cũ · null = xoá key. */
  api_key?: string | null
  timeout_ms?: number
  require_receipt_ocr?: boolean
  tasks?: { task: AiTaskKey; temperature: number; max_tokens: number | null }[]
}

export async function getAiSettings(): Promise<AiSettings> {
  const res = await apiRequest<{ settings: AiSettings }>('/ai-settings', { auth: true })
  return res.settings
}

export async function updateAiSettings(body: AiSettingsInput): Promise<AiSettings> {
  const res = await apiRequest<{ settings: AiSettings }>('/ai-settings', {
    method: 'PUT',
    auth: true,
    body,
  })
  return res.settings
}

export async function testAiSettings(
  body: Omit<AiSettingsInput, 'vision_model' | 'timeout_ms' | 'api_key'> & { api_key?: string },
): Promise<AiConnectionTest> {
  const res = await apiRequest<{ result: AiConnectionTest }>('/ai-settings/test', {
    method: 'POST',
    auth: true,
    body,
  })
  return res.result
}

export type RevealedAiKey = { apiKey: string; source: 'db' | 'env' }

/** Xem API key thật — bắt nhập lại mật khẩu; BE ghi lịch sử thao tác mỗi lần thử. */
export async function revealAiKey(password: string): Promise<RevealedAiKey> {
  const res = await apiRequest<{ key: RevealedAiKey }>('/ai-settings/reveal-key', {
    method: 'POST',
    auth: true,
    body: { password },
  })
  return res.key
}

export type AiTemperatureDemo = {
  ok: boolean
  prompt: string
  runs: { temperature: number; outputs: string[] }[]
  error: string | null
}

/** AOFP-837 — hỏi cùng một câu ngắn 3 lần ở temperature 0 và 3 lần ở 1, để thấy tận mắt tác dụng. */
export async function runTemperatureDemo(): Promise<AiTemperatureDemo> {
  const res = await apiRequest<{ result: AiTemperatureDemo }>('/ai-settings/temperature-demo', { method: 'POST', auth: true })
  return res.result
}

/** Chạy 1 ca mẫu của việc AI với tham số đang nhập (chưa lưu). */
export async function tryAiTask(
  task: AiTaskKey,
  body: { temperature: number; max_tokens: number | null },
): Promise<AiTaskTry> {
  const res = await apiRequest<{ result: AiTaskTry }>(`/ai-settings/tasks/${task}/try`, {
    method: 'POST',
    auth: true,
    body,
  })
  return res.result
}
