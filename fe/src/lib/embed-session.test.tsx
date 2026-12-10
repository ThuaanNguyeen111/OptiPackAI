import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapEmbedSession, isEmbedMode, requestEmbedToken, sendToApp } from './embed-session'
import { getAccessToken } from './auth-storage'

type Bridge = { postMessage: ReturnType<typeof vi.fn> }
const win = window as unknown as { ReactNativeWebView?: Bridge }

afterEach(() => {
  delete win.ReactNativeWebView
  sessionStorage.clear()
  localStorage.clear()
  window.history.replaceState(null, '', '/')
})

describe('embed-session — app mobile mở trang web trong WebView', () => {
  it('trang /app/* có embed=1: ghi phiên từ fragment rồi xoá token khỏi địa chỉ', () => {
    window.history.replaceState(null, '', '/app/packing#embed=1&t=tok-1&r=4&a=https://api.example.vn/')
    bootstrapEmbedSession()
    expect(isEmbedMode()).toBe(true)
    expect(getAccessToken()).toBe('tok-1')
    expect(window.location.hash).toBe('')
    expect(window.location.pathname).toBe('/app/packing')
  })

  it('trang /app/* bình thường (không embed=1) không bật chế độ nhúng', () => {
    window.history.replaceState(null, '', '/app/packing#t=tok-1&r=4')
    bootstrapEmbedSession()
    expect(isEmbedMode()).toBe(false)
    expect(sendToApp({ type: 'optipack:logout' })).toBe(false)
  })

  it('hết hạn token: hỏi app, nhận token mới qua sự kiện optipack:token', async () => {
    window.history.replaceState(null, '', '/app#embed=1&t=old&r=4')
    bootstrapEmbedSession()
    const bridge: Bridge = { postMessage: vi.fn() }
    win.ReactNativeWebView = bridge
    const pending = requestEmbedToken('old')
    expect(JSON.parse(bridge.postMessage.mock.calls[0]?.[0] as string)).toEqual({ type: 'optipack:token-request', stale: 'old' })
    window.dispatchEvent(new CustomEvent('optipack:token', { detail: 'new' }))
    await expect(pending).resolves.toBe('new')
  })

  it('app không trả lời kịp thì trả null (không treo trang)', async () => {
    vi.useFakeTimers()
    window.history.replaceState(null, '', '/app#embed=1&t=old&r=4')
    bootstrapEmbedSession()
    win.ReactNativeWebView = { postMessage: vi.fn() }
    const pending = requestEmbedToken('old', 1000)
    vi.advanceTimersByTime(1000)
    await expect(pending).resolves.toBeNull()
    vi.useRealTimers()
  })
})
