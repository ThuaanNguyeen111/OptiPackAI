import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './Table'

afterEach(cleanup)

function grid(cols: string[], headClass?: string) {
  return render(
    <Table>
      <TableHeader className={headClass}>
        <TableRow>{cols.map((c) => <TableHead key={c}>{c}</TableHead>)}</TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>{cols.map((c) => <TableCell key={c}>{`v-${c}`}</TableCell>)}</TableRow>
        <TableRow><TableCell colSpan={cols.length}>trống</TableCell></TableRow>
      </TableBody>
    </Table>,
  ).container.querySelector('table')!
}

describe('Table trên điện thoại', () => {
  it('bảng ≥ 4 cột thành thẻ, mỗi ô mang tên cột; dòng gộp ô thì không gắn nhãn', () => {
    const table = grid(['Nhóm', 'Kênh', 'Số đơn', 'Cập nhật'])
    expect(table.hasAttribute('data-stack')).toBe(true)
    expect(Array.from(table.tBodies[0].rows[0].cells).map((c) => c.dataset.label)).toEqual(['Nhóm', 'Kênh', 'Số đơn', 'Cập nhật'])
    expect(table.tBodies[0].rows[1].cells[0].dataset.label).toBeUndefined()
  })

  it('bảng hẹp hoặc bảng tự lo bố cục điện thoại thì giữ nguyên', () => {
    expect(grid(['SKU', 'Số lượng']).hasAttribute('data-stack')).toBe(false)
    expect(grid(['A', 'B', 'C', 'D'], 'max-md:hidden').hasAttribute('data-stack')).toBe(false)
  })
})
