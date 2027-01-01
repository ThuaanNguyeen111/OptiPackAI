// Bố cục trang Lấy hàng: dải món phía trên, số kệ không đổi khi thu, mở nhóm chờ, khung chờ cùng chỗ với trang thật.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PickQueue, QueueToggle } from '../components/warehouse/pick/PickQueue'
import { PickWaiting } from '../components/warehouse/pick/PickWaiting'
import { PEEK, stopFit, stopStart } from '../components/warehouse/pick/use-stops'
import { shelfFit } from '../components/warehouse/pick/shelf-fit'
import { pickLayout } from '../hooks/usePickLayout'

afterEach(cleanup)

const names = (n: number): number[] => Array.from({ length: n }, () => 20)
// Khung của trang: máy chữ 20 px, màn 1920, 1610, 1366.
const FRAMES = [1584, 1680, 1370, 1126]
const group = { names: names(3), longItem: false, plain: false }

describe('chia khung', () => {
  it('khung hẹp giữ một cột như máy tính bảng', () => {
    expect(pickLayout(768, group)).toMatchObject({ wide: false, list: 'strip', placeBase: 768 })
    expect(pickLayout(768, { ...group, plain: true }).list).toBe('strip')
  })

  it.each(FRAMES)('khung %i: màn rộng, số kệ tính theo lúc nhóm chờ đang mở', (width) => {
    const layout = pickLayout(width, group)
    expect(layout).toMatchObject({ wide: true, list: 'strip', placeBase: width - 248 })
  })

  it('bao nhiêu món thì bố cục vẫn vậy, nhóm toàn mã ô kiểu cũ mới đưa danh sách xuống dưới', () => {
    for (const width of FRAMES) {
      for (const n of [1, 3, 10, 25]) expect(pickLayout(width, { ...group, names: names(n) })).toEqual(pickLayout(width, group))
      expect(pickLayout(width, { ...group, plain: true }).list).toBe('below')
    }
  })

  it('chừa chỗ theo tên dài nhất của nhóm, tối đa 3 dòng', () => {
    const height = (longest: number): number => pickLayout(1126, { ...group, names: [20, longest] }).itemHeight
    expect(height(20)).toBe(64)
    expect(height(90)).toBeGreaterThan(height(20))
    expect(height(400)).toBe(112)
    expect(pickLayout(1126, { ...group, longItem: true }).itemHeight).toBe(104)
  })

  it('số kệ vẽ luôn từ 1 tới 5, kệ nhiều ô thì vẽ ít kệ hơn', () => {
    for (const base of [320, 514, 788, 940]) for (const cells of [1, 2, 3, 9]) for (const racks of [1, 4, 12]) {
      const n = shelfFit(cells, racks, base)
      expect(n).toBeGreaterThanOrEqual(1)
      expect(n).toBeLessThanOrEqual(Math.min(5, racks))
      expect(n).toBeLessThanOrEqual(shelfFit(1, racks, base))
    }
  })
})

describe('dải món', () => {
  it('mép dải luôn trùng mép một món, món kế chỉ ló ra', () => {
    for (let width = 300; width <= 1700; width += 7) for (const count of [1, 3, 8, 12, 25]) {
      const { shown, stop } = stopFit(width, count)
      if (shown === count) expect(shown * stop).toBeLessThanOrEqual(width + 0.001)
      else {
        expect(shown * stop + PEEK).toBeCloseTo(width)
        if (shown > 1) expect(stop).toBeGreaterThanOrEqual(180)
      }
    }
  })

  it('món đang lấy luôn nằm trọn trong dải; đã thấy rồi thì dải đứng yên', () => {
    for (const shown of [1, 3, 6]) for (let start = 0; start <= 25 - shown; start++) for (let at = 0; at < 25; at++) {
      const next = stopStart(start, at, shown, 25)
      expect(at).toBeGreaterThanOrEqual(next)
      expect(at).toBeLessThan(next + shown)
      if (at >= start && at < start + shown) expect(next).toBe(start)
    }
  })
})

describe('Nhóm chờ lấy', () => {
  const rows = [
    { id: 'a', code: 'NG-1', platform: 'aurelle', orders: 1, express: true },
    { id: 'b', code: 'NG-2', platform: 'chophien', orders: 2, express: false },
  ]
  it('giữ đúng thứ tự, bấm thì mở đúng nhóm', () => {
    const onOpen = vi.fn()
    render(<PickQueue vi rows={rows} selectedId="a" onOpen={onOpen} />)
    const buttons = within(screen.getByRole('region', { name: 'Nhóm chờ lấy' })).getAllByRole('button')
    expect(buttons.map((button) => button.textContent)).toEqual(['NG-1AURELLE, 1 đơnHỏa tốc', 'NG-2Chợ Phiên, 2 đơn'])
    expect(buttons.map((button) => button.getAttribute('aria-current'))).toEqual(['true', null])
    fireEvent.click(buttons[1]!)
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('b')
  })
  it('hết nhóm thì nói rõ, có tiếng Anh', () => {
    render(<PickQueue vi={false} rows={[]} selectedId="" onOpen={() => {}} />)
    expect(screen.getByRole('region', { name: 'Groups waiting' }).textContent).toContain('No groups in this tab')
  })
  it('thu rồi thì nút còn ghi số nhóm và số hỏa tốc', () => {
    render(<QueueToggle vi rows={rows} open={false} onToggle={() => {}} />)
    const button = screen.getByRole('button', { name: 'Mở danh sách nhóm chờ lấy, 2 nhóm, 1 hỏa tốc' })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(button.textContent).toContain('1 hỏa tốc')
  })
})

describe('khung chờ', () => {
  const layout = pickLayout(1370, group)
  it('đang tải: khóa ô quét, không cho bấm', () => {
    render(<PickWaiting vi layout={layout} code="NG-1" items={3} trays={1} mapped error={null} onRetry={() => {}} />)
    expect(screen.getByRole('status').textContent).toContain('NG-1')
    expect(screen.getByRole('textbox')).toHaveProperty('disabled', true)
    expect(screen.getByRole('button', { name: 'Đang tải' })).toHaveProperty('disabled', true)
  })
  it('lỗi: báo trong khung, bấm Thử lại', () => {
    const onRetry = vi.fn()
    render(<PickWaiting vi layout={layout} code="NG-1" items={3} trays={1} mapped error="Mất mạng" onRetry={onRetry} />)
    expect(screen.getByText('Mất mạng')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})
