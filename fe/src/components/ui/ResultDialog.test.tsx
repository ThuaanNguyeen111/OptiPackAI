import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ResultDialog } from './ResultDialog'

afterEach(cleanup)

describe('ResultDialog', () => {
  it('thất bại: vai trò alertdialog, nêu lỗi, Thử lại đóng hộp rồi chạy lại thao tác', () => {
    const onClose = vi.fn()
    const onRetry = vi.fn()
    render(
      <ResultDialog
        tone="danger"
        title="Chưa niêm phong được kiện 1"
        message="Kế hoạch đã đổi, hãy tải lại."
        onClose={onClose}
        onRetry={onRetry}
      />,
    )
    const dialog = screen.getByRole('alertdialog')
    expect(dialog.textContent).toContain('Chưa niêm phong được kiện 1')
    expect(dialog.textContent).toContain('Kế hoạch đã đổi, hãy tải lại.')
    fireEvent.click(screen.getByRole('button', { name: /Thử lại/ }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('thất bại không chạy lại được: chỉ có nút Đóng', () => {
    render(<ResultDialog tone="danger" title="Lỗi" message="Không rõ đã lưu chưa." onClose={() => {}} />)
    expect(screen.queryByRole('button', { name: /Thử lại/ })).toBeNull()
    expect(screen.getAllByRole('button', { name: 'Đóng' }).length).toBeGreaterThan(0)
  })

  it('thành công: hộp thường, một nút xác nhận, không có Thử lại', () => {
    const onClose = vi.fn()
    render(<ResultDialog tone="success" title="Đã đổi thùng" message="Kiện 1 đóng bằng thùng CTN-002." onClose={onClose} />)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByRole('dialog').textContent).toContain('Kiện 1 đóng bằng thùng CTN-002.')
    expect(screen.queryByRole('button', { name: /Thử lại/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Đã rõ' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
