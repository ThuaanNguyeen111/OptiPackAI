import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('../context/use-auth', () => ({ useAuth: () => ({ session: null, ready: true }) }))

describe('Câu chuyện đơn hàng ở trang chủ', () => {
  let story: typeof import('../components/landing/editorial/story/OrderStory')
  let timeline: typeof import('../components/landing/editorial/story/story-timeline')

  // Nạp GSAP và hình vẽ ở đây để máy chậm không ăn vào hạn 5 giây của từng test.
  beforeAll(async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('no-preference'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    }))
    story = await import('../components/landing/editorial/story/OrderStory')
    timeline = await import('../components/landing/editorial/story/story-timeline')
  }, 60_000)
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })
  afterAll(() => {
    vi.unstubAllGlobals()
  })

  it('mọi vật trong kịch bản đều có trong hình vẽ', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { OrderStory } = story
    render(
      <MemoryRouter>
        <OrderStory />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('đóng đúng thùng')
    // GSAP báo "target not found" khi đổi tên lớp ở hình vẽ mà quên kịch bản.
    expect(warn.mock.calls.map((call) => call.join(' '))).toEqual([])
  })

  it('tìm đúng chương theo thời điểm cuộn', () => {
    const { CHAPTER_TIMES, chapterAt } = timeline
    expect(chapterAt(0)).toBe(0)
    CHAPTER_TIMES.forEach(({ start, still }, i) => {
      expect(chapterAt(start)).toBe(i)
      expect(chapterAt(still)).toBe(i)
    })
  })
})
