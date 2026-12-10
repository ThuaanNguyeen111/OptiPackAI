import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import gsap from 'gsap'
import { ArrowDown } from 'lucide-react'
import { autoScrollTo, handleLandingHashClick, landingScrollTop, scrollLandingSection } from '../../scroll-landing'
import { LandingAuthCta } from '../../LandingAuthCta'
import { ARRIVED_AT, CHAPTER_TIMES, createStory, STORY_LENGTH } from './story-timeline'
import { StoryScene } from './StoryScene'

/** Người xem là khách hàng. Hai đơn cùng shop, cùng người nhận thì hệ thống đóng chung thùng được. */
const CHAPTERS = [
  {
    step: 'Đặt hàng',
    title: 'Bạn đặt vài món. Rồi nhớ ra còn thiếu, lại đặt thêm.',
    body: 'Hai đơn, cùng một cửa hàng, cùng một địa chỉ.',
  },
  {
    step: 'Gom đơn',
    title: 'Hai đơn về chung một phiếu.',
    body: 'Hệ thống nhận ra cùng một người nhận nên gom lại. Kho chỉ phải đi lấy một lượt.',
  },
  {
    step: 'Lấy hàng',
    title: 'Trong kho, có người đi lấy từng món cho bạn.',
    body: 'Phiếu chỉ sẵn lối đi. Món nào cũng được quét, thiếu là biết ngay.',
  },
  {
    step: 'Đóng gói',
    title: 'Món nào cũng có sẵn chỗ trong thùng.',
    body: 'Cách xếp đã được tính trước. Người đóng gói chỉ việc làm theo từng bước.',
  },
  {
    step: 'Niêm phong',
    title: 'Cân, dán kín, lên nhãn.',
    body: 'Cân lệch thì giữ lại kiểm tra, chưa đi đâu cả.',
  },
  {
    step: 'Lên đường',
    title: 'Thùng hàng rời kho.',
    body: 'Đi tới đâu, bạn mở đơn ra là thấy.',
  },
  {
    step: 'Tới nơi',
    title: 'Và đây là cửa nhà bạn.',
    body: 'Hai lần đặt, một thùng, đủ món.',
  },
] as const

const anchorId = (chapter: number): string => (chapter === 1 ? 'process' : `chapter-${chapter}`)

/** Chuyến tự cuộn dừng ở cảnh thùng tới cửa nhà. */
const TOUR_END = ARRIVED_AT
/** 1 đơn vị kịch bản ≈ 44svh cuộn; 1,5 s mỗi đơn vị đủ đọc một chương (~31 s cả câu chuyện). */
const TOUR_MS_PER_UNIT = 1500

export function OrderStory(): ReactNode {
  const section = useRef<HTMLElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [current, setCurrent] = useState(0)
  const stopTour = useRef<(() => void) | null>(null)

  useEffect(() => () => stopTour.current?.(), [])

  /** "Đi theo một đơn hàng": tự cuộn hết các chặng. Tắt chuyển động thì chỉ nhảy tới chặng đầu. */
  function followOrder(event: MouseEvent<HTMLAnchorElement>): void {
    const end = landingScrollTop('story-end')
    if (end === null || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      handleLandingHashClick(event, '#process')
      return
    }
    event.preventDefault()
    stopTour.current?.()
    stopTour.current = autoScrollTo(end, TOUR_END * TOUR_MS_PER_UNIT)
  }

  useLayoutEffect(() => {
    const media = gsap.matchMedia()
    media.add(
      { reduce: '(prefers-reduced-motion: reduce)', full: '(prefers-reduced-motion: no-preference)' },
      (context) => createStory(section.current!, stage.current!, Boolean(context.conditions?.reduce), setCurrent),
    )
    return () => media.revert()
  }, [])

  return (
    <section id="top" ref={section} className="st" style={{ '--story': STORY_LENGTH } as CSSProperties}>
      {/* Mốc cuộn của từng chương, đặt đúng tỉ lệ trên chiều dài câu chuyện. */}
      {CHAPTERS.map((chapter, i) => (
        <span
          key={chapter.step}
          id={anchorId(i + 1)}
          className="st-anchor"
          style={{ '--at': CHAPTER_TIMES[i + 1]!.start / STORY_LENGTH } as CSSProperties}
        />
      ))}
      <span id="story-end" className="st-anchor" style={{ '--at': TOUR_END / STORY_LENGTH } as CSSProperties} />

      <div ref={stage} className="st-stage">
        <StoryScene />

        <div className="ed-wrap st-text">
          <div className="st-chapter" data-chapter={0}>
            <h1 className="ed-hero-title">
              <span>Đơn từ mọi sàn,</span> <span>đóng đúng thùng,</span> <span>giao đúng người.</span>
            </h1>
            <p className="st-body">
              OptiPackAI đưa đơn từ các sàn về một chỗ, chỉ đường lấy hàng trong kho, tính cách xếp
              thùng và tạo vận đơn.
            </p>
            <div className="st-action mt-7 flex flex-wrap items-center gap-x-6 gap-y-2">
              {/* Màn hẹp đã có nút đăng nhập trên đầu trang. */}
              <span className="hidden lg:inline-flex">
                <LandingAuthCta variant="hero" />
              </span>
              <a
                href="#process"
                onClick={followOrder}
                className="ed-link inline-flex min-h-11 items-center gap-1.5 text-base font-medium"
              >
                Đi theo một đơn hàng
                <ArrowDown className="h-4 w-4" strokeWidth={2} aria-hidden />
              </a>
            </div>
          </div>

          {CHAPTERS.map((chapter, i) => (
            <div key={chapter.step} className="st-chapter" data-chapter={i + 1}>
              <h2 className="st-title">{chapter.title}</h2>
              <p className="st-body">{chapter.body}</p>
              {i === 0 ? (
                <button type="button" className="st-action st-order" onClick={() => scrollLandingSection('#chapter-2')}>
                  Đặt hàng
                </button>
              ) : null}
            </div>
          ))}
        </div>

        <nav className="ed-wrap st-chapters" aria-label="Các chặng của đơn hàng">
          {CHAPTERS.map((chapter, i) => (
            <button
              key={chapter.step}
              type="button"
              aria-current={current === i + 1 ? 'step' : undefined}
              onClick={() => scrollLandingSection(`#${anchorId(i + 1)}`)}
            >
              <i className="st-fill" aria-hidden />
              <span>{chapter.step}</span>
            </button>
          ))}
        </nav>
      </div>
    </section>
  )
}
