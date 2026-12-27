import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrderPlot, OrderPlotLegend, type PlotUnit } from '../components/dashboard/OrderPlot'
import type { OrdersDay } from '../lib/dashboard-money'

const RECEIVED = [20, 36, 3, 2, 1, 0, 0]
const DELIVERED = [5, 18, 2, 2, 1, 0, 0]
const REVENUE = [4_315_000, 17_480_000, 1_936_000, 1_790_000, 1_110_000, 0, 0]
const day = (date: string, received: number, delivered: number, revenue: number): OrdersDay =>
  ({ date, ordersReceived: received, ordersDelivered: delivered, receivedVnd: revenue * 2, revenueNetVnd: revenue }) as OrdersDay
const week = RECEIVED.map((n, i) => day(`2026-12-${20 + i}`, n, DELIVERED[i] ?? 0, REVENUE[i] ?? 0))
const month = Array.from({ length: 30 }, (_, i) => day(new Date(Date.UTC(2026, 10, 27 + i)).toISOString().slice(0, 10), 9 + (i % 7), 8, 2_000_000 + i * 100_000))

// jsdom không có ResizeObserver và không đo được bề rộng: cho biểu đồ một bề rộng cố định.
function plot(days: OrdersDay[], props: { unit?: PlotUnit; selected?: number | null; at?: number; onSelect?: (i: number | null) => void; onOpen?: (i: number) => void } = {}) {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(props.at ?? 780)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(262)
  return render(
    <OrderPlot days={days} unit={props.unit} today="2026-12-26" selected={props.selected ?? null} hovered={null}
      onHover={() => undefined} onSelect={props.onSelect ?? (() => undefined)} onOpen={props.onOpen} vi label="Đơn theo ngày" />,
  ).container
}
const all = (root: Element, selector: string): Element[] => [...root.querySelectorAll(selector)]
const texts = (root: Element, selector: string): string[] => all(root, selector).map((e) => e.textContent ?? '')
/** Đỉnh cột, đọc từ đường vẽ "M x đáy V đỉnh+bo q…". */
const height = (bar: Element | undefined): number => {
  const [, base, top, round] = /M[\d.]+ ([\d.]+)V([\d.]+)q0 -?([\d.]+)/.exec(bar?.getAttribute('d') ?? '') ?? []
  return Number(base) - Number(top) + Number(round)
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Biểu đồ đơn theo ngày: cột Doanh thu đã giao', () => {
  it('Số đơn: mỗi ngày 3 cột, ngày bằng 0 không vẽ cột nhưng vẫn ghi 0', () => {
    const root = plot(week)
    for (const key of ['received', 'delivered', 'revenue']) {
      expect(all(root, `.ov-bar[data-series="${key}"]`)).toHaveLength(5)
      expect(all(root, `.ov-value[data-series="${key}"]`)).toHaveLength(7)
    }
    expect(texts(root, '.ov-value[data-series="revenue"]')).toEqual(['4,3 tr', '17,5 tr', '1,9 tr', '1,8 tr', '1,1 tr', '0', '0'])
  })

  it('hai trục từ 0, số vạch bằng nhau, chung vạch ngang và ghi đơn vị', () => {
    const root = plot(week)
    const money = texts(root, '.ov-axis-money text')
    expect(money).toEqual(['triệu ₫', '0', '5', '10', '15', '20'])
    const orders = all(root, 'svg > text').filter((e) => e.getAttribute('text-anchor') === 'end').map((e) => e.textContent)
    expect(orders).toEqual(['đơn', '0', '10', '20', '30', '40'])
    expect(all(root, '.ov-rule, .ov-zero')).toHaveLength(5)
  })

  it('cột tiền cao đúng theo trục tiền, không theo trục đơn', () => {
    const root = plot(week)
    const orders = height(all(root, '.ov-bar[data-series="received"]')[1])
    const money = height(all(root, '.ov-bar[data-series="revenue"]')[1])
    expect(money / orders).toBeCloseTo(17.48 / 20 / (36 / 40), 1)
  })

  it('Số tiền: vẫn so đặt hàng với đã giao, không có cột đơn', () => {
    const root = plot(week, { unit: 'money' })
    expect(all(root, '.ov-bar[data-series="placed"]')).toHaveLength(5)
    expect(all(root, '.ov-bar[data-series="revenue"]')).toHaveLength(5)
    expect(all(root, '.ov-bar[data-series="received"], .ov-bar[data-series="delivered"]')).toHaveLength(0)
  })

  it('màn hẹp chỉ ghi số tiền ở ngày đang chọn', () => {
    expect(all(plot(week, { at: 328 }), '.ov-value[data-series="revenue"]')).toHaveLength(0)
    cleanup()
    expect(texts(plot(week, { at: 328, selected: 1 }), '.ov-value[data-series="revenue"]')).toEqual(['17,5 tr'])
  })

  it('30 ngày trên điện thoại tách tiền xuống khung dưới, màn rộng thì không', () => {
    const phone = plot(month, { at: 328 })
    expect(phone.querySelector('.ov-plot')?.hasAttribute('data-split')).toBe(true)
    expect(all(phone, '.ov-bar[data-series="revenue"]')).toHaveLength(30)
    expect(all(phone, '.ov-zero')).toHaveLength(2)
    cleanup()
    expect(plot(month, { at: 780 }).querySelector('.ov-plot')?.hasAttribute('data-split')).toBe(false)
  })

  it('một ngày cao vượt hẳn: ngày nhỏ vẫn còn thấy cột', () => {
    const root = plot(week.map((d, i) => (i === 1 ? day(d.date, 900, 700, 900_000_000) : d)))
    all(root, '.ov-bar').forEach((bar) => expect(height(bar)).toBeGreaterThan(1))
  })

  it('trình đọc màn hình nghe được doanh thu của ngày', () => {
    plot(week, { selected: 1, onOpen: () => undefined })
    expect(screen.getByRole('slider').getAttribute('aria-valuetext')).toMatch(/Đơn tiếp nhận 36\. Đơn đã giao 18\. Doanh thu đã giao 17\.480\.000.₫\. Nhấn Enter/)
  })

  it('giữ nhãn cao nhất, Hôm nay và các phím', () => {
    const onSelect = vi.fn()
    const onOpen = vi.fn()
    const root = plot(week, { selected: 1, onSelect, onOpen })
    expect(texts(root, '.ov-peak')).toEqual(['Nhận cao nhất'])
    expect(screen.getByText('Hôm nay')).toBeTruthy()
    const slider = screen.getByRole('slider')
    for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End', 'Escape']) fireEvent.keyDown(slider, { key })
    expect(onSelect.mock.calls.map(([i]) => i as number | null)).toEqual([2, 0, 0, 6, null])
    fireEvent.keyDown(slider, { key: 'Enter' })
    expect(onOpen).toHaveBeenCalledWith(1)
  })

  it('ngày trống trên màn hẹp chỉ ghi một số 0, không thành "00"', () => {
    const root = plot(week, { at: 328 })
    expect(texts(root, '.ov-value').filter((text) => text === '0')).toHaveLength(2)
    expect(all(root, '.ov-value[data-series="delivered"]')).toHaveLength(5)
  })

  it('số nằm sát trên cột của nó, phải nâng cao thì có nét nối xuống cột', () => {
    const root = plot(week, { at: 328 })
    const top = (key: string, i: number): number => Number(/V([\d.]+)q0/.exec(all(root, `.ov-bar[data-series="${key}"]`)[i]?.getAttribute('d') ?? '')?.[1])
    const label = all(root, '.ov-value[data-series="delivered"]')[1]
    expect(label?.textContent).toBe('18')
    const gap = top('delivered', 1) - Number(label?.getAttribute('y'))
    expect(gap < 20 || all(root, '.ov-leader[data-series="delivered"]').length > 0).toBe(true)
  })

  it('117 ngày trên điện thoại: chữ ngày không đè lên nhau', () => {
    const long = Array.from({ length: 117 }, (_, i) => day(new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10), 5, 4, 1_000_000))
    const x = all(plot(long, { at: 328 }), 'svg > text[text-anchor="middle"]').map((e) => Number(e.getAttribute('x')))
    x.slice(1).forEach((at, i) => expect(at - (x[i] ?? 0)).toBeGreaterThan(38))
  })

  it('tiền từ một tỷ thì ghi theo tỷ', () => {
    const root = plot(week.map((d) => ({ ...d, revenueNetVnd: d.revenueNetVnd * 1000, receivedVnd: d.receivedVnd * 1000 })))
    expect(texts(root, '.ov-axis-money text')).toEqual(['tỷ ₫', '0', '5', '10', '15', '20'])
    expect(texts(root, '.ov-value[data-series="revenue"]')[1]).toBe('17,5 tỷ')
  })

  it('chú thích giữ hai số trung bình ở cả hai chế độ', () => {
    const { container, rerender } = render(<OrderPlotLegend days={week} unit="orders" vi />)
    expect(texts(container, 'li')).toEqual(['Đơn tiếp nhậnTB 8,9 mỗi ngày', 'Đơn đã giaoTB 4 mỗi ngày', 'Doanh thu đã giao'])
    rerender(<OrderPlotLegend days={week} unit="money" vi />)
    expect(texts(container, 'li')).toEqual(['Doanh thu đặt hàngTB 7,6 tr mỗi ngày', 'Doanh thu đã giaoTB 3,8 tr mỗi ngày'])
  })
})
