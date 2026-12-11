import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PhoneScanLink } from './PhoneScanLink'

const getHandoffItems = vi.fn<(token: string) => Promise<{ urls: string[]; codes: string[]; phoneConnected?: boolean }>>()
const revoke = vi.fn<(token: string) => Promise<void>>(() => Promise.resolve())
vi.mock('../../api/photo-handoff.api', () => ({
  createPhotoHandoff: () => Promise.resolve({ token: 't'.repeat(24), link: 'x', qr: 'data:image/png;base64,', expires_at: '' }),
  getHandoffItems: (token: string) => getHandoffItems(token),
  revokeHandoff: (token: string) => revoke(token),
}))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('PhoneScanLink (AOFP-526)', () => {
  it('chuyển từng mã mới về nơi gọi, kể cả mã lặp (2 món giống nhau)', async () => {
    vi.useFakeTimers()
    const onCodes = vi.fn()
    render(<PhoneScanLink vi label="Đóng NG-1" onCodes={onCodes} />)
    fireEvent.click(screen.getByRole('button', { name: /Quét bằng điện thoại/ }))
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.getByAltText('Mã QR nối điện thoại làm máy quét')).toBeTruthy()

    getHandoffItems.mockResolvedValueOnce({ urls: [], codes: ['A'] })
    await act(() => vi.advanceTimersByTimeAsync(1000))
    getHandoffItems.mockResolvedValueOnce({ urls: [], codes: ['A', 'A', 'B'] })
    await act(() => vi.advanceTimersByTimeAsync(1000))

    expect(onCodes.mock.calls).toEqual([[['A']], [['A', 'B']]])
    expect(screen.getByText(/đã nhận 3 mã/)).toBeTruthy()
  })

  it('AOFP-527 — báo điện thoại đã kết nối; bấm Ngắt thì đóng mã', async () => {
    vi.useFakeTimers()
    render(<PhoneScanLink vi label="Đóng NG-1" onCodes={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /Quét bằng điện thoại/ }))
    await act(() => vi.advanceTimersByTimeAsync(0))

    getHandoffItems.mockResolvedValueOnce({ urls: [], codes: [], phoneConnected: true })
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(screen.getByText(/Điện thoại đã kết nối/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Ngắt/ }))
    expect(revoke).toHaveBeenCalledWith('t'.repeat(24))
  })
})
