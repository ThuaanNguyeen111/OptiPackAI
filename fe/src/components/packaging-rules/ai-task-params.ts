/** Khớp AI_MAX_TOKENS_MIN / MAX ở BE (ai-settings.presets.ts). */
export const MAX_TOKENS_MIN = 200
export const MAX_TOKENS_MAX = 8000

export type Row = { temperature: string; maxTokens: string }
/** JSON của câu trả lời in thụt dòng; null = không đọc được (bị cắt giữa chừng hoặc sai khung). Chịu được khối ```json bao quanh như BE. */
export function prettyJson(content: string | null): string | null {
  if (content === null) return null
  try {
    return JSON.stringify(JSON.parse(/```(?:json)?\s*([\s\S]*?)```/.exec(content)?.[1] ?? content), null, 2)
  } catch {
    return null
  }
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

