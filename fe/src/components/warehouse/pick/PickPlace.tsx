import { useMemo, useRef } from 'react'
import { CircleCheck } from 'lucide-react'
import { useElementWidth } from '../../../hooks/useElementWidth'
import { buildShelfFace, parseBinPlace, placeDetail, placeTitle, racksAround, sameFace, type BinPlace } from '../../../lib/shelf-map'
import type { BinLocationRecord } from '../../../types/warehouse-admin'
import { ShelfMap, type ShelfLayout, type ShelfMark } from './ShelfMap'

export type PlaceStep = { binCode: string; text: string; state: ShelfMark['state'] }

const SHELF_LEFT = 40
const RACK_GAP = 12
const FOOT = 26
/** Ô hẹp hơn mức này thì chữ "Lấy 3" không vừa. */
const MIN_CELL = 46

function rowHeightFor(tiers: number, single: boolean): number {
  if (single) return tiers <= 4 ? 30 : 26
  if (tiers <= 4) return 26
  return tiers === 5 ? 23 : 19
}

/** Lối đi nhìn từ trên: bên đậm là bên cần tới. */
function SideIcon({ side }: { side: 'T' | 'P' }) {
  const left = side === 'T'
  return (
    <svg className="pk-side" width="72" height="38" viewBox="0 0 72 38" aria-hidden>
      <rect x="1" y="1" width="14" height="36" rx="2" data-here={left || undefined} />
      <rect x="57" y="1" width="14" height="36" rx="2" data-here={!left || undefined} />
      <path d={left ? 'M36 35V24q0-6-6-6h-9M26 12l-6 6 6 6' : 'M36 35V24q0-6 6-6h9M46 12l6 6-6 6'} />
    </svg>
  )
}

/**
 * Nơi phải tới: mã ô lớn, câu chỉ đường và mặt kệ có ô sáng lên. Mã ô kiểu cũ, chưa gán ô hoặc
 * không tải được danh sách ô thì chỉ còn mã ô, vẫn lấy hàng bình thường.
 */
export function PickPlace({
  vi,
  binCode,
  title,
  unassigned,
  steps,
  bins,
  quiet,
  next,
  faceHeight,
  done,
}: {
  vi: boolean
  binCode: string
  /** Câu thay cho câu chỉ đường khi mã ô không đọc ra vị trí. */
  title: string
  unassigned: boolean
  steps: readonly PlaceStep[]
  bins: readonly BinLocationRecord[]
  /** Quét đúng rồi: mã ô lùi lại cho số lượng và khay nổi lên. */
  quiet: boolean
  next: string | null
  /** Chiều cao mặt kệ (rem) do bố cục chia sẵn, bằng nhau cho mọi ô để phần dưới không nhích. `null`: khung hẹp, cao theo số tầng. */
  faceHeight: number | null
  /** Đã lấy xong cả nhóm: câu này đứng vào chỗ mã ô, kệ chỉ còn để xem lại các ô đã lấy. */
  done?: { title: string; text: string }
}) {
  const box = useRef<HTMLDivElement>(null)
  const rem = (typeof window === 'undefined' ? 16 : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16
  const width = (useElementWidth(box) ?? 1078 * rem) / rem
  const place = useMemo(() => parseBinPlace(binCode), [binCode])
  const face = useMemo(() => (place && !unassigned ? buildShelfFace(bins, place) : null), [bins, place, unassigned])

  let map: { layout: ShelfLayout; racks: ReturnType<typeof racksAround>; marks: ShelfMark[]; center: number } | null = null
  if (face && place) {
    const cells = Math.max(...face.racks.map((rack) => rack.cells), 1)
    const fit = Math.floor((width - SHELF_LEFT + RACK_GAP) / (cells * MIN_CELL + 6 + RACK_GAP))
    const racks = racksAround(face.racks, place.rack, fit)
    const single = racks.length === 1
    const rowHeight = faceHeight !== null ? (faceHeight * 16) / face.tiers : width < 600 && !single ? 20 : rowHeightFor(face.tiers, single)
    // Dãy ít kệ: kệ không giãn quá 340 px cho khỏi thành dải dài, nằm giữa.
    const rackWidth = Math.min((width - SHELF_LEFT - RACK_GAP * (racks.length - 1)) / racks.length, 340)
    const used = racks.length * rackWidth + RACK_GAP * (racks.length - 1)
    const left = SHELF_LEFT + Math.max(0, (width - SHELF_LEFT - used) / 2)
    const marks = steps.flatMap((step): ShelfMark[] => {
      const at = parseBinPlace(step.binCode)
      return at && sameFace(at, place) ? [{ rack: at.rack, tier: at.tier, cell: at.cell, text: step.text, state: step.state }] : []
    })
    map = {
      racks,
      marks,
      layout: { left, gap: RACK_GAP, foot: FOOT, rackWidth, rowHeight, height: 6 + face.tiers * rowHeight + FOOT },
      center: left + racks.findIndex((rack) => rack.rack === place.rack) * (rackWidth + RACK_GAP) + rackWidth / 2,
    }
  }
  const nextAfter = map ? map.center < width * 0.55 : true

  return (
    <section className="pk-place" data-mapped={map ? '' : undefined} data-done={done ? '' : undefined} aria-label={done ? done.title : vi ? 'Ô cần tới' : 'Bin to go to'}>
      {done ? (
        <header>
          <div className="pk-done" role="status">
            <p>
              <CircleCheck aria-hidden />
              {done.title}
            </p>
            <span>{done.text}</span>
          </div>
        </header>
      ) : (
      <header>
        <p className="pk-code" data-quiet={quiet || undefined} data-warn={unassigned || undefined}>
          {binCode}
        </p>
        <PlaceText place={place} title={title} vi={vi} />
        {place ? (
          <p className="pk-place-side">
            <SideIcon side={place.side} />
            <span>{place.side === 'T' ? (vi ? 'Bên trái lối đi' : 'Left side') : vi ? 'Bên phải lối đi' : 'Right side'}</span>
          </p>
        ) : null}
      </header>
      )}
      <div ref={box} className="pk-shelf-box">
        {map && face && place ? (
          <ShelfMap
            racks={map.racks}
            tiers={face.tiers}
            marks={map.marks}
            width={width}
            scale={rem}
            layout={map.layout}
            vi={vi}
            label={
              vi
                ? `${placeTitle(place, true)}, dãy có ${String(face.racks.length)} kệ. ${placeDetail(place, true)}`
                : `${placeTitle(place, false)}, ${String(face.racks.length)} racks. ${placeDetail(place, false)}`
            }
          />
        ) : null}
      </div>
      {map || (next && !done) ? (
        <div className="pk-aisle" data-plain={map ? undefined : ''} data-done={done ? '' : undefined}>
          {done && place ? <span className="pk-aisle-next">{placeTitle(place, vi)}</span> : null}
          {map && !done ? (
            <span className="pk-aisle-here" style={{ left: `calc(var(--pk-gutter) + ${String(map.center / 16)}rem)` }}>
              {vi ? 'Bạn lấy ở đây' : 'Pick here'}
            </span>
          ) : null}
          {next && !done ? (
            <span
              className="pk-aisle-next"
              title={next}
              style={
                map
                  ? nextAfter
                    ? { left: `calc(var(--pk-gutter) + ${String((map.center + 78) / 16)}rem)`, right: 'var(--pk-gutter)' }
                    : { left: 'var(--pk-gutter)', right: `${String((width - map.center + 78 + 24) / 16)}rem`, textAlign: 'right' }
                  : undefined
              }
            >
              {next}
            </span>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

function PlaceText({ place, title, vi }: { place: BinPlace | null; title: string; vi: boolean }) {
  if (!place) return title ? <p className="pk-place-text"><b>{title}</b></p> : null
  return (
    <p className="pk-place-text">
      <b>{placeTitle(place, vi)}</b>
      <span>{placeDetail(place, vi)}</span>
    </p>
  )
}
