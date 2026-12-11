import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PhoneScanner } from './PhoneScanner'

const sendHandoffCode = vi.fn<(token: string, code: string) => Promise<{ count: number; max: number }>>(() => Promise.resolve({ count: 1, max: 500 }))
vi.mock('../../api/photo-handoff.api', () => ({
  sendHandoffCode: (token: string, code: string) => sendHandoffCode(token, code),
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('PhoneScanner (AOFP-534)', () => {
  it('hiện danh sách cần quét từ máy tính và kết quả lần quét gần nhất', () => {
    render(
      <PhoneScanner
        token="t"
        label="Lấy hàng NG-1"
        board={{
          note: { tone: 'success', text: '✓ Đã lấy 1 × A' },
          items: [
            { title: 'A', subtitle: 'Ô KA-1', done: 1, total: 1 },
            { title: 'B', subtitle: 'Ô KB-1', detail: 'Khay A ×2', done: 0, total: 2, active: true },
          ],
        }}
      />,
    )
    expect(screen.getByRole('status').textContent).toBe('✓ Đã lấy 1 × A')
    expect(screen.getByText('Cần quét · xong 1/2')).toBeTruthy()
    expect(screen.getByText('Khay A ×2')).toBeTruthy()
    expect(screen.getByText('B').closest('li')?.getAttribute('aria-current')).toBe('true')
  })

  it('AOFP-538 — máy tính gửi nút (vd Hoàn tất lấy hàng): bấm là gửi mã của nút', () => {
    render(<PhoneScanner token="t" label="" board={{ action: { code: 'OPTIPACK:HOAN-TAT-LAY', label: 'Hoàn tất lấy hàng' }, items: [] }} />)
    fireEvent.click(screen.getByRole('button', { name: /Hoàn tất lấy hàng/ }))
    return Promise.resolve().then(() => {
      expect(sendHandoffCode.mock.calls).toEqual([['t', 'OPTIPACK:HOAN-TAT-LAY']])
    })
  })

  it('không gửi link nối điện thoại (camera đọc nhầm QR trên màn hình), vẫn gửi mã hàng', () => {
    render(<PhoneScanner token="t" label="" />)
    const input = screen.getByLabelText('Gõ mã SKU')
    fireEvent.change(input, { target: { value: 'https://optipack.io.vn/quet-ma/U7cv0TXc39hCFK0VnAbCdE' } })
    fireEvent.submit(input.closest('form') as HTMLFormElement)
    fireEvent.change(input, { target: { value: 'KA-D2-T03-T02-2' } })
    fireEvent.submit(input.closest('form') as HTMLFormElement)
    return Promise.resolve().then(() => {
      expect(sendHandoffCode.mock.calls).toEqual([['t', 'KA-D2-T03-T02-2']])
    })
  })
})
