import type { AiTaskKey } from '../../api/ai-settings.api'

/** Khớp AI_MAX_TOKENS_MIN / MAX ở BE (ai-settings.presets.ts). */
export const MAX_TOKENS_MIN = 200
export const MAX_TOKENS_MAX = 8000

/** `unlocked` (AOFP-791): Admin đã mở khoá temperature của việc trả kết quả cho máy đọc. */
export type Row = { temperature: string; maxTokens: string; unlocked?: boolean }

/** undefined = không đọc được (bị cắt giữa chừng hoặc sai khung). Chịu được khối ```json bao quanh như BE. */
function parseJson(content: string | null): unknown {
  if (content === null) return undefined
  try {
    return JSON.parse(/```(?:json)?\s*([\s\S]*?)```/.exec(content)?.[1] ?? content) as unknown
  } catch {
    return undefined
  }
}

/** JSON của câu trả lời in thụt dòng; null = không đọc được. */
export function prettyJson(content: string | null): string | null {
  const value = parseJson(content)
  return value === undefined ? null : JSON.stringify(value, null, 2)
}

/** Câu trả lời của lượt chạy thử đổi thành lời cho người đọc. */
export type TryView = {
  summary: string
  /** true = các bước có thứ tự (đánh số). */
  ordered: boolean
  items: { title?: string; body: string; note?: string }[]
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const records = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isRecord) : [])

/** AOFP-790 — đọc JSON của từng việc (khung ở các RESPONSE_SCHEMA của BE) thành lời; null = sai khung, cứ in nguyên văn. */
export function tryView(task: AiTaskKey, content: string | null, vi: boolean): TryView | null {
  const v = parseJson(content)
  if (!isRecord(v)) return null
  if (task === 'packing_guide') {
    const items = records(v.steps)
      .map((s) => ({ body: str(s.instruction), note: str(s.tip) || undefined }))
      .filter((s) => s.body)
    return items.length ? { summary: str(v.summary), ordered: true, items } : null
  }
  if (task === 'choice_explanation') {
    const items = records(v.points)
      .map((p) => ({ title: str(p.title) || undefined, body: str(p.body) }))
      .filter((p) => p.body)
    return str(v.summary) || items.length ? { summary: str(v.summary), ordered: false, items } : null
  }
  if (task === 'consolidation_rule') {
    if (typeof v.supported !== 'boolean') return null
    if (!v.supported) {
      const reasons = Array.isArray(v.unsupported_reasons) ? v.unsupported_reasons.map(str).filter(Boolean) : []
      return {
        summary: vi ? 'AI báo câu này chưa đổi được thành quy tắc.' : 'The AI could not turn this sentence into a rule.',
        ordered: false,
        items: reasons.map((body) => ({ body })),
      }
    }
    const conditions = records(v.fields).length
    const hours = typeof v.max_window_hours === 'number' && v.max_window_hours > 0 ? v.max_window_hours : null
    return {
      summary: vi ? `AI hiểu thành quy tắc «${str(v.name)}».` : `The AI read it as the rule "${str(v.name)}".`,
      ordered: false,
      items: [
        {
          title: vi ? 'Điều kiện so khớp' : 'Match conditions',
          body: vi ? `${String(conditions)} điều kiện` : `${String(conditions)} condition(s)`,
        },
        {
          title: vi ? 'Khung giờ gộp' : 'Time window',
          body: hours === null ? (vi ? 'Không giới hạn riêng' : 'No own limit') : vi ? `${String(hours)} giờ` : `${String(hours)} hours`,
        },
      ],
    }
  }
  if (task === 'model_prompt') {
    if (typeof v.library_index !== 'number') return null
    const reason = str(v.reason)
    return {
      summary:
        v.library_index === 0
          ? vi
            ? 'AI thấy không khung nào trong thư viện hợp.'
            : 'The AI found no matching frame in the library.'
          : vi
            ? `AI chọn khung số ${String(v.library_index)} trong thư viện.`
            : `The AI picked frame #${String(v.library_index)} from the library.`,
      ordered: false,
      items: reason ? [{ body: reason }] : [],
    }
  }
  return null
}

/** Lỗi nhập của 1 dòng; null = hợp lệ. */
export function rowError(row: Row, vi: boolean): string | null {
  const t = Number(row.temperature)
  if (row.temperature.trim() === '' || !Number.isFinite(t) || t < 0 || t > 1) {
    return vi ? 'Temperature phải từ 0 đến 1.' : 'Temperature must be 0–1.'
  }
  if (row.maxTokens.trim() !== '') {
    const m = Number(row.maxTokens)
    if (!Number.isInteger(m) || m < MAX_TOKENS_MIN || m > MAX_TOKENS_MAX) {
      return vi
        ? `Max tokens để trống hoặc từ ${String(MAX_TOKENS_MIN)} đến ${String(MAX_TOKENS_MAX)}.`
        : `Max tokens: empty or ${String(MAX_TOKENS_MIN)}–${String(MAX_TOKENS_MAX)}.`
    }
  }
  return null
}
