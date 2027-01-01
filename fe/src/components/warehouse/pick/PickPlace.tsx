import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { buildShelfFace, parseBinPlace, placeDetail, placeTitle, racksAround, sameFace, type BinPlace, type ShelfRack } from '../../../lib/shelf-map'
import type { BinLocationRecord } from '../../../types/warehouse-admin'
import type { PickedRun } from './PickMotion'
import { railTravel } from './pick-rail'
import { shelfTween, shoot, type ShelfTween } from './shelf-tween'
import { shelfFit } from './shelf-fit'
import { ShelfMap, type ShelfMark } from './ShelfMap'

export type PlaceStep = { binCode: string; text: string; short: string; state: ShelfMark['state'] }

/** Lối đi nhìn từ trên: bên đậm là bên cần tới. */
function SideIcon({ side }: { side: 'T' | 'P' }) {
  const left = side === 'T'
  return (
    <svg className="pk-side" width="60" height="32" viewBox="0 0 72 38" aria-hidden>
      <rect x="1" y="1" width="14" height="36" rx="2" data-here={left || undefined} />
      <rect x="57" y="1" width="14" height="36" rx="2" data-here={!left || undefined} />
      <path d={left ? 'M36 35V24q0-6-6-6h-9M26 12l-6 6 6 6' : 'M36 35V24q0-6 6-6h9M46 12l6 6-6 6'} />
    </svg>
  )
}

/**
 * Cỡ của khung kệ. Nhóm chờ đang thu, mở thì React chỉ vẽ một lần, ở cỡ cuối; các khung hình giữa do `shelfTween`
 * chạy theo bề ngang thật đo được, nên kệ luôn khớp mép bảng và đổi chiều giữa chừng vẫn đi tiếp từ chỗ đang dừng.
 */
function useBox(): [React.RefObject<HTMLDivElement | null>, { width: number; height: number }] {
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ width: 0, height: 0 })
  const tween = useRef<ShelfTween | null>(null)
  const ready = useRef<{ shot: ReturnType<typeof shoot>; from: number } | null>(null)
  useLayoutEffect(() => {
    const start = ready.current
    const svg = ref.current?.querySelector('svg')
    ready.current = null
    if (!start || !svg || !ref.current) return
    tween.current = shelfTween(svg, start.shot, start.from, box.width)
    tween.current.at(ref.current.getBoundingClientRect().width)
  }, [box])
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const settle = (): void => setBox((prev) => (prev.width === el.clientWidth && prev.height === el.clientHeight ? prev : { width: el.clientWidth, height: el.clientHeight }))
    const resize = (): void => {
      const width = el.getBoundingClientRect().width
      const run = tween.current
      if (ready.current) return
      // Khung kệ vừa dựng đúng lúc bảng đang chạy thì chưa có hình đầu: vẽ lại ngay trong khung hình này cho khớp mép.
      if (!run) return flushSync(settle)
      run.at(width)
      const left = Math.abs(railTravel(el))
      if (left > 0.5) return
      run.done()
      tween.current = null
      flushSync(settle)
    }
    settle()
    const body = el.closest('.pk-body')
    /** Thu, mở bắt đầu. Đang chạy dở mà đổi chiều thì cặp hình đầu, cuối đang có vẫn dùng được. */
    const begin = (): void => {
      const svg = el.querySelector('svg')
      const width = el.getBoundingClientRect().width
      const to = Math.round(width + railTravel(el))
      if (!svg || tween.current || Math.abs(to - width) < 1) return
      ready.current = { shot: shoot(svg), from: width }
      setBox({ width: to, height: el.clientHeight })
    }
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    body?.addEventListener('pk-rail', begin)
    return () => {
      observer.disconnect()
      body?.removeEventListener('pk-rail', begin)
    }
  }, [])
  return [ref, box]
}

/**
 * Nơi phải tới: mã ô, đường đi bên trái; mặt kệ có ô sáng lên bên phải. Mã ô kiểu cũ, chưa gán ô hoặc
 * không tải được danh sách ô thì chỉ còn mã ô, vẫn lấy hàng bình thường.
 */
export function PickPlace({ vi, binCode, title, unassigned, steps, bins, quiet, calm, next, done, run = null, wide, base }: {
  run?: PickedRun | null
  vi: boolean
  binCode: string
  title: string
  unassigned: boolean
  steps: readonly PlaceStep[]
  bins: readonly BinLocationRecord[]
  /** Quét đúng rồi: mã ô lùi lại cho số lượng và khay nổi lên. */
  quiet: boolean
  calm: boolean
  next: string | null
  /** Đã lấy xong cả nhóm: kệ chỉ còn để xem lại các ô đã lấy. */
  done: boolean
  wide: boolean
  /** Bề ngang của cả khối lúc nhóm chờ đang mở. */
  base: number
}) {
  const [box, size] = useBox()
  const place = useMemo(() => parseBinPlace(binCode), [binCode])
  const face = useMemo(() => (place && !unassigned ? buildShelfFace(bins, place) : null), [bins, place, unassigned])
  const marks = useMemo(
    () =>
      steps.flatMap((step): ShelfMark[] => {
        const at = parseBinPlace(step.binCode)
        return at && place && sameFace(at, place) ? [{ rack: at.rack, tier: at.tier, cell: at.cell, bin: step.binCode, text: step.text, short: step.short, state: step.state }] : []
      }),
    [steps, place],
  )
  const head = wide ? (base >= 1040 ? 396 : 364) : 0
  const racks = face && place ? racksAround(face.racks, place.rack, shelfFit(Math.max(...face.racks.map((rack) => rack.cells), 1), face.racks.length, base - head - (wide ? 24 : 32))) : []
  const main = marks.find((mark) => mark.state !== 'later')
  const pill = done || !main ? '' : main.state === 'done' ? main.text : face && (size.width - 60) / Math.max(1, racks.length) / Math.max(1, racks[0]?.cells ?? 1) < 74 ? `${main.text} ${vi ? 'ở đây' : 'here'}` : vi ? 'Bạn lấy ở đây' : 'Pick here'
  // Mặt kệ vừa đổi vì mới lấy xong: trượt vào từ phía phải đi. Mở trang, chọn tay thì không.
  const view = place ? `${place.zone}${String(place.aisle)}${place.side}|${String(racks[0]?.rack ?? 0)}` : ''
  const last = useRef({ view, rack: place?.rack ?? 0, run: 0 })
  const shelf = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const was = last.current
    const since = performance.now() - was.run
    if (run) was.run = performance.now()
    if (was.view === view) return
    last.current = { view, rack: place?.rack ?? 0, run: was.run }
    if (run || since > 1200 || was.run === 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const from = (place?.rack ?? 0) < was.rack && view.split('|')[0] === was.view.split('|')[0] ? -36 : 36
    const a = shelf.current?.animate?.([{ transform: `translateX(${String(from)}px)`, opacity: 0.25 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(.16,1,.3,1)' })
    if (a) a.id = 'pk-slide'
  }, [view, run, place])

  const doneBins = done ? steps.filter((step) => step.state === 'done') : []
  const min = face ? 62 + 14 + face.tiers * (face.tiers > 5 ? 20 : 26) : 0
  return (
    <section className="pk-place" data-mapped={face ? '' : undefined} data-done={done || undefined} aria-label={done ? (vi ? 'Các ô đã lấy' : 'Picked bins') : vi ? 'Ô cần tới' : 'Bin to go to'}>
      <header>
        {done ? (
          <div className="pk-did-list">
            <p className="pk-place-text">
              <b>{vi ? 'Các ô đã lấy' : 'Picked bins'}</b>
            </p>
            <ul>
              {doneBins.map((step) => (
                <li key={step.binCode}>{step.binCode}</li>
              ))}
            </ul>
          </div>
        ) : (
          <>
            <p className="pk-code" data-quiet={quiet || undefined} data-warn={unassigned || undefined}>
              {binCode}
            </p>
            {place ? (
              <p className="pk-place-text">
                <b>{placeTitle(place, vi)}</b>
                <span>{placeDetail(place, vi)}</span>
              </p>
            ) : title ? (
              <p className="pk-place-text">
                <b>{title}</b>
              </p>
            ) : null}
            {place ? (
              <p className="pk-place-side">
                <SideIcon side={place.side} />
                <span>{place.side === 'T' ? (vi ? 'Bên trái lối đi' : 'Left side') : vi ? 'Bên phải lối đi' : 'Right side'}</span>
              </p>
            ) : null}
            {face && place && face.racks.length > racks.length ? <RackRow racks={racksAround(face.racks, place.rack, 7)} place={place} marks={marks} vi={vi} /> : null}
            {next ? (
              <p key={run ? run.id : 'rest'} className="pk-next" data-lead={run && !run.chain && run.next && run.next !== run.bin ? '' : undefined}>
                {next}
              </p>
            ) : null}
          </>
        )}
      </header>
      {face ? (
        <div ref={box} className="pk-shelf-box" style={{ minHeight: min }}>
          <div ref={shelf} className="pk-shelf-slide">
            {size.width > 0 ? (
              <ShelfMap face={place ? `${place.zone}-${String(place.aisle)}-${place.side}` : ''} racks={racks} tiers={face.tiers} marks={marks} size={size} label={place ? `${placeTitle(place, vi)}. ${placeDetail(place, vi)}` : ''} pill={pill} vi={vi} calm={calm} run={run} />
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  )
}

/** Dãy dài hơn số kệ vẽ được: kệ cần tới là kệ thứ mấy. */
function RackRow({ racks, place, marks, vi }: { racks: readonly ShelfRack[]; place: BinPlace; marks: readonly ShelfMark[]; vi: boolean }) {
  return (
    <p className="pk-rackrow">
      <span>{vi ? 'Kệ' : 'Rack'}</span>
      {racks.map(({ rack }) => (
        <b key={rack} data-state={rack === place.rack ? 'now' : marks.some((mark) => mark.rack === rack) ? 'later' : undefined}>
          {String(rack).padStart(2, '0')}
        </b>
      ))}
    </p>
  )
}
