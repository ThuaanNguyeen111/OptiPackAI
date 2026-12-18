import { API_BASE_URL } from './api'
import { getAccessToken } from './auth-storage'

/** Lấy `group_id` từ một khối SSE `event: group`; khối khác (ping, hỏng) trả null. */
export function parseGroupEvent(block: string): string | null {
  let event = 'message'
  let data = ''
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim()
    else if (line.startsWith('data:')) data += line.slice(5).trim()
  }
  if (event !== 'group' || !data) return null
  try {
    const parsed = JSON.parse(data) as { group_id?: unknown }
    return typeof parsed.group_id === 'string' && parsed.group_id ? parsed.group_id : null
  } catch {
    return null
  }
}

const RETRY_MIN_MS = 1000
const RETRY_MAX_MS = 30_000

/**
 * Nghe «nhóm đơn vừa đổi» từ máy chủ (`GET /realtime/order-groups`). Dùng fetch thay EventSource vì
 * cần gửi Bearer token; rớt kết nối thì tự nối lại (chờ tăng dần). Trả hàm ngắt.
 */
export function listenGroupEvents(onGroup: (groupId: string) => void): () => void {
  let stopped = false
  let controller: AbortController | null = null
  let retry = RETRY_MIN_MS

  const run = async (): Promise<void> => {
    while (!stopped) {
      controller = new AbortController()
      try {
        const token = getAccessToken()
        const res = await fetch(`${API_BASE_URL}/realtime/order-groups`, {
          headers: { Accept: 'text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          signal: controller.signal,
        })
        if (!res.ok || !res.body) throw new Error(`SSE ${String(res.status)}`)
        retry = RETRY_MIN_MS
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
        let buffer = ''
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += value.replace(/\r\n/g, '\n')
          let end = buffer.indexOf('\n\n')
          while (end >= 0) {
            const groupId = parseGroupEvent(buffer.slice(0, end))
            buffer = buffer.slice(end + 2)
            if (groupId) onGroup(groupId)
            end = buffer.indexOf('\n\n')
          }
        }
      } catch {
        // Mất mạng / token hết hạn / máy chủ đang thay pod: thử lại sau, màn vẫn tự hỏi định kỳ.
      }
      if (stopped) return
      await new Promise((resolve) => window.setTimeout(resolve, retry))
      retry = Math.min(retry * 2, RETRY_MAX_MS)
    }
  }

  void run()
  return () => {
    stopped = true
    controller?.abort()
  }
}
