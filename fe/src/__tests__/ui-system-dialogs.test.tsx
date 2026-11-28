// AOFP-361 (issue #240) — hộp hệ thống (hết phiên) phải bấm được khi một hộp thoại khác đang mở.
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { SessionExpiredDialog } from '../components/auth/SessionExpiredDialog'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { AuthProvider } from '../context/auth-provider'
import { AUTH_EXPIRED_EVENT } from '../lib/session-expiry'

afterEach(cleanup)

/** Phần tử có bấm được không: Radix khoá chuột trên body, chỉ lớp trên cùng mở lại. */
function clickable(element: Element): boolean {
  let node: Element | null = element
  while (node) {
    const value = (node as HTMLElement).style.pointerEvents
    if (value) return value !== 'none'
    node = node.parentElement
  }
  return true
}

describe('SessionExpiredDialog trên hộp thoại đang mở', () => {
  it('hiện trên cùng, bấm và gõ được dù hộp xác nhận đang gửi', async () => {
    render(
      <AuthProvider>
        <ConfirmDialog
          open
          loading
          title="Đang xoá"
          description="Đang gửi yêu cầu."
          confirmLabel="Xoá"
          cancelLabel="Giữ lại"
          onConfirm={() => {}}
          onCancel={() => {}}
        />
        <SessionExpiredDialog />
      </AuthProvider>,
    )
    await act(async () => {
      window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    const password = screen.getByLabelText('Mật khẩu')
    expect(clickable(password)).toBe(true)
    expect(clickable(screen.getByText('Đăng nhập lại'))).toBe(true)
    // Focus không bị hộp bên dưới kéo lại.
    expect(document.activeElement).toBe(password)
  })
})
