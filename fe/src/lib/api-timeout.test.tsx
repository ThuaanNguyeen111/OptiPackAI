import { afterEach, expect, it, vi } from 'vitest'
import { apiRequest, formatApiError } from './api'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function timeoutText(body?: FormData): Promise<string> {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', (_url: string, init: RequestInit) =>
    new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    }),
  )
  const text = apiRequest('/x', { method: 'POST', body, timeoutMs: 1000 }).then(() => '', formatApiError)
  await vi.advanceTimersByTimeAsync(1000)
  return text
}

it('quá giờ khi tải tệp: báo mạng chậm / tệp nặng, không nhắc backend hay Redis', async () => {
  expect(await timeoutText(new FormData())).toMatch(/^Tải tệp lên quá lâu/)
  expect(await timeoutText()).toMatch(/^Máy chủ phản hồi quá lâu/)
})
