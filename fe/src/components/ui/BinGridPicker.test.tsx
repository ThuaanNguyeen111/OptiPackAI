import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BinGridPicker, type BinGridOption } from './BinGridPicker'

afterEach(cleanup)

const bins: BinGridOption[] = [
  { id: 'a', code: 'KA-01-01', sku: null, group: 'KA' },
  { id: 'b', code: 'KA-01-02', sku: 'ATHUN-001-DEN-M', group: 'KA' },
  { id: 'c', code: 'KB-02-01', sku: null, group: 'KB' },
]

describe('BinGridPicker', () => {
  it('ô đã gán SKU hiện mã trong ô, xác nhận mới ghi lựa chọn, đóng thì bỏ', () => {
    const onChange = vi.fn()
    render(
      <BinGridPicker
        bins={bins}
        value=""
        onChange={onChange}
        placeholder="Chọn kệ…"
        title="Chọn ô kệ"
        confirmLabel="Xác nhận"
        searchPlaceholder="Tìm mã kệ hoặc SKU"
        emptyText="Không có ô khớp."
        aria-label="Kệ để gán"
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Kệ để gán' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog.textContent).toContain('KA-01-01')
    expect(dialog.textContent).toContain('ATHUN-001-DEN-M')

    fireEvent.click(screen.getByRole('button', { name: /KA-01-02/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }))
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Kệ để gán' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Tìm mã kệ hoặc SKU' }), {
      target: { value: 'athun' },
    })
    expect(screen.getByRole('dialog').textContent).toContain('KA-01-02')
    expect(screen.getByRole('dialog').textContent).not.toContain('KB-02-01')

    fireEvent.click(screen.getByRole('button', { name: /KA-01-02/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }))
    expect(onChange).toHaveBeenCalledWith('b')
  })

  it('mã 5 phần hiện lối đi trái/phải; nhấn kệ mới ra ô tầng', () => {
    render(
      <BinGridPicker
        bins={[
          {
            id: '1',
            code: 'KB-D1-P01-T01-1',
            sku: 'SHORT-007-DEN-L',
            skus: [{ sku: 'SHORT-007-DEN-L', quantity: 6 }],
            group: 'KB',
          },
          { id: '2', code: 'KB-D1-P01-T01-2', sku: 'SHORT-007-BE-L', group: 'KB' },
          { id: '3', code: 'KB-D1-T02-T01-1', sku: 'QUANDAI-006-DEN-M', group: 'KB' },
        ]}
        value=""
        onChange={vi.fn()}
        placeholder="Chọn kệ…"
        title="Chọn ô kệ"
        confirmLabel="Xác nhận"
        searchPlaceholder="Tìm mã kệ hoặc SKU"
        emptyText="Không có ô khớp."
        aria-label="Kệ để gán"
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Kệ để gán' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog.textContent).toContain('Lối đi 1')
    expect(dialog.textContent).toContain('Trái')
    expect(dialog.textContent).toContain('Phải')
    expect(dialog.textContent).toContain('Kệ 01')
    expect(dialog.textContent).toContain('Kệ 02')
    expect(dialog.textContent).not.toContain('T01-1')
    expect(dialog.textContent).not.toContain('KB-D1-P01-T01-1')

    fireEvent.click(screen.getByRole('button', { name: /Phải Kệ 01/ }))
    expect(dialog.textContent).toContain('T01-1')
    expect(dialog.textContent).toContain('T01-2')
    expect(dialog.textContent).not.toContain('QUANDAI-006-DEN-M')
    expect(
      screen.getByRole('button', { name: 'KB-D1-P01-T01-1, SHORT-007-DEN-L, 6' }),
    ).toBeTruthy()
  })

  it('kệ dở dang: xanh theo tỷ lệ ô có SKU, subtitle x/y; trống và đầy giữ N ô', () => {
    render(
      <BinGridPicker
        bins={[
          { id: '1', code: 'KB-D2-P02-T01-1', sku: null, group: 'KB' },
          { id: '2', code: 'KB-D2-P02-T01-2', sku: null, group: 'KB' },
          { id: '3', code: 'KB-D2-P02-T02-1', sku: null, group: 'KB' },
          {
            id: '4',
            code: 'KB-D2-P02-T02-2',
            sku: 'SHORT-012-XANHDUONG-L',
            group: 'KB',
          },
          { id: '5', code: 'KB-D2-P01-T01-1', sku: null, group: 'KB' },
          { id: '6', code: 'KB-D2-P01-T01-2', sku: null, group: 'KB' },
          {
            id: '7',
            code: 'KB-D2-P03-T01-1',
            sku: 'SHORT-001-DEN-M',
            group: 'KB',
          },
          {
            id: '8',
            code: 'KB-D2-P03-T01-2',
            sku: 'SHORT-002-DEN-L',
            group: 'KB',
          },
        ]}
        value=""
        onChange={vi.fn()}
        placeholder="Chọn kệ…"
        title="Chọn ô kệ"
        confirmLabel="Xác nhận"
        searchPlaceholder="Tìm mã kệ hoặc SKU"
        emptyText="Không có ô khớp."
        aria-label="Kệ để gán"
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Kệ để gán' }))

    const partial = screen.getByRole('button', { name: 'Phải Kệ 02, 1/4 ô' })
    expect(partial.textContent).toContain('1/4 ô')
    expect(partial.querySelector('[data-rack-fill]')?.getAttribute('style')).toContain('25%')
    expect(partial.className).not.toContain('bg-primary-soft')

    const empty = screen.getByRole('button', { name: 'Phải Kệ 01, 2 ô' })
    expect(empty.textContent).toContain('2 ô')
    expect(empty.querySelector('[data-rack-fill]')).toBeNull()
    expect(empty.className).not.toContain('bg-primary-soft')

    const full = screen.getByRole('button', { name: 'Phải Kệ 03, 2 ô' })
    expect(full.textContent).toContain('2 ô')
    expect(full.querySelector('[data-rack-fill]')).toBeNull()
    expect(full.className).toContain('bg-primary-soft')

    fireEvent.change(screen.getByRole('textbox', { name: 'Tìm mã kệ hoặc SKU' }), {
      target: { value: 'SHORT-012' },
    })
    const afterSearch = screen.getByRole('button', { name: 'Phải Kệ 02, 1 ô' })
    expect(afterSearch.textContent).toContain('1 ô')
    expect(afterSearch.querySelector('[data-rack-fill]')).toBeNull()
    expect(afterSearch.className).toContain('bg-primary-soft')
  })

  it('tiêu đề khu hiện mã và tên, ví dụ KA: Áo', () => {
    render(
      <BinGridPicker
        bins={[
          { id: 'a', code: 'KA-01-01', sku: null, group: 'KA', groupName: 'Áo' },
          { id: 'c', code: 'KB-02-01', sku: null, group: 'KB', groupName: 'Quần' },
        ]}
        value=""
        onChange={vi.fn()}
        placeholder="Chọn kệ…"
        title="Chọn ô kệ"
        confirmLabel="Xác nhận"
        searchPlaceholder="Tìm mã kệ hoặc SKU"
        emptyText="Không có ô khớp."
        aria-label="Kệ để gán"
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Kệ để gán' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog.textContent).toContain('KA: Áo')
    expect(dialog.textContent).toContain('KB: Quần')

    fireEvent.change(screen.getByRole('textbox', { name: 'Tìm mã kệ hoặc SKU' }), {
      target: { value: 'Quần' },
    })
    expect(screen.getByRole('dialog').textContent).toContain('KB: Quần')
    expect(screen.getByRole('dialog').textContent).not.toContain('KA: Áo')
  })

  it('lọc khu theo chữ cái; một khu thì không hiện hàng chữ', () => {
    const onChange = vi.fn()
    render(
      <BinGridPicker
        bins={bins}
        value=""
        onChange={onChange}
        placeholder="Chọn kệ…"
        title="Chọn ô kệ"
        confirmLabel="Xác nhận"
        searchPlaceholder="Tìm mã kệ hoặc SKU"
        emptyText="Không có ô khớp."
        aria-label="Kệ để gán"
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Kệ để gán' }))
    expect(screen.getByRole('group', { name: 'Lọc khu theo chữ cái' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Tất cả' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Khu A' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Khu B' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Khu B' }))
    const dialog = screen.getByRole('dialog')
    expect(screen.getByRole('button', { name: 'Khu B' }).getAttribute('aria-pressed')).toBe('true')
    expect(dialog.textContent).not.toContain('KA-01-01')
    expect(dialog.textContent).toContain('KB-02-01')

    fireEvent.click(screen.getByRole('button', { name: 'Khu B' }))
    expect(dialog.textContent).toContain('KA-01-01')
    expect(dialog.textContent).toContain('KB-02-01')

    cleanup()
    render(
      <BinGridPicker
        bins={[{ id: '1', code: 'KB-D1-P01-T01-1', sku: null, group: 'KB' }]}
        value=""
        onChange={vi.fn()}
        placeholder="Chọn kệ…"
        title="Chọn ô kệ"
        confirmLabel="Xác nhận"
        searchPlaceholder="Tìm mã kệ hoặc SKU"
        emptyText="Không có ô khớp."
        aria-label="Kệ để gán"
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Kệ để gán' }))
    expect(screen.queryByRole('group', { name: 'Lọc khu theo chữ cái' })).toBeNull()
  })

  it('26 khu dùng chỉ mục dọc; bấm Z chỉ còn khu Z', () => {
    const az = Array.from({ length: 26 }, (_, index) => {
      const letter = String.fromCharCode(65 + index)
      return {
        id: letter,
        code: `K${letter}-01-01`,
        sku: null,
        group: `K${letter}`,
      } satisfies BinGridOption
    })
    render(
      <BinGridPicker
        bins={az}
        value=""
        onChange={vi.fn()}
        placeholder="Chọn kệ…"
        title="Chọn ô kệ"
        confirmLabel="Xác nhận"
        searchPlaceholder="Tìm mã kệ hoặc SKU"
        emptyText="Không có ô khớp."
        aria-label="Kệ để gán"
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Kệ để gán' }))
    expect(screen.getByRole('group', { name: 'Lọc khu theo chữ cái' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Khu A' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Khu Z' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Khu Z' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog.textContent).toContain('KZ-01-01')
    expect(dialog.textContent).not.toContain('KA-01-01')
    expect(dialog.textContent).not.toContain('KB-01-01')
  })
})
