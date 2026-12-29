// Bố cục màn rộng của trang Lấy hàng: không tràn khung, danh sách luôn bên trái, mã vạch luôn đủ bề ngang.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PickQueue } from '../components/warehouse/pick/PickQueue'
import { PickWaiting } from '../components/warehouse/pick/PickWaiting'
import { layoutProps, pickLayout, type PickLayoutInput } from '../hooks/usePickLayout'

afterEach(cleanup)

const names = (n: number): number[] => Array.from({ length: n }, () => 20)
const group = (over: Partial<PickLayoutInput> = {}): PickLayoutInput => ({ items: 3, trays: 1, tiers: 4, plain: false, issues: 0, longItem: false, names: names(over.items ?? 3), ...over })
// Khung của trang trên màn 1920, 1610, 1366 và máy đặt chữ 20 px.
const FRAMES = [
  { width: 1680, height: 830, rem: 16 },
  { width: 1370, height: 830, rem: 16 },
  { width: 1126, height: 620, rem: 16 },
  { width: 1615, height: 760, rem: 20 },
]

describe('chia khung', () => {
  it('khung hẹp giữ một cột như máy tính bảng', () => {
    const layout = pickLayout({ width: 768, height: 900, rem: 16 }, group())
    expect(layout.wide).toBe(false)
    expect(layout.queue).toBe(false)
    expect(layoutProps(layout)).toEqual({ 'data-frame': '' })
  })

  it.each(FRAMES)('khung $width x $height, chữ $rem: phần món, mã vạch, ô quét, nút nằm trọn trong khung', (frame) => {
    for (const trays of [1, 2, 5, 8]) for (const tiers of [2, 4]) for (const items of [1, 3, 10, 25]) {
      const layout = pickLayout(frame, group({ trays, tiers, items }))
      const used = 8.7 + layout.faceHeight + layout.itemHeight + 4 + 2.125 + 6.625 + layout.gap * 4
      expect(used).toBeLessThanOrEqual(frame.height / frame.rem + 0.01)
      expect(layout.gap).toBeGreaterThanOrEqual(0.75)
      expect(layout.gap).toBeLessThanOrEqual(2.25)
      expect(layout.faceHeight).toBeLessThanOrEqual(13)
      expect(frame.width / frame.rem - layout.listWidth).toBeGreaterThanOrEqual(36.75)
    }
  })

  it('đổi sang món mã ô kiểu cũ trong cùng nhóm: khoảng cách và bề ngang danh sách không đổi', () => {
    for (const frame of FRAMES) {
      const shelf = pickLayout(frame, group({ trays: 2 }))
      const plain = pickLayout(frame, group({ trays: 2, plain: true }))
      expect(plain.mapped).toBe(false)
      expect([plain.gap, plain.listWidth, plain.work === 'cols']).toEqual([shelf.gap, shelf.listWidth, shelf.work === 'cols'])
    }
  })

  it.each(FRAMES)('khung $width x $height, chữ $rem: lấy đủ thì giữ khoảng cách và danh sách, khay và món vẫn đủ chỗ', (frame) => {
    for (const [trays, items] of [[1, 3], [2, 4], [5, 10], [8, 25]] as const) for (const plain of [false, true]) {
      const input = group({ trays, items, plain, tiers: plain ? 0 : 4 })
      const picking = pickLayout(frame, input)
      const done = pickLayout(frame, { ...input, done: true })
      expect(done.work).toBe('done')
      expect([done.gap, done.listWidth, done.mapped]).toEqual([picking.gap, picking.listWidth, picking.mapped])
      const top = done.mapped ? 8.7 + done.faceHeight : 9.125
      const trayRows = Math.ceil(trays / done.trayCols) * (done.trayHeight + 0.375) + 2.125
      expect(top + trayRows + 4.25 + 2.125 + 3 + done.gap * 3).toBeLessThanOrEqual(frame.height / frame.rem + 0.01)
    }
  })

  it('không quét được thì chỉ chừa chỗ cho tên món đang xem', () => {
    const frame = { width: 1126, height: 568, rem: 16 }
    const long = group({ trays: 5, items: 10, names: [...names(9), 90] })
    expect(pickLayout(frame, long).minHeight).toBeGreaterThan(35.5)
    expect(pickLayout(frame, { ...long, viewing: 20 }).minHeight).toBeLessThanOrEqual(35.5)
  })

  it('nhiều món hết chỗ thì cất danh sách nhóm chờ', () => {
    expect(pickLayout(FRAMES[1]!, group({ items: 3 })).queue).toBe(true)
    expect(pickLayout(FRAMES[1]!, group({ items: 25 })).queue).toBe(false)
  })
})

describe('Nhóm chờ lấy', () => {
  const rows = [
    { id: 'a', code: 'NG-1', platform: 'aurelle', orders: 1, express: true },
    { id: 'b', code: 'NG-2', platform: 'chophien', orders: 2, express: false },
  ]
  it('giữ đúng thứ tự, bấm thì mở đúng nhóm', () => {
    const onOpen = vi.fn()
    render(<PickQueue vi rows={rows} onOpen={onOpen} />)
    const buttons = within(screen.getByRole('region', { name: 'Nhóm chờ lấy' })).getAllByRole('button')
    expect(buttons.map((button) => button.textContent)).toEqual(['NG-1Hỏa tốcAURELLE, 1 đơn', 'NG-2Chợ Phiên, 2 đơn'])
    fireEvent.click(buttons[1]!)
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('b')
  })
  it('hết nhóm thì nói rõ, có tiếng Anh', () => {
    render(<PickQueue vi={false} rows={[]} onOpen={() => {}} />)
    expect(screen.getByRole('region', { name: 'Groups waiting' }).textContent).toContain('No other groups in this tab')
  })
})

describe('khung chờ', () => {
  const layout = pickLayout(FRAMES[1]!, group())
  it('đang tải: khóa ô quét, không cho bấm', () => {
    render(<PickWaiting vi layout={layout} code="NG-1" items={3} trays={1} error={null} onRetry={() => {}} />)
    expect(screen.getByRole('status').textContent).toContain('NG-1')
    expect(screen.getByRole('textbox')).toHaveProperty('disabled', true)
    expect(screen.getByRole('button', { name: 'Đang tải' })).toHaveProperty('disabled', true)
  })
  it('lỗi: báo trong khung, bấm Thử lại', () => {
    const onRetry = vi.fn()
    render(<PickWaiting vi layout={layout} code="NG-1" items={3} trays={1} error="Mất mạng" onRetry={onRetry} />)
    expect(screen.getByText('Mất mạng')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})
