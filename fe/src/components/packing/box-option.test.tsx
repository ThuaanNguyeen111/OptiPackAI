import { describe, expect, it } from 'vitest'
import { boxSelectOption, boxSpecLine, type BoxSpec } from './box-option'

const box = (over: Partial<BoxSpec> = {}): BoxSpec => ({
  code: 'CTN-001',
  lengthCm: 35,
  widthCm: 25,
  heightCm: 20,
  qtyNew: 8,
  qtyReused: 3,
  ...over,
})

describe('boxSelectOption', () => {
  it('ghi kích thước và số thùng còn bên phải mã thùng', () => {
    expect(boxSelectOption(box(), true)).toEqual({ value: 'CTN-001', label: 'CTN-001', hint: 'ngoài 35 × 25 × 20 cm · còn 11' })
  })

  it('thùng hết hàng ghi "hết"', () => {
    expect(boxSelectOption(box({ qtyNew: 0, qtyReused: 0 }), true).hint).toBe('ngoài 35 × 25 × 20 cm · hết')
  })

  it('thùng chưa khai kích thước chỉ ghi tồn', () => {
    expect(boxSelectOption(box({ lengthCm: null }), true).hint).toBe('còn 11')
  })

  it('giữ nhãn do nơi gọi đặt', () => {
    expect(boxSelectOption(box(), true, 'Thùng M (CTN-001)').label).toBe('Thùng M (CTN-001)')
  })
})

describe('boxSpecLine', () => {
  it('mô tả đủ kích thước và tồn mới / tái sử dụng', () => {
    expect(boxSpecLine(box(), true)).toBe('Kích thước ngoài 35 × 25 × 20 cm · Còn 11 thùng (mới 8, tái sử dụng 3)')
  })

  it('chưa chọn thùng thì không có dòng mô tả', () => {
    expect(boxSpecLine(undefined, true)).toBeUndefined()
  })
})

describe('túi niêm phong (12/12/2026)', () => {
  it('ghi kích thước trải phẳng thay cho kích thước ngoài', () => {
    const mailer = { code: 'MAILER-20X30', kind: 'mailer' as const, widthCm: 20, lengthCm: 30, heightCm: null, qtyNew: 196, qtyReused: 0 }
    expect(boxSelectOption(mailer, true).hint).toBe('phẳng 20 × 30 cm · còn 196')
  })
})
