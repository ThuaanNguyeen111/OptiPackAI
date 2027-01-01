// Khung kệ trang Lấy hàng, kệ tới 9 tầng, 9 ô: tô đúng ô, số lượng luôn đọc được, thu mở nhóm chờ thì kệ co giãn theo.
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PickPlace, type PlaceStep } from '../components/warehouse/pick/PickPlace'
import { QueueRail } from '../components/warehouse/pick/PickQueue'
import { pickLayout } from '../hooks/usePickLayout'
import type { BinLocationRecord } from '../types/warehouse-admin'

const size = { width: 0, height: 0, rail: 0 }
let resized: (() => void)[] = []
/** Trình duyệt giả không đo được gì nên tự trả bề ngang: khung kệ hẹp lại đúng bằng phần bảng nhóm chờ chiếm. */
const widthOf = (el: Element): number => (el.classList.contains('pk-rail') ? size.rail : size.width - size.rail)
beforeEach(() => {
  Object.assign(size, { width: 0, height: 0, rail: 0 })
  resized = []
  vi.stubGlobal('ResizeObserver', class { constructor(run: () => void) { resized.push(run) } observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return Math.round(widthOf(this)) })
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => size.height)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) { return { width: widthOf(this), height: size.height } as DOMRect })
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

const DESKTOP = { ...pickLayout(1126, { names: [20], longItem: false, plain: false }), box: 490, height: 330 } // màn 1366 x 768, nhóm chờ mở
const at = (tier: number, cell: number, text = 'Lấy 30', state: PlaceStep['state'] = 'now', rack = 3): PlaceStep => ({ binCode: `KA-D2-T${two(rack)}-T${two(tier)}-${String(cell)}`, text, short: text.replace(/\D+/g, ''), state })
type Opts = { phone?: boolean; next?: string | null; run?: { id: number; bin: string; next: string; text: string; left: number; chain: boolean } | null }
const view = (tiers: number, cells: number, steps: PlaceStep[], { phone, next = null, run = null }: Opts = {}) => (
  <PickPlace vi binCode={steps[0]!.binCode} title="" unassigned={false} bins={store(tiers, cells)} steps={steps} quiet={false} calm={false} next={next} done={false} run={run} wide={!phone} base={phone ? 390 : DESKTOP.placeBase} />
)
function show(tiers: number, cells: number, steps: PlaceStep[], opts: Opts = {}) {
  Object.assign(size, opts.phone ? { width: 358, height: 260 } : { width: DESKTOP.box, height: DESKTOP.height })
  const { container } = render(view(tiers, cells, steps, opts))
  return { root: container, text: (selector: string) => [...container.querySelectorAll(selector)].map((node) => node.textContent) }
}
const num = (node: Element | null | undefined, name: string): number => Number(node?.getAttribute(name))

describe('kệ trên máy tính', () => {
  it.each([[9, 9, 9, 9], [9, 9, 1, 1], [8, 8, 8, 7], [6, 6, 5, 6], [9, 2, 7, 2], [4, 3, 1, 1]])('%i tầng, %i ô: đủ tầng, tô đúng tầng %i ô %i, số lượng đọc được', (tiers, cells, tier, cell) => {
    const { root, text } = show(tiers, cells, [at(tier, cell)])
    const rack = root.querySelector('.pk-rack[data-here]')!
    // Mỗi tầng một ván, thêm ván nóc.
    expect(rack.querySelectorAll(':scope > g > .pk-board')).toHaveLength(tiers)
    expect(text('.pk-shelf-text[data-here]')[0]).toBe(`T${two(tier)}`)
    const marks = root.querySelectorAll('.pk-mark')
    expect(marks).toHaveLength(1)
    const cellBox = marks[0]!.querySelector('.pk-cell')
    expect(cellBox?.getAttribute('data-cell')).toBe(at(tier, cell).binCode)
    // Tầng 01 dưới cùng: đáy ô tô nằm trên đúng ván của tầng đó, ô nằm trong khung.
    const boards = [...rack.querySelectorAll(':scope > g > .pk-board')].map((node) => num(node, 'y')).sort((a, b) => b - a)
    expect(Math.abs(num(cellBox, 'y') + num(cellBox, 'height') - boards[tier - 1]!)).toBeLessThan(2.5)
    expect(num(cellBox, 'x')).toBeGreaterThan(40)
    expect(num(cellBox, 'x') + num(cellBox, 'width')).toBeLessThan(DESKTOP.box)
    // Chữ trên thùng hoặc nhãn dưới sàn, không bao giờ mất số.
    expect(`${text('.pk-mark text').join()} ${text('.pk-here').join()}`).toContain('30')
  })

  it('chữ trên thùng không bao giờ rộng hơn thùng', () => {
    for (const [tiers, cells] of [[1, 1], [2, 8], [4, 3], [5, 5], [9, 9]] as const) {
      const { root } = show(tiers, cells, [at(1, 1, 'Lấy 300')])
      const word = root.querySelector<SVGTextElement>('.pk-mark text')
      if (word) expect((word.textContent?.length ?? 0) * parseFloat(word.style.fontSize) * 0.58).toBeLessThanOrEqual(num(root.querySelector('.pk-mark .pk-c-front'), 'width') - 4)
      cleanup()
    }
  })

  it('món ở nhiều ô: ô cần tới và ô lấy sau phân biệt; ô ở kệ không vẽ được thì có ở hàng số kệ', () => {
    const same = show(9, 9, [at(5, 5, 'Lấy 2'), at(5, 7, 'Lấy 2', 'later')])
    expect([...same.root.querySelectorAll('.pk-mark')].map((mark) => mark.getAttribute('data-state'))).toEqual(['now', 'later'])
    cleanup()
    const other = show(9, 9, [at(9, 9, 'Lấy 2'), at(4, 2, 'Lấy 2', 'later', 1)])
    expect(other.text('.pk-rackrow b')).toEqual(['01', '02', '03', '04'])
    expect(other.text('.pk-rackrow b[data-state="later"]')).toEqual(['01'])
    expect(other.text('.pk-rackrow b[data-state="now"]')).toEqual(['03'])
  })

  it('câu Tiếp theo hiện đủ số ô', () => {
    const next = 'Tiếp theo: kệ 01, tầng 04, ô 2, lấy thêm 2 cái món này'
    expect(show(9, 9, [at(9, 9)], { next }).text('.pk-next')).toEqual([next])
  })
})

it.each([[9, 9], [6, 6], [9, 2], [3, 2]])('điện thoại 390, %i tầng, %i ô: có đủ tầng, ô và số cái bằng chữ', (tiers, cells) => {
  const { root, text } = show(tiers, cells, [at(tiers, cells)], { phone: true })
  expect(text('.pk-place-text span').join()).toContain(`ô ${String(cells)}`)
  expect(text('.pk-shelf-text[data-here]')[0]).toBe(`T${two(tiers)}`)
  expect(`${text('.pk-mark text').join()} ${text('.pk-here').join()}`).toContain('30')
  expect(num(root.querySelector('.pk-shelf'), 'width')).toBe(358)
})

describe('ô vừa lấy trên kệ lớn', () => {
  const run = (chain = false) => ({ id: 1, bin: 'KA-D2-T03-T06-5', next: 'KA-D2-T03-T02-2', text: 'Lấy 1', left: 0, chain })
  const frame = (root: Element): string => `${String(num(root.querySelector('.pk-post'), 'x'))} ${root.querySelector('.pk-shelf')!.getAttribute('viewBox')!}`
  it.each([
    ['một ô', [at(6, 5, 'Lấy 1')]],
    ['hai ô của cùng món', [at(6, 5, 'Lấy 2'), at(2, 2, 'Lấy 2', 'later')]],
  ])('%s: đổi sang đã lấy mà kệ không xê', (_name, steps) => {
    Object.assign(size, { width: DESKTOP.box, height: DESKTOP.height })
    const { container, rerender } = render(view(9, 9, steps))
    const before = frame(container)
    rerender(view(9, 9, [at(6, 5, 'Đã lấy 1, còn 2', 'done')], { run: run() }))
    expect(container.querySelector('.pk-mark[data-state="done"]')?.getAttribute('data-fresh')).toBe('picked')
    // Ô hẹp thì câu nằm ở nhãn dưới sàn, vẫn đủ cả câu.
    expect(container.querySelector('.pk-here')?.textContent).toBe('Đã lấy 1, còn 2')
    expect(frame(container)).toBe(before)
  })
  it('lấy dồn cùng ô: không chạy lại từ đầu; không có lượt vừa lấy thì đứng yên', () => {
    const chained = show(9, 9, [at(6, 5, 'Đã lấy', 'done')], { run: run(true) })
    expect(chained.root.querySelector('.pk-mark')?.getAttribute('data-fresh')).toBe('chain')
    expect(chained.root.querySelector('.pk-was')).toBeNull()
    cleanup()
    expect(show(9, 9, [at(6, 5, 'Đã lấy', 'done')]).root.querySelector('.pk-mark')?.hasAttribute('data-fresh')).toBe(false)
  })
})

describe('thu, mở nhóm chờ', () => {
  const steps = [at(1, 1, 'Lấy 3')]
  const page = (open: boolean) => (
    <div className="pk-body">
      <QueueRail open={open}>nhóm chờ</QueueRail>
      {view(4, 3, steps)}
    </div>
  )
  /** Bảng rộng `px`, rồi báo khung kệ vừa đổi cỡ, như trình duyệt làm ở mỗi khung hình. */
  const railAt = (px: number): void => {
    size.rail = px
    act(() => resized.forEach((run) => run()))
  }
  const drawn = (root: Element): number => num(root.querySelector('.pk-floor'), 'width')

  it('khung hình nào kệ cũng rộng đúng bằng chỗ còn lại; đổi chiều giữa chừng thì đi tiếp từ chỗ đang dừng', () => {
    Object.assign(size, { width: 738, height: DESKTOP.height, rail: 0 })
    const { container, rerender } = render(page(false))
    expect(drawn(container)).toBe(738)
    const racks = container.querySelectorAll('.pk-rack').length
    rerender(page(true))
    expect(drawn(container)).toBeCloseTo(738, 0) // mới bấm: chưa nhảy tới hình cuối
    for (const px of [40, 124]) {
      railAt(px)
      expect(drawn(container)).toBeCloseTo(738 - px, 0)
    }
    rerender(page(false))
    expect(drawn(container)).toBeCloseTo(614, 0)
    for (const px of [90, 20]) {
      railAt(px)
      expect(drawn(container)).toBeCloseTo(738 - px, 0)
    }
    railAt(0)
    expect(drawn(container)).toBe(738)
    expect(container.querySelectorAll('.pk-rack')).toHaveLength(racks)
    // Mở hẳn: hình cuối đúng cỡ, vẫn từng ấy kệ.
    rerender(page(true))
    railAt(248)
    expect(drawn(container)).toBe(490)
    expect(container.querySelector('.pk-shelf')?.getAttribute('viewBox')).toBe(`0 0 490 ${String(DESKTOP.height)}`)
    expect(container.querySelectorAll('.pk-rack')).toHaveLength(racks)
  })

  it('máy bật giảm chuyển động: bảng nhảy thẳng tới chỗ cuối, kệ vẽ đúng cỡ ngay', () => {
    Object.assign(size, { width: 738, height: DESKTOP.height, rail: 0 })
    const { container, rerender } = render(page(false))
    size.rail = 248
    rerender(page(true))
    railAt(248)
    expect(drawn(container)).toBe(490)
  })

  it('bảng đang thu thì không bấm, không tab vào được', () => {
    const { container, rerender } = render(page(false))
    expect(container.querySelector('.pk-rail')?.hasAttribute('inert')).toBe(true)
    rerender(page(true))
    expect(container.querySelector('.pk-rail')?.hasAttribute('inert')).toBe(false)
  })
})
