import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PhoneCapturePage } from './PhoneCapturePage'

const sendPhoto = vi.fn<(token: string, file: File) => Promise<{ count: number; max: number }>>()
vi.mock('../api/photo-handoff.api', () => ({
  getHandoffInfo: () =>
    Promise.resolve({ kind: 'photo', label: 'Kiện 1', count: 0, max: 3, received: 0, expires_at: new Date(Date.now() + 600_000).toISOString() }),
  sendHandoffPhoto: (token: string, file: File) => sendPhoto(token, file),
}))

const TOKEN = 't'.repeat(24)
let n = 0

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => `blob:${String(++n)}`)
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

async function renderPage(): Promise<HTMLInputElement> {
  const { container } = render(
    <MemoryRouter initialEntries={[`/chup-anh/${TOKEN}`]}>
      <Routes>
        <Route path="/chup-anh/:token" element={<PhoneCapturePage />} />
      </Routes>
    </MemoryRouter>,
  )
  await screen.findByText('Chụp ảnh')
  return container.querySelector('input[type="file"]') as HTMLInputElement
}

const photo = (name: string): File => new File(['x'], name, { type: 'image/jpeg' })

describe('PhoneCapturePage — chụp nhiều, xoá, gửi một lần (AOFP-527)', () => {
  it('chụp chưa gửi; xoá ảnh không đạt; bấm Gửi thì gửi lần lượt các ảnh còn lại', async () => {
    const input = await renderPage()
    fireEvent.change(input, { target: { files: [photo('a.jpg'), photo('b.jpg')] } })
    fireEvent.change(input, { target: { files: [photo('c.jpg')] } })
    expect(sendPhoto).not.toHaveBeenCalled()
    expect(screen.getByText('Đã chụp đủ — bấm Gửi')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Bỏ ảnh 2' }))
    sendPhoto.mockResolvedValueOnce({ count: 1, max: 3 }).mockResolvedValueOnce({ count: 2, max: 3 })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Gửi 2 ảnh sang máy tính/ }))
      await Promise.resolve()
    })

    expect(sendPhoto.mock.calls.map(([, f]) => f.name)).toEqual(['a.jpg', 'c.jpg'])
    expect(await screen.findByText(/Đã gửi 2\/3 ảnh/)).toBeTruthy()
    expect(screen.queryByLabelText('Ảnh chờ gửi')).toBeNull()
  })

  it('lỗi giữa chừng: dừng, ảnh chưa gửi vẫn còn để gửi lại', async () => {
    const input = await renderPage()
    fireEvent.change(input, { target: { files: [photo('a.jpg'), photo('b.jpg')] } })
    sendPhoto.mockResolvedValueOnce({ count: 1, max: 3 }).mockRejectedValueOnce(new Error('Mất mạng.'))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Gửi 2 ảnh/ }))
      await Promise.resolve()
    })

    expect(await screen.findByText(/bấm Gửi lại/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /Gửi 1 ảnh sang máy tính/ })).toBeTruthy()
  })
})
