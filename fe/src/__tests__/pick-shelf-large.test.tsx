// Khung kệ trang Lấy hàng cho kệ tới 9 tầng, 9 ô: số lượng luôn đọc trọn, kệ nhỏ trên máy tính giữ như cũ.
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PickPlace, type PlaceStep } from '../components/warehouse/pick/PickPlace'
import { layoutProps, pickLayout } from '../hooks/usePickLayout'
import type { BinLocationRecord } from '../types/warehouse-admin'

let width = 0
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ width, height: 0, top: 0, left: 0, right: width, bottom: 0, x: 0, y: 0, toJSON: () => '' }))
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

const two = (n: number): string => String(n).padStart(2, '0')
/** Dãy KA-D2 bên trái có 4 kệ, mỗi kệ `tiers` tầng, `cells` ô. */
const store = (tiers: number, cells: number): BinLocationRecord[] =>
  [1, 2, 3, 4].flatMap((rack) =>
    Array.from({ length: tiers * cells }, (_, i) => ({
      binCode: `KA-D2-T${two(rack)}-T${two(Math.floor(i / cells) + 1)}-${String((i % cells) + 1)}`,
      quantityOnHandTotal: i % 2,
    })),
  ) as unknown as BinLocationRecord[]

const DESKTOP = { frame: 1126, height: 620, place: 789 } // màn 1366 x 768, còn lại cho khung kệ
const PHONE = 390
type Shown = { root: HTMLElement; place: HTMLElement; text: (selector: string) => string[] }
function show(tiers: number, cells: number, steps: PlaceStep[], screen: 'desktop' | 'phone', next: string | null = null): Shown {
  width = screen === 'phone' ? PHONE : DESKTOP.place
  const layout = pickLayout({ width: DESKTOP.frame, height: DESKTOP.height, rem: 16 }, { items: 3, trays: 2, tiers, plain: false, issues: 0, longItem: false, names: [20, 20, 20] })
  const { container } = render(
    <PickPlace binCode={steps[0]!.binCode} title="" quiet={false} unassigned={false} bins={store(tiers, cells)} steps={steps} next={next} faceHeight={screen === 'phone' ? null : layout.faceHeight} vi />,
  )
  return { root: container, place: container.querySelector<HTMLElement>('.pk-place')!, text: (selector) => [...container.querySelectorAll(selector)].map((node) => node.textContent) }
}
const at = (tier: number, cell: number, text = 'Lấy 30', state: PlaceStep['state'] = 'now', rack = 3): PlaceStep => ({ binCode: `KA-D2-T${two(rack)}-T${two(tier)}-${String(cell)}`, text, state })
const num = (node: Element | null | undefined, name: string): number => Number(node?.getAttribute(name))

describe('kệ lớn trên máy tính', () => {
  it.each([[9, 9, 9, 9], [9, 9, 1, 1], [8, 8, 8, 7], [6, 6, 5, 6], [9, 2, 7, 2]])('%i tầng, %i ô: đủ tầng, tô đúng ô, số lượng ở nhãn riêng', (tiers, cells, tier, cell) => {
    const { root, place, text } = show(tiers, cells, [at(tier, cell)], 'desktop')
    expect(place.dataset.beside).toBe('')
    expect(root.querySelectorAll('.pk-rackmap .pk-board')).toHaveLength(tiers)
    expect(text('.pk-tag')).toEqual(['Lấy 30'])
    expect(text('.pk-foot')).toHaveLength(cells)
    expect(text('.pk-foot[data-state="now"]')).toEqual([String(cell)])
    expect(text('.pk-rackmap .pk-shelf-text[data-here]')).toEqual([`T${two(tier)}`])
    // Chữ vừa trong nhãn, ô tô nằm trên đúng tầng (tầng 01 dưới cùng) và trong khung.
    const boards = [...root.querySelectorAll('.pk-rackmap .pk-board')].map((node) => num(node, 'y')).sort((a, b) => b - a)
    const mark = root.querySelector('.pk-mark rect')
    expect(num(mark, 'y') + num(mark, 'height')).toBeCloseTo(boards[tier - 1]!, 0)
    expect(num(root.querySelector('.pk-tag rect'), 'width')).toBeGreaterThan('Lấy 30'.length * 8)
    const [, , w] = root.querySelector('.pk-rackmap')!.getAttribute('viewBox')!.split(' ').map(Number)
    expect(num(mark, 'x') + num(mark, 'width')).toBeLessThan(w!)
  })

  it('ít tầng, 8 ô: còn chỗ thì chữ nằm ngay trong ô', () => {
    const { root, place, text } = show(2, 8, [at(2, 8)], 'desktop')
    expect(place.dataset.beside).toBeUndefined()
    expect(text('.pk-mark')).toEqual(['Lấy 30'])
    expect(num(root.querySelector('.pk-mark rect'), 'width')).toBeGreaterThan(46)
  })

  it('món ở nhiều ô: mỗi ô một nhãn, hai nhãn sát nhau không đè; ô ở kệ khác hiện ở hàng số kệ', () => {
    const same = show(9, 9, [at(5, 5, 'Lấy 2'), at(5, 7, 'Lấy 2', 'later')], 'desktop')
    expect(same.text('.pk-tag')).toEqual(['Ô 5, lấy 2', 'Ô 7, lấy 2'])
    const [first, second] = [...same.root.querySelectorAll('.pk-tag rect')]
    expect(num(second, 'y')).toBeGreaterThanOrEqual(num(first, 'y') + num(first, 'height'))
    expect(same.text('.pk-foot[data-state="later"]')).toEqual(['7'])
    cleanup()
    const other = show(9, 9, [at(9, 9, 'Lấy 2'), at(4, 2, 'Lấy 2', 'later', 1)], 'desktop')
    expect(other.text('.pk-tag')).toEqual(['Lấy 2'])
    expect(other.text('.pk-rackrow b[data-state="later"]')).toEqual(['01lấy 2'])
    expect(other.text('.pk-rackrow b[data-state="now"]')).toEqual(['03'])
  })

  it('câu Tiếp theo hiện đủ số ô', () => {
    const next = 'Tiếp theo: kệ 01, tầng 04, ô 2, lấy thêm 2 cái món này'
    expect(show(9, 9, [at(9, 9)], 'desktop', next).text('.pk-aisle-next')).toEqual([next])
  })
})

it('kệ nhỏ trên máy tính không đổi: kệ nằm dưới mã ô, đủ 4 kệ, chữ trong ô, viên chỉ dưới đúng kệ', () => {
  for (const [tiers, cells] of [[3, 2], [4, 3]] as const) {
    const { root, place, text } = show(tiers, cells, [at(1, 1, 'Lấy 3')], 'desktop')
    expect(place.dataset.beside).toBeUndefined()
    expect(root.querySelector('.pk-rackmap, .pk-tag, .pk-spot, .pk-rackrow')).toBeNull()
    expect(text('.pk-shelf > .pk-rack > .pk-shelf-text')).toEqual(['Kệ 01', 'Kệ 02', 'Kệ 03', 'Kệ 04'])
    expect(text('.pk-mark')).toEqual(['Lấy 3'])
    // 789 - 48 lề, trừ 40 nhãn tầng, 3 khe 12: mỗi kệ 166,25; kệ 03 giữa ở 40 + 2 x 178,25 + 83,125.
    expect(root.querySelector<HTMLElement>('.pk-aisle-here')!.style.left).toContain(`${String((40 + 2 * 178.25 + 83.125) / 16)}rem`)
    cleanup()
  }
})

describe('điện thoại 390', () => {
  it.each([[9, 9], [6, 6], [9, 2]])('%i tầng, %i ô: kệ rút gọn, ba dòng Tầng, Ô, Lấy bên cạnh', (tiers, cells) => {
    const { root, text } = show(tiers, cells, [at(tiers, cells)], 'phone')
    expect(text('.pk-spot span')).toEqual([`Tầng ${two(tiers)}`, `Ô ${String(cells)}`])
    expect(text('.pk-spot strong')).toEqual(['Lấy 30'])
    expect(text('.pk-tag')).toEqual([])
    expect(root.querySelectorAll('.pk-rackmap .pk-board')).toHaveLength(tiers)
    // Chiều cao kệ dành cho điện thoại, nếu cao hơn thì tên món rớt khỏi màn.
    expect(num(root.querySelector('.pk-rackmap'), 'height')).toBeLessThanOrEqual(160)
  })
  it('kệ nhỏ vẫn vẽ chữ trong ô', () => {
    const { root, text } = show(3, 2, [at(1, 1, 'Lấy 3')], 'phone')
    expect(root.querySelector('.pk-rackmap')).toBeNull()
    expect(text('.pk-mark')).toEqual(['Lấy 3'])
  })
})

it.each([[1126, 620, 16], [1615, 760, 20]])('khung %i x %i, chữ %i: kệ tới 9 tầng vẫn chừa đủ chỗ cho ô quét và nút', (w, height, rem) => {
  for (const tiers of [5, 6, 8, 9]) for (const trays of [1, 2, 5]) {
    const layout = pickLayout({ width: w, height, rem }, { items: 3, trays, tiers, plain: false, issues: 0, longItem: false, names: [20, 20, 20] })
    expect(layout.minHeight).toBeLessThanOrEqual(height / rem)
    // Kệ đứng cạnh mã ô: phần chữ không chiếm chiều cao, mỗi tầng còn ít nhất 1 rem.
    expect((8.7 + layout.faceHeight - 4.5) / tiers).toBeGreaterThanOrEqual(0.99)
    expect(layoutProps(layout)).toBeTruthy()
  }
})

describe('ô vừa lấy trên kệ lớn', () => {
  const run = (left = 0) => ({ id: 1, bin: 'KA-D2-T03-T06-5', next: 'KA-D2-T03-T02-2', text: 'Lấy 1', left, chain: false })
  const place = (steps: PlaceStep[], picked: ReturnType<typeof run> | null) => (
    <PickPlace binCode="KA-D2-T03-T06-5" title="" quiet={false} unassigned={false} bins={store(9, 9)} steps={steps} next={null} faceHeight={pickLayout({ width: DESKTOP.frame, height: DESKTOP.height, rem: 16 }, { items: 3, trays: 2, tiers: 9, plain: false, issues: 0, longItem: false, names: [20] }).faceHeight} run={picked} vi />
  )
  it.each([
    ['một ô, số một chữ số', [at(6, 5, 'Lấy 1')]],
    ['hai ô của cùng món', [at(6, 5, 'Lấy 2'), at(2, 2, 'Lấy 2', 'later')]],
  ])('%s: nhãn đổi sang Đã lấy mà kệ không xê ngang', (_name, steps) => {
    width = DESKTOP.place
    const { container, rerender } = render(place(steps, null))
    const frame = (): string => `${String(num(container.querySelector('.pk-post'), 'x'))} ${container.querySelector('.pk-rackmap')!.getAttribute('viewBox')!}`
    const before = frame()
    rerender(place([at(6, 5, 'Đã lấy', 'done')], run()))
    expect(container.querySelector('.pk-tag > text')?.textContent).toBe('Đã lấy')
    expect(frame()).toBe(before)
  })

  it('lấy một phần: mức hàng chỉ hạ tới phần còn lại, lấy hết thì hạ cả ô', () => {
    width = DESKTOP.place
    const { container, rerender } = render(place([at(6, 5, 'Đã lấy', 'done')], run(0.75)))
    const fall = (): number => {
      const level = container.querySelector<SVGElement>('.pk-motion:not(.pk-motion-tag) > svg')!
      return parseFloat(level.style.getPropertyValue('--fall')) / num(level, 'height')
    }
    expect(fall()).toBeCloseTo(0.25)
    rerender(place([at(6, 5, 'Đã lấy', 'done')], run(0)))
    expect(fall()).toBeCloseTo(1)
  })

  it('lấy dồn cùng ô: không chạy lại từ đầu', () => {
    width = DESKTOP.place
    const { container } = render(place([at(6, 5, 'Đã lấy', 'done')], { ...run(), chain: true }))
    expect(container.querySelector('.pk-motion')).toBeNull()
    expect(container.querySelector('.pk-mark')?.getAttribute('data-fresh')).toBe('chain')
  })
})
