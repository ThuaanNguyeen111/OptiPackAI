import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PhoneScanLink } from './PhoneScanLink'

const getHandoffItems = vi.fn<(token: string) => Promise<{ urls: string[]; codes: string[] }>>()
vi.mock('../../api/photo-handoff.api', () => ({
  createPhotoHandoff: () => Promise.resolve({ token: 't'.repeat(24), link: 'x', qr: 'data:image/png;base64,', expires_at: '' }),
  getHandoffItems: (token: string) => getHandoffItems(token),
}))

afterEach(() => vi.useRealTimers())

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
})
