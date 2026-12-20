import { describe, expect, it } from 'vitest'
import { createSkuMissing, modelNoIssue, parseModelNo, reasonIssue, replaceIssues, skuNameIssue, type ReplaceDraft } from './master-sku-rules'

const categories = [
  { code: 'ATHUN', name: 'Áo thun', sizeScale: ['S', 'M', 'L'] },
  { code: 'QJEAN', name: 'Quần jean', sizeScale: ['28', '29', '30'] },
]
const draft = (over: Partial<ReplaceDraft> = {}): ReplaceDraft => ({
  code: 'ATHUN-005-DEN-M', isActive: true, replacedBy: null, categoryCode: 'ATHUN', modelNo: 5, colorCode: 'DEN', size: 'M',
  mappingCount: 0, nextCategory: 'ATHUN', nextModel: '6', reason: 'Đặt nhầm số mẫu', ...over,
})

describe('luật nút tab SKU nội bộ', () => {
  it('tên SKU 2–150 ký tự, không tính khoảng trắng đầu/cuối', () => {
    expect(skuNameIssue('   a  ')).toContain('tối thiểu')
    expect(skuNameIssue('x'.repeat(151))).toContain('tối đa')
    expect(skuNameIssue('  Áo thun  ')).toBeNull()
  })

  it('số mẫu chỉ nhận số nguyên 1–999', () => {
    expect(parseModelNo('6')).toBe(6)
    expect(parseModelNo('006')).toBe(6)
    for (const bad of ['0', '1000', '5.5', '-1', '', 'a', ' ']) expect(parseModelNo(bad)).toBeNull()
    expect(modelNoIssue('0')).toContain('1 đến 999')
  })

  it('lý do 3–300 ký tự', () => {
    expect(reasonIssue('  ab ')).toContain('tối thiểu')
    expect(reasonIssue('x'.repeat(301))).toContain('tối đa')
    expect(reasonIssue('Đặt nhầm')).toBeNull()
  })

  it('tạo SKU liệt kê đủ những gì còn thiếu', () => {
    expect(createSkuMissing({ category: '', modelNo: 0, color: '', size: '', name: '' })).toHaveLength(5)
    expect(createSkuMissing({ category: 'ATHUN', modelNo: 5, color: 'DEN', size: 'M', name: 'Áo' })).toEqual([])
  })

  it('thay thế hợp lệ → mã mới, không lỗi', () => {
    expect(replaceIssues(draft(), categories)).toEqual({ lock: null, issues: [], newCode: 'ATHUN-006-DEN-M' })
  })

  it('SKU đã thay / đang tắt / đang nối sàn → khoá cả form', () => {
    expect(replaceIssues(draft({ isActive: false, replacedBy: 'ATHUN-009-DEN-M' }), categories).lock).toContain('ATHUN-009-DEN-M')
    expect(replaceIssues(draft({ isActive: false }), categories).lock).toContain('bật lại')
    expect(replaceIssues(draft({ mappingCount: 2 }), categories).lock).toContain('2 SKU sàn')
  })

  it('không đổi gì, size ngoài thang size, số mẫu sai, thiếu lý do → báo từng lỗi', () => {
    expect(replaceIssues(draft({ nextModel: '5' }), categories).issues).toEqual(['Chưa đổi gì — đổi danh mục hoặc số mẫu.'])
    expect(replaceIssues(draft({ nextCategory: 'QJEAN' }), categories).issues[0]).toContain('28, 29, 30')
    expect(replaceIssues(draft({ nextModel: '1000' }), categories).newCode).toBeNull()
    expect(replaceIssues(draft({ nextCategory: 'AO' }), categories).issues[0]).toContain('danh mục cấp 2')
    expect(replaceIssues(draft({ reason: '' }), categories).issues).toEqual(['Lý do tối thiểu 3 ký tự.'])
  })
})
