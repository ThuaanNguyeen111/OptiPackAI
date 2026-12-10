import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { autoScrollTo } from '../components/landing/scroll-landing'

describe('Tự cuộn "Đi theo một đơn hàng"', () => {
  let scrollTo: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
    scrollTo = vi.fn()
    vi.stubGlobal('scrollTo', scrollTo)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  const lastTop = (): number => (scrollTo.mock.calls.at(-1)![0] as { top: number }).top

  it('cuộn đều tới đích rồi dừng', () => {
    autoScrollTo(1000, 1000)
    vi.advanceTimersByTime(500)
    expect(lastTop()).toBeGreaterThan(400)
    expect(lastTop()).toBeLessThan(600)
    vi.advanceTimersByTime(600)
    expect(lastTop()).toBe(1000)
    const calls = scrollTo.mock.calls.length
    vi.advanceTimersByTime(500)
    expect(scrollTo.mock.calls.length).toBe(calls)
  })

  it('người xem tự cuộn thì dừng ngay', () => {
    autoScrollTo(1000, 1000)
    vi.advanceTimersByTime(300)
    window.dispatchEvent(new Event('wheel'))
    const calls = scrollTo.mock.calls.length
    vi.advanceTimersByTime(1000)
    expect(scrollTo.mock.calls.length).toBe(calls)
    expect(lastTop()).toBeLessThan(1000)
  })
})
