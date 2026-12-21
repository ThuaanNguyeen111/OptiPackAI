import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ItemPlacementReasons } from './ItemPlacementReasons'
import { SmallerBoxProof } from './SmallerBoxProof'
import { GreedyVsChosen } from './GreedyVsChosen'
import { SearchEffort } from './SearchEffort'
import { TechnicalDetails } from './TechnicalDetails'
import type { ItemRule, SolverSearch } from '../../types/packing-plan'

const rule = (over: Partial<ItemRule>): ItemRule => ({
  sku: 'SKU',
  quantity: 1,
  productCategory: null,
  fragile: false,
  foldable: false,
  uprightOnly: false,
  maxStackLoadG: 5000,
  minSupportPct: 100,
  foldCount: 0,
  loadOnTopG: 0,
  onFloor: true,
  onTop: true,
  ...over,
})

describe('AOFP-699 — các câu hỏi đời thường của tab Vì sao chọn', () => {
  it('món dễ vỡ: không gập, không cho đè; đồ mềm gập tư: nói đúng thứ tự luật gập', () => {
    render(
      <ItemPlacementReasons
        rules={[
          rule({ sku: 'KINH-01', quantity: 2, fragile: true, maxStackLoadG: null, uprightOnly: true, onFloor: false }),
          rule({ sku: 'VAY-005', foldable: true, foldCount: 2, minSupportPct: 80, onTop: false }),
        ]}
      />,
    )
    expect(screen.getByText(/hàng dễ vỡ → không gập, không cho món nào đè lên/)).toBeTruthy()
    expect(screen.getByText(/chỉ xoay ngang, không lật/)).toBeTruthy()
    expect(screen.getByText('gập tư')).toBeTruthy()
    expect(screen.getByText(/để nguyên trước, hết chỗ mới gập đôi, rồi mới gập tư/)).toBeTruthy()
    expect(screen.getByText(/ít nhất 80%/)).toBeTruthy()
  })

  it('món dễ vỡ có khai mức chịu đè: nói rõ chỉ quần áo được nằm lên', () => {
    const { container } = render(<ItemPlacementReasons rules={[rule({ sku: 'KINH-01', fragile: true, maxStackLoadG: 1000, loadOnTopG: 100 })]} />)
    expect(screen.getByText(/chỉ quần áo được nằm lên, tối đa .*1.* kg, đang đỡ/)).toBeTruthy()
    expect(container.textContent).not.toMatch(/không cho món nào đè lên/)
  })

  it('thùng nhỏ hơn: thể tích tràn tô đỏ; vừa thể tích mà phải tách thì nói rõ vì sao', () => {
    render(
      <SmallerBoxProof
        boxes={[
          {
            boxCode: 'CTN-003',
            boxName: 'Nhỏ',
            innerVolumeMm3: 9_000_000,
            itemsVolumeMm3: 12_400_000,
            maxLoadG: 10000,
            itemsWeightG: 4100,
            longestInnerMm: 300,
            longestItemMm: 200,
            parcels: null,
            reason: 'Không xếp vừa.',
          },
          {
            boxCode: 'CTN-012',
            boxName: 'Vừa',
            innerVolumeMm3: 13_000_000,
            itemsVolumeMm3: 12_400_000,
            maxLoadG: 10000,
            itemsWeightG: 4100,
            longestInnerMm: 300,
            longestItemMm: 200,
            parcels: 2,
            reason: 'Cần 2 thùng. Thua thùng CTN-004: số kiện 2 so với 1.',
          },
        ]}
      />,
    )
    expect(screen.getByText('không vừa')).toBeTruthy()
    expect(screen.getByText(/tràn 38%/)).toBeTruthy()
    expect(screen.getByTestId('overflow')).toBeTruthy()
    expect(screen.getByText(/không xếp gọn trong 1 thùng này .* nên phải tách 2 kiện\. Thua thùng CTN-004/)).toBeTruthy()
  })

  it('cách thông thường vs hệ thống: ô hơn tô xanh, câu kết bằng lời', () => {
    const { container } = render(
      <GreedyVsChosen
        data={{
          greedy: { parcels: 2, boxCodes: ['CTN-005', 'CTN-002'], fillRatio: 0.41, billableG: 4000 },
          chosen: { parcels: 1, boxCodes: ['CTN-006'], fillRatio: 0.72, billableG: 2000 },
          verdict: 'worse',
        }}
      />,
    )
    expect(container.querySelectorAll('[data-win]').length).toBe(3)
    expect(screen.getByText(/tiết kiệm 1 thùng, cân tính cước giảm 2 kg, đầy hơn 31 điểm %/)).toBeTruthy()
  })

  it('cách thông thường ngang 4 số chính: thêm dòng tiêu chí phụ và nói bằng lời hơn ở đâu', () => {
    const side = { parcels: 1, boxCodes: ['CTN-003'], fillRatio: 0.78, billableG: 3000 }
    const { container } = render(
      <GreedyVsChosen data={{ greedy: side, chosen: side, verdict: 'worse', decidedBy: { tier: 'cog', greedy: 0.49, chosen: 0.38 } }} />,
    )
    expect(screen.getByText('Độ cao trọng tâm')).toBeTruthy()
    expect(container.querySelectorAll('[data-win]').length).toBe(1)
    expect(screen.getByText(/Số thùng, cỡ thùng, độ đầy và cước như nhau\. Cách hệ thống chọn hơn ở chỗ kiện vững hơn/)).toBeTruthy()
    expect(screen.queryByText(/tiêu chí phụ \(vd/)).toBeNull()
  })

  it('máy đã thử: vét cạn nói "hết"; BRKGA nói lần tìm ra và số lần thử thêm', () => {
    const search = { evaluations: 2400, bestAt: 640 } as SolverSearch
    const { rerender } = render(<SearchEffort search={search} strategy="exhaustive" />)
    expect(screen.getByText('hết')).toBeTruthy()
    rerender(<SearchEffort search={search} strategy="brkga" />)
    expect(screen.getByText(/1\.760 lần sau không có cách nào hơn/)).toBeTruthy()
  })
})

describe('Chi tiết kỹ thuật bằng lời — AOFP-699', () => {
  it('nói kết quả CP-SAT bằng lời thường, không OPTIMAL/FEASIBLE', () => {
    render(
      <TechnicalDetails
        proof="optimal_in_model"
        cpSat="done"
        cpSatChecks={Array.from({ length: 9 }, () => ({ boxes: ['CTN-002'], status: 'infeasible' as const, wallMs: 669 }))}
        cpSatChecked={9}
        brkga
      />,
    )
    expect(screen.getByText(/Đã chứng minh là tốt nhất theo luật kiểm của CP-SAT/)).toBeTruthy()
    expect(screen.getByText(/Vì sao không ghi «tuyệt đối»/)).toBeTruthy()
    expect(screen.getByText(/thử xếp hàng vào 9 bộ thùng có thể tốt hơn — cả 9 bộ đều không xếp vừa hàng \(mất 6 giây\)/)).toBeTruthy()
    expect(screen.queryByText(/FEASIBLE|OPTIMAL/)).toBeNull()
  })
})
