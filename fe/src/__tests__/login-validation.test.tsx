import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../context/auth-provider'
import { LoginPage } from '../pages/LoginPage'

const email = () => screen.getByLabelText<HTMLInputElement>('Email')
const password = () => screen.getByLabelText<HTMLInputElement>('Mật khẩu')
const owlSays = () => document.getElementById('login-owl-status')?.textContent
const type = (el: HTMLInputElement, value: string) => fireEvent.change(el, { target: { value } })
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }))

beforeEach(() => {
  vi.useFakeTimers()
  render(
    <MemoryRouter>
      <AuthProvider>
        <LoginPage />
      </AuthProvider>
    </MemoryRouter>,
  )
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('Đăng nhập — kiểm tra dữ liệu và lời cú', () => {
  it('sửa ô nào thì hết báo lỗi ô đó', () => {
    submit()
    expect(owlSays()).toBe('Vui lòng nhập email.')
    expect(document.activeElement).toBe(email())

    type(email(), 'staff@shop.vn')
    expect(email().getAttribute('aria-invalid')).toBe('false')
    expect(owlSays()).toBe('Vui lòng nhập mật khẩu.')

    act(() => password().focus())
    type(password(), 'matkhau1')
    expect(password().getAttribute('aria-invalid')).toBe('false')
    expect(owlSays()).toBe('Mình che mắt để bạn gõ mật khẩu nhé.')
  })

  it('nhận email có chữ s, không khen email thiếu đuôi', () => {
    act(() => vi.advanceTimersByTime(3200))
    type(password(), 'matkhau1')
    type(email(), 'staff@shop.vn')
    expect(owlSays()).toContain('Ổn rồi')
    type(email(), 'a@bcd')
    expect(owlSays()).toContain('Email chưa đúng dạng')
  })

  it('bấm ô mật khẩu lúc cú đang chào thì cú che mắt ngay', () => {
    expect(owlSays()).toContain('Xin chào')
    act(() => password().focus())
    expect(owlSays()).toContain('che mắt')
  })

  it('gõ lại sau khi server báo sai thì lỗi cũ biến mất', async () => {
    const body = JSON.stringify({ statusCode: 401, message: 'Email hoặc mật khẩu không đúng' })
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(body, { status: 401 }))))
    type(email(), 'staff@shop.vn')
    type(password(), 'matkhau1')
    submit()
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(owlSays()).toBe('Email hoặc mật khẩu không đúng')
    act(() => password().focus())
    type(password(), 'matkhau2')
    expect(owlSays()).toContain('che mắt')
  })
})
