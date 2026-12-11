import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PhoneHandoffButton } from './PhoneHandoff'

const getHandoffPhotos = vi.fn<(token: string) => Promise<string[]>>()
vi.mock('../../api/photo-handoff.api', () => ({
  createPhotoHandoff: () => Promise.resolve({ token: 't'.repeat(24), link: 'x', qr: 'data:image/png;base64,', expires_at: '' }),
  getHandoffItems: (token: string) => getHandoffPhotos(token).then((urls) => ({ urls, codes: [] })),
}))

afterEach(() => vi.useRealTimers())

describe('PhoneHandoffButton (AOFP-525)', () => {
  it('chỉ báo ảnh mới mỗi lần điện thoại gửi thêm', async () => {
    vi.useFakeTimers()
    const onPhotos = vi.fn()
    render(<PhoneHandoffButton vi label="Kiện 1" onPhotos={onPhotos} />)
    fireEvent.click(screen.getByRole('button', { name: /Chụp bằng điện thoại/ }))
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.getByAltText('Mã QR mở trang chụp ảnh')).toBeTruthy()

    getHandoffPhotos.mockResolvedValueOnce(['a'])
    await act(() => vi.advanceTimersByTimeAsync(2500))
    getHandoffPhotos.mockResolvedValueOnce(['a'])
    await act(() => vi.advanceTimersByTimeAsync(2500))
    getHandoffPhotos.mockResolvedValueOnce(['a', 'b'])
    await act(() => vi.advanceTimersByTimeAsync(2500))

    expect(onPhotos.mock.calls).toEqual([[['a']], [['b']]])
    expect(screen.getByText('Đã nhận 2 ảnh')).toBeTruthy()
  })
})
