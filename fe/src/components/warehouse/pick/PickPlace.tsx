import { useCallback, useMemo, useRef, useState, type CSSProperties } from 'react'
import { CircleCheck } from 'lucide-react'
import { useElementWidth } from '../../../hooks/useElementWidth'
import { buildShelfFace, parseBinPlace, placeDetail, placeTitle, racksAround, sameFace, type BinPlace, type ShelfRack } from '../../../lib/shelf-map'
import type { BinLocationRecord } from '../../../types/warehouse-admin'
import { PLACE_REST } from '../../../hooks/usePickLayout'
import type { PickedRun } from './PickMotion'
import { rackSize, type RackLayout } from './rack-size'
import { RackMap, ShelfMap, type ShelfLayout, type ShelfMark } from './ShelfMap'

export type PlaceStep = { binCode: string; text: string; state: ShelfMark['state'] }

const SHELF_LEFT = 40
const RACK_GAP = 12
const FOOT = 26
const MIN_CELL = 46
/** Khung hẹp hơn mức này là điện thoại: kệ bên trái, ba dòng chữ lớn bên phải. */
const PHONE = 600
const SPOT = 112
const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value))

/** Chỗ chữ số lượng cần trong ô, tính cho ít nhất hai chữ số để bấm lấy xong khung không đổi dáng. */
const textRoom = (steps: readonly PlaceStep[]): number => Math.max(46, ...steps.map((step) => step.text.length * 7.7))

function rowHeightFor(tiers: number, single: boolean): number {
  if (single) return tiers <= 4 ? 30 : 26
  if (tiers <= 4) return 26
  return tiers === 5 ? 23 : 19
}

function marksOn(steps: readonly PlaceStep[], place: BinPlace | null): ShelfMark[] {
  return steps.flatMap((step): ShelfMark[] => {
    const at = parseBinPlace(step.binCode)
    return at && place && sameFace(at, place) ? [{ rack: at.rack, tier: at.tier, cell: at.cell, text: step.text, state: step.state }] : []
  })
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
  run = null,
}: {
  /** Lượt vừa lấy, chỉ có trong giờ giữ dấu tích. */
  run?: PickedRun | null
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
  const box = useRef<HTMLElement>(null)
  // Hết giờ giữ: nhớ lượt vừa xong để ô xanh mờ đi thay vì tắt phụt.
  const [last, setLast] = useState<PickedRun | null>(null)
  const [trail, setTrail] = useState<PickedRun | null>(null)
  if (run?.id !== last?.id) {
    setLast(run)
    setTrail(run ? null : last)
  }
  /** Bề rộng cột nhãn lúc chưa lấy: trong giờ giữ vẫn rộng như cũ để kệ không xê ngang. */
  const [restTag, setRestTag] = useState(0)
  const onTrailEnd = useCallback(() => setTrail(null), [])
  const motion = { run, trail: run || done ? null : trail, onTrailEnd }
  const rem = (typeof window === 'undefined' ? 16 : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16
  const full = (useElementWidth(box) ?? 1126 * rem) / rem
  const width = full - (full < 639 ? 32 : 48)
  const phone = width < PHONE
  const place = useMemo(() => parseBinPlace(binCode), [binCode])
  const face = useMemo(() => (place && !unassigned ? buildShelfFace(bins, place) : null), [bins, place, unassigned])
  const marks = useMemo(
    () => marksOn(steps, place),
    [steps, place],
  )

  let map: { layout: ShelfLayout; racks: ReturnType<typeof racksAround>; center: number } | null = null
  let beside: { rack: ShelfRack; marks: ShelfMark[]; layout: RackLayout; width: number; center: number; code: number } | null = null
  if (face && place) {
    const cells = Math.max(...face.racks.map((rack) => rack.cells), 1)
    // Kệ nằm dưới mã ô khi chữ số lượng còn vừa trong ô; bớt số kệ vẽ trước, không vừa nữa thì kệ đứng cạnh.
    const need = textRoom(steps)
    const cap = Math.max(340, cells * 64)
    const most = Math.floor((width - SHELF_LEFT + RACK_GAP) / (cells * MIN_CELL + 6 + RACK_GAP))
    let count = clamp(most, 1, face.racks.length)
    // Dãy ít kệ: kệ không giãn quá `cap` cho khỏi thành dải dài, nằm giữa.
    const rackWidthFor = (n: number): number => Math.min((width - SHELF_LEFT - RACK_GAP * (n - 1)) / n, cap)
    const roomFor = (n: number): number => (rackWidthFor(n) - 6) / cells - 4
    while (count > 1 && roomFor(count) < need) count -= 1
    const rowHeight = faceHeight !== null ? (faceHeight * 16) / face.tiers : phone ? 23 : rowHeightFor(face.tiers, count === 1)
    const target = face.racks.find((rack) => rack.rack === place.rack)
    if (target && (roomFor(count) < need || rowHeight < (face.tiers <= 4 ? 19 : 20.5) || (phone && face.tiers * rowHeight > 126))) {
      const own = marks.filter((mark) => mark.rack === place.rack)
      const tagged = !done && !phone
      const picked: ShelfMark = { rack: place.rack, tier: place.tier, cell: place.cell, text: vi ? 'Đã lấy' : 'Picked', state: 'done' }
      const bare = { cellWidth: 0, rowHeight: 0, tagged }
      // Luôn chừa chỗ cho chữ "Đã lấy", để đổi nhãn không đổi bề rộng.
      const tagNow = Math.max(...[own, [picked]].map((row) => rackSize(target, face.tiers, row, bare, vi).tag))
      const tag = run ? Math.max(restTag, tagNow) : tagNow
      if (!run && tagNow !== restTag) setRestTag(tagNow)
      const chrome = rackSize({ ...target, cells: 1 }, face.tiers, own, { ...bare, tag }, vi).width
      const count9 = Math.max(1, target.cells)
      const room = phone ? width - (done ? 0 : SPOT + 14) : width - 364
      const cellWidth = clamp((room - chrome) / count9, 14, Math.max(phone ? 36 : 46, (phone ? 120 : 150) / count9))
      const rows = faceHeight !== null ? ((faceHeight + PLACE_REST - 2.875) * 16 - 30) / face.tiers : phone ? (width < 340 ? 117 : 126) / face.tiers : 20
      const layout = { cellWidth, rowHeight: clamp(rows, 13, phone ? 22 : 30), tagged, tag }
      const size = rackSize(target, face.tiers, own, layout, vi)
      beside = {
        rack: target,
        marks: own,
        layout,
        width: size.width,
        center: Math.min(width - 48, (phone ? 0 : width - size.width) + size.x + (place.cell - 0.5) * cellWidth),
        code: clamp((width - size.width - 28) / (binCode.length * 8.98), 2, 3),
      }
    } else {
      const racks = racksAround(face.racks, place.rack, count)
      const rackWidth = rackWidthFor(racks.length)
      const used = racks.length * rackWidth + RACK_GAP * (racks.length - 1)
      const left = SHELF_LEFT + Math.max(0, (width - SHELF_LEFT - used) / 2)
      map = {
        racks,
        layout: { left, gap: RACK_GAP, foot: FOOT, rackWidth, rowHeight, height: 6 + face.tiers * rowHeight + FOOT },
        // Chỉ còn một kệ nhiều ô thì chỉ đúng ô, nhiều kệ thì chỉ đúng kệ.
        center: racks.length === 1 && cells > 3 ? left + 3 + (place.cell - 0.5) * ((rackWidth - 6) / cells) : left + racks.findIndex((rack) => rack.rack === place.rack) * (rackWidth + RACK_GAP) + rackWidth / 2,
      }
    }
  }
  const shown = map ?? beside
  // Ô kế có trên hình thì hình tự chỉ; không có thì câu "Tiếp theo" nhích vào chỗ.
  const onMap = (row: PickedRun): boolean => {
    const to = parseBinPlace(row.next)
    return Boolean(to && place && sameFace(to, place) && (map ? map.racks.some((rack) => rack.rack === to.rack) : beside?.rack.rack === to.rack))
  }
  const nextAfter = shown ? shown.center < width * 0.55 : true
  const label =
    face && place
      ? vi
        ? `${placeTitle(place, true)}, dãy có ${String(face.racks.length)} kệ. ${placeDetail(place, true)}`
        : `${placeTitle(place, false)}, ${String(face.racks.length)} racks. ${placeDetail(place, false)}`
      : ''
  const step = beside?.marks.find((mark) => mark.state !== 'later')

  return (
    <section ref={box} className="pk-place" style={beside ? ({ '--rack-width': `${String(beside.width / 16)}rem` } as CSSProperties) : undefined} data-mapped={shown ? '' : undefined} data-beside={beside ? '' : undefined} data-done={done ? '' : undefined} aria-label={done ? done.title : vi ? 'Ô cần tới' : 'Bin to go to'}>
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
        <p className="pk-code" data-quiet={quiet || undefined} data-warn={unassigned || undefined} style={beside && !phone ? { fontSize: `${String(beside.code)}rem` } : undefined}>
          {binCode}
        </p>
        <PlaceText place={place} title={title} vi={vi} />
        {place ? (
          <p className="pk-place-side">
            <SideIcon side={place.side} />
            <span>{place.side === 'T' ? (vi ? 'Bên trái lối đi' : 'Left side') : vi ? 'Bên phải lối đi' : 'Right side'}</span>
          </p>
        ) : null}
        {beside && !phone && face && place && face.racks.length > 1 ? <RackRow racks={racksAround(face.racks, place.rack, 7)} here={place.rack} marks={marks} vi={vi} /> : null}
      </header>
      )}
      <div className="pk-shelf-box">
        {map && face ? <ShelfMap racks={map.racks} tiers={face.tiers} marks={marks} width={width} scale={rem} layout={map.layout} vi={vi} label={label} {...motion} /> : null}
        {beside && face ? <RackMap rack={beside.rack} tiers={face.tiers} marks={beside.marks} layout={beside.layout} scale={rem} vi={vi} label={label} {...motion} /> : null}
      </div>
      {beside && phone && place && step && !done ? (
        <p className="pk-spot" data-state={step.state}>
          <span>
            {vi ? 'Tầng' : 'Level'} <b>{String(place.tier).padStart(2, '0')}</b>
            {place.tier === 1 ? <small>{vi ? 'dưới cùng' : 'bottom'}</small> : null}
          </span>
          <span>
            {vi ? 'Ô' : 'Bin'} <b>{place.cell}</b>
          </span>
          <strong>
            {step.text}
            {run && !run.chain && step.state === 'done' ? (
              <i key={run.id} className="pk-spot-plate" aria-hidden>
                <span>{run.text}</span>
              </i>
            ) : null}
          </strong>
        </p>
      ) : null}
      {shown || (next && !done) ? (
        <div className="pk-aisle" data-plain={shown ? undefined : ''} data-line={beside && phone ? '' : undefined} data-done={done ? '' : undefined}>
          {done && place ? <span className="pk-aisle-next">{placeTitle(place, vi)}</span> : null}
          {shown && !done && !(beside && phone) ? (
            <span className="pk-aisle-here" style={{ left: `calc(var(--pk-gutter) + ${String(shown.center / 16)}rem)` }}>
              {vi ? 'Bạn lấy ở đây' : 'Pick here'}
            </span>
          ) : null}
          {next && !done ? (
            <span
              key={run ? run.id : 'rest'}
              className="pk-aisle-next"
              data-lead={run && !run.chain && run.next && run.next !== run.bin && !onMap(run) ? '' : undefined}
              title={next}
              style={
                shown && !(beside && phone)
                  ? nextAfter
                    ? { left: `calc(var(--pk-gutter) + ${String((shown.center + 78) / 16)}rem)`, maxWidth: `${String(Math.max(0, width - shown.center - 78) / 16)}rem` }
                    : { left: 'var(--pk-gutter)', right: `${String((width - shown.center + 78 + 24) / 16)}rem` }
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

/** Kệ cần tới là kệ thứ mấy trong dãy; kệ viền đậm là nơi lấy tiếp cùng món. */
function RackRow({ racks, here, marks, vi }: { racks: readonly ShelfRack[]; here: number; marks: readonly ShelfMark[]; vi: boolean }) {
  return (
    <p className="pk-rackrow">
      <span>{vi ? 'Kệ' : 'Rack'}</span>
      {racks.map(({ rack }) => {
        const later = rack !== here ? marks.find((mark) => mark.rack === rack) : undefined
        return (
          <b key={rack} data-state={rack === here ? 'now' : later ? 'later' : undefined}>
            {String(rack).padStart(2, '0')}
            {later ? <small>{later.text.charAt(0).toLowerCase() + later.text.slice(1)}</small> : null}
          </b>
        )
      })}
    </p>
  )
}
