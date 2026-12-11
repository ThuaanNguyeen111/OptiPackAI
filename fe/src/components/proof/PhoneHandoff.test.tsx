import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PhoneHandoffButton } from './PhoneHandoff'

const getHandoffPhotos = vi.fn<(token: string) => Promise<{ urls: string[]; phoneConnected?: boolean }>>()
const createHandoff = vi.fn()
const revoke = vi.fn<(token: string) => Promise<void>>(() => Promise.resolve())
vi.mock('../../api/photo-handoff.api', () => ({
  createPhotoHandoff: (...args: unknown[]) => {
    createHandoff(...args)
    return Promise.resolve({ token: 't'.repeat(24), link: 'x', qr: 'data:image/png;base64,', expires_at: '' })
  },
  getHandoffItems: (token: string) =>
    getHandoffPhotos(token).then(({ urls, phoneConnected = false }) => ({ urls, codes: [], phoneConnected })),
  revokeHandoff: (token: string) => revoke(token),
}))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
})

async function openModal(max?: number): Promise<ReturnType<typeof vi.fn>> {
  vi.useFakeTimers()
  const onPhotos = vi.fn()
  render(<PhoneHandoffButton vi label="Kiện 1" onPhotos={onPhotos} max={max} />)
  fireEvent.click(screen.getByRole('button', { name: /Chụp bằng điện thoại/ }))
  await act(() => vi.advanceTimersByTimeAsync(0))
  return onPhotos
}

describe('PhoneHandoffButton (AOFP-525)', () => {
  it('chỉ báo ảnh mới mỗi lần điện thoại gửi thêm', async () => {
    const onPhotos = await openModal()
    expect(screen.getByAltText('Mã QR mở trang chụp ảnh')).toBeTruthy()

    getHandoffPhotos.mockResolvedValueOnce({ urls: ['a'] })
    await act(() => vi.advanceTimersByTimeAsync(2500))
    getHandoffPhotos.mockResolvedValueOnce({ urls: ['a'] })
    await act(() => vi.advanceTimersByTimeAsync(2500))
    getHandoffPhotos.mockResolvedValueOnce({ urls: ['a', 'b'] })
    await act(() => vi.advanceTimersByTimeAsync(2500))

    expect(onPhotos.mock.calls).toEqual([[['a']], [['b']]])
    expect(screen.getByText('Đã nhận 2/10 ảnh')).toBeTruthy()
  })
})

describe('Ràng buộc điện thoại (AOFP-527)', () => {
  it('xin mã theo số chỗ ảnh còn trống, báo điện thoại đã kết nối, đủ ảnh thì nhắc bấm Xong', async () => {
    await openModal(2)
    expect(createHandoff).toHaveBeenCalledWith('Kiện 1', 'photo', 2)
    expect(screen.getByText(/Đang chờ điện thoại quét mã/)).toBeTruthy()

    getHandoffPhotos.mockResolvedValueOnce({ urls: [], phoneConnected: true })
    await act(() => vi.advanceTimersByTimeAsync(2500))
    expect(screen.getByText(/Điện thoại đã kết nối/)).toBeTruthy()

    getHandoffPhotos.mockResolvedValueOnce({ urls: ['a', 'b'], phoneConnected: true })
    await act(() => vi.advanceTimersByTimeAsync(2500))
    expect(screen.getByText('Đã đủ 2 ảnh — bấm Xong')).toBeTruthy()
  })

  it('bấm Xong: lấy nốt ảnh vừa gửi chưa kịp về rồi đóng mã', async () => {
    const onPhotos = await openModal()
    getHandoffPhotos.mockResolvedValueOnce({ urls: ['a'], phoneConnected: true })
    await act(() => vi.advanceTimersByTimeAsync(2500))

    getHandoffPhotos.mockResolvedValueOnce({ urls: ['a', 'b'], phoneConnected: true })
    fireEvent.click(screen.getByRole('button', { name: 'Xong' }))
    await act(() => vi.advanceTimersByTimeAsync(0))

    expect(onPhotos.mock.calls).toEqual([[['a']], [['b']]])
    expect(revoke).toHaveBeenCalledWith('t'.repeat(24))
  })
})
