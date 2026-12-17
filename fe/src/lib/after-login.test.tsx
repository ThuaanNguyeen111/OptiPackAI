import { beforeEach, describe, expect, it } from 'vitest'
import { clearAfterLogin, isSafeAppPath, peekAfterLogin, rememberAfterLogin, resolveAfterLogin } from './after-login'

describe('after-login', () => {
  beforeEach(() => clearAfterLogin())

  it('nhớ và trả lại đường dẫn /app kèm query', () => {
    rememberAfterLogin('/app/inventory?view=receipts&receipt=abc')
    expect(peekAfterLogin()).toBe('/app/inventory?view=receipts&receipt=abc')
    expect(resolveAfterLogin('/app')).toBe('/app/inventory?view=receipts&receipt=abc')
  })

  it('chặn đường dẫn ra ngoài', () => {
    rememberAfterLogin('https://evil.com')
    rememberAfterLogin('//evil.com')
    rememberAfterLogin('/login')
    expect(peekAfterLogin()).toBeNull()
    expect(isSafeAppPath('/app//evil.com')).toBe(false)
    expect(resolveAfterLogin('/app')).toBe('/app')
  })

  it('bỏ qua mục đã quá 30 phút', () => {
    sessionStorage.setItem('optipack-after-login', JSON.stringify({ path: '/app/x', at: Date.now() - 31 * 60 * 1000 }))
    expect(peekAfterLogin()).toBeNull()
  })
})
