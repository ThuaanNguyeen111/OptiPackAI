import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../context/use-auth', () => ({ useAuth: () => ({ session: null, ready: true }) }))

describe('Câu chuyện đơn hàng ở trang chủ', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('no-preference'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    }))
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('mọi vật trong kịch bản đều có trong hình vẽ', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { OrderStory } = await import('../components/landing/editorial/story/OrderStory')
    render(
      <MemoryRouter>
        <OrderStory />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('đóng đúng thùng')
    // GSAP báo "target not found" khi đổi tên lớp ở hình vẽ mà quên kịch bản.
    expect(warn.mock.calls.map((call) => call.join(' '))).toEqual([])
  })

  it('tìm đúng chương theo thời điểm cuộn', async () => {
    const { CHAPTER_TIMES, chapterAt } = await import('../components/landing/editorial/story/story-timeline')
    expect(chapterAt(0)).toBe(0)
    CHAPTER_TIMES.forEach(({ start, still }, i) => {
      expect(chapterAt(start)).toBe(i)
      expect(chapterAt(still)).toBe(i)
    })
  })
})
