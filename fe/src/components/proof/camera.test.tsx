import { afterEach, describe, expect, it, vi } from 'vitest'
import { canUseCamera, usesPhoneCamera } from './camera'

afterEach(() => vi.unstubAllGlobals())

function stubPointer(coarse: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: coarse && q === '(pointer: coarse)' }))
}

describe('camera', () => {
  it('màn cảm ứng dùng camera của máy, kể cả khi trang không gọi được webcam', () => {
    stubPointer(true)
    vi.stubGlobal('navigator', {})
    expect(usesPhoneCamera()).toBe(true)
    expect(canUseCamera()).toBe(true)
  })

  it('máy tính không có webcam thì không hiện nút chụp', () => {
    stubPointer(false)
    vi.stubGlobal('navigator', {})
    expect(usesPhoneCamera()).toBe(false)
    expect(canUseCamera()).toBe(false)
  })
})
