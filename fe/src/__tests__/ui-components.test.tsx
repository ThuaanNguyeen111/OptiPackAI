// AOFP-361 (issue #240) — hành vi của thư viện giao diện dùng chung.
import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Button } from '../components/ui/Button'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { Pagination } from '../components/ui/Pagination'
import { Select } from '../components/ui/Select'
import { StatusBadge } from '../components/ui/StatusBadge'
import { ToastProvider } from '../components/ui/Toast'
import { useToast } from '../components/ui/toast-context'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Button', () => {
  it('đang gửi thì khoá bấm', () => {
    const onClick = vi.fn()
    render(<Button loading onClick={onClick}>Lưu</Button>)
    const button = screen.getByRole('button', { name: /Lưu/ })
    fireEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
    expect(button.getAttribute('aria-busy')).toBe('true')
  })
})

describe('Input', () => {
  it('gắn nhãn và lỗi đúng vào ô', () => {
    render(<Input label="Cân nặng" suffix="kg" error="Phải lớn hơn 0." />)
    const input = screen.getByLabelText('Cân nặng')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    const note = document.getElementById(input.getAttribute('aria-describedby') ?? '')
    expect(note?.textContent).toBe('Phải lớn hơn 0.')
  })
})

describe('StatusBadge', () => {
  it('đổi trạng thái thành nhãn tiếng Việt; trạng thái lạ hiện nguyên giá trị', () => {
    render(
      <>
        <StatusBadge domain="group" status="picking" />
        <StatusBadge domain="group" status="khong_biet" />
      </>,
    )
    expect(screen.getByText('Đang lấy hàng').className).toContain('tone-pick')
    expect(screen.getByText('khong_biet').className).toContain('tone-default')
  })
})

describe('Select', () => {
  const options = ['Hà Nội', 'Đà Nẵng', 'Cần Thơ', 'Huế', 'Vinh', 'Nam Định', 'Thanh Hóa', 'Bắc Ninh', 'Phú Yên'].map(
    (name) => ({ value: name, label: name }),
  )

  function Demo({ onPick }: { onPick: (v: string) => void }) {
    const [value, setValue] = useState('')
    return (
      <Select
        label="Tỉnh"
        value={value}
        options={options}
        onChange={(v) => {
          setValue(v)
          onPick(v)
        }}
      />
    )
  }

  it('danh sách dài có ô tìm không dấu, chọn xong hiện tên đã chọn', async () => {
    const onPick = vi.fn()
    render(<Demo onPick={onPick} />)
    const trigger = screen.getByLabelText('Tỉnh')
    expect(trigger.textContent).toContain('Chọn…')
    fireEvent.keyDown(trigger, { key: 'Enter' })
    const search = await screen.findByLabelText('Tìm trong danh sách')
    fireEvent.change(search, { target: { value: 'da nang' } })
    const items = screen.getAllByRole('menuitemradio')
    expect(items.map((i) => i.textContent)).toEqual(['Đà Nẵng'])
    fireEvent.click(items[0] as HTMLElement)
    expect(onPick).toHaveBeenCalledWith('Đà Nẵng')
    expect(screen.getByLabelText('Tỉnh').textContent).toContain('Đà Nẵng')
  })
})

describe('Modal', () => {
  it('Esc đóng hộp sạch; hộp đang sửa dở thì hỏi trước', () => {
    const onClose = vi.fn()
    const { rerender } = render(<Modal open title="Sửa" onClose={onClose}>nội dung</Modal>)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)

    rerender(<Modal open dirty title="Sửa" onClose={onClose}>nội dung</Modal>)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ thay đổi' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('đang gửi thì không đóng được', () => {
    const onCancel = vi.fn()
    render(
      <ConfirmDialog open loading title="Xoá" description="Không hoàn tác." confirmLabel="Xoá" cancelLabel="Giữ lại" onConfirm={() => {}} onCancel={onCancel} />,
    )
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onCancel).not.toHaveBeenCalled()
  })
})

describe('Toast', () => {
  it('chồng tối đa 3 cái; lỗi ở lâu hơn', () => {
    vi.useFakeTimers()
    function Demo() {
      const { toast } = useToast()
      return (
        <button
          type="button"
          onClick={() => {
            for (const n of [1, 2, 3]) toast({ message: `Tin ${n}` })
            toast({ message: 'Lỗi lưu', tone: 'danger' })
          }}
        >
          bắn
        </button>
      )
    }
    render(<ToastProvider><Demo /></ToastProvider>)
    fireEvent.click(screen.getByText('bắn'))
    expect(screen.queryByText('Tin 1')).toBeNull()
    expect(screen.getByText('Tin 2')).toBeTruthy()
    act(() => vi.advanceTimersByTime(4100))
    expect(screen.queryByText('Tin 2')).toBeNull()
    expect(screen.getByRole('alert').textContent).toContain('Lỗi lưu')
    act(() => vi.advanceTimersByTime(2000))
    expect(screen.queryByText('Lỗi lưu')).toBeNull()
  })
})

describe('Pagination', () => {
  it('khoá nút ở hai đầu và báo trang mới', () => {
    const onPageChange = vi.fn()
    render(<Pagination rangeStart={1} rangeEnd={10} total={25} page={1} totalPages={3} onPageChange={onPageChange} />)
    expect((screen.getByRole('button', { name: /Trước/ }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: /Sau/ }))
    expect(onPageChange).toHaveBeenCalledWith(2)
  })

  it('còn dữ liệu server thì Sau vẫn bấm được ở trang cuối, chữ đã tải không dấu +', () => {
    const onPageChange = vi.fn()
    render(
      <Pagination
        rangeStart={71}
        rangeEnd={79}
        total={79}
        page={8}
        totalPages={8}
        hasMore
        onPageChange={onPageChange}
      />,
    )
    expect(screen.getByText('Hiển thị 71–79 / 79 đã tải')).toBeTruthy()
    expect(screen.getByText('Trang 8/8')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Tải thêm và sang trang sau/ }))
    expect(onPageChange).toHaveBeenCalledWith(9)
  })
})
