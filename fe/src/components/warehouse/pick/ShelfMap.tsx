import type { ReactNode } from 'react'
import { LABEL, POST, rackSize, TAG, tagText, TOP, type RackLayout } from './rack-size'
import { parseBinPlace, type BinPlace, type ShelfRack } from '../../../lib/shelf-map'
import { Level, PickMotion, type PickedRun, type Rect } from './PickMotion'

/** Ô có việc trên mặt kệ. `now`: ô đang tới; `later`: ô kế của cùng món; `done`: vừa lấy xong. */
export type ShelfMark = { rack: number; tier: number; cell: number; text: string; state: 'now' | 'later' | 'done' }
/** `run`: lượt vừa lấy, còn trong giờ giữ. `trail`: lượt vừa hết giờ giữ, ô xanh mờ đi rồi tự gỡ. */
export type ShelfRun = { run: PickedRun | null; trail: PickedRun | null; onTrailEnd: () => void }

const sameLine = (a: BinPlace, b: BinPlace): boolean => a.zone === b.zone && a.aisle === b.aisle && a.side === b.side
const isAt = (code: string | undefined, rack: number, tier: number, cell: number): boolean => {
  const at = code ? parseBinPlace(code) : null
  return at !== null && at.rack === rack && at.tier === tier && at.cell === cell
}

const BOARD = 5
const two = (value: number): string => String(value).padStart(2, '0')

export type ShelfLayout = { left: number; gap: number; foot: number; rackWidth: number; rowHeight: number; height: number }

/** Mặt kệ nhìn thẳng: tầng tính từ dưới lên, T01 ở dưới cùng. Mỗi ô có hàng một thùng, ô trống để trống. */
export function ShelfMap({
  racks,
  tiers,
  marks,
  width,
  scale,
  layout,
  label,
  vi,
  run,
  trail,
  onTrailEnd,
}: ShelfRun & {
  racks: readonly ShelfRack[]
  tiers: number
  marks: readonly ShelfMark[]
  width: number
  /** Chữ gốc của máy so với 16 px. */
  scale: number
  layout: ShelfLayout
  label: string
  vi: boolean
}) {
  const { left, gap, foot, rackWidth, rowHeight, height } = layout
  const here = marks.find((mark) => mark.state !== 'later')
  const single = racks.length === 1
  const cellRect = (at: BinPlace | null): Rect | null => {
    const index = racks.findIndex((row) => row.rack === at?.rack)
    if (!at || index < 0) return null
    const cellWidth = (rackWidth - POST) / Math.max(1, racks[index]!.cells)
    return { x: left + index * (rackWidth + gap) + POST + (at.cell - 1) * cellWidth, y: TOP + (tiers - at.tier) * rowHeight + 1, w: cellWidth - POST / 2, h: rowHeight - BOARD - 1 }
  }
  return (
    <svg className="pk-shelf" data-single={single || undefined} width={width * scale} height={height * scale} viewBox={`0 0 ${String(width)} ${String(height)}`} role="img" aria-label={label}>
      {Array.from({ length: tiers }, (_, i) => i + 1).map((tier) => (
        <text key={tier} className="pk-shelf-text" data-here={tier === here?.tier || undefined} x={left - 10} y={TOP + (tiers - tier + 0.5) * rowHeight} dominantBaseline="central" textAnchor="end">
          {`T${two(tier)}`}
        </text>
      ))}
      {racks.map((rack, index) => {
        const x = left + index * (rackWidth + gap)
        const near = rack.rack === here?.rack
        const cells = Math.max(1, rack.cells)
        const cellWidth = (rackWidth - POST) / cells
        // Ô hẹp thì chỉ còn dấu tích; tên đọc màn hình vẫn nằm ở nhãn của kệ.
        const wide = cellWidth >= 76
        return (
          <g key={rack.rack} className="pk-rack" data-here={near || undefined}>
            {rack.bins.map((bin) => {
              const mark = marks.find((row) => row.rack === rack.rack && row.tier === bin.tier && row.cell === bin.cell)
              const cx = x + POST / 2 + (bin.cell - 0.5) * cellWidth
              const y = TOP + (tiers - bin.tier) * rowHeight
              const inner = rowHeight - BOARD
              const key = `${String(bin.tier)}-${String(bin.cell)}`
              if (mark) {
                const pad = mark.state === 'later' ? 2 : 1
                return (
                  <g key={markKey(key, mark.state, run, isAt(run?.bin, rack.rack, bin.tier, bin.cell))} className="pk-mark" data-state={mark.state} data-fresh={freshOf(run, mark.state, rack.rack, bin.tier, bin.cell)}>
                    <rect x={cx - cellWidth / 2 + POST / 2 + pad - 1} y={y + pad} width={cellWidth - POST / 2 - pad + 1} height={inner - pad} rx={3} />
                    {mark.state === 'done' ? (
                      <path pathLength={1} d={`M${String(cx + (wide ? -34 : -5))} ${String(y + inner / 2 + 1)}l4 4 7-8`} />
                    ) : null}
                    {mark.state !== 'done' || wide ? (
                      <text x={cx + (mark.state === 'done' ? 9 : 1)} y={y + inner / 2 + 1} dominantBaseline="central" textAnchor="middle">
                        {mark.text}
                      </text>
                    ) : null}
                  </g>
                )
              }
              if (!bin.filled) return null
              const h = Math.min(inner * 0.62, 26)
              const w = Math.min(cellWidth * 0.46, h * 1.6)
              return (
                <g key={key} className="pk-box">
                  <rect x={cx - w / 2} y={y + inner - h} width={w} height={h} rx={1.5} />
                  <rect className="pk-box-tape" x={cx - 1.5} y={y + inner - h} width={3} height={h * 0.34} />
                </g>
              )
            })}
            {Array.from({ length: tiers }, (_, i) => (
              <rect key={i} className="pk-board" x={x} y={TOP + (i + 1) * rowHeight - BOARD} width={rackWidth} height={BOARD} />
            ))}
            {[x, x + rackWidth - POST].map((px) => (
              <rect key={px} className="pk-post" x={px} y={0} width={POST} height={height - foot + 4} rx={1.5} />
            ))}
            {single ? (
              Array.from({ length: cells }, (_, i) => (
                <text key={i} className="pk-shelf-text" data-here={i + 1 === here?.cell || undefined} x={x + POST / 2 + (i + 0.5) * cellWidth} y={height - foot / 2 + 3} dominantBaseline="central" textAnchor="middle">
                  {`${vi ? 'Ô' : 'Bin'} ${String(i + 1)}`}
                </text>
              ))
            ) : (
              <text className="pk-shelf-text" data-here={near || undefined} x={x + rackWidth / 2} y={height - foot / 2 + 3} dominantBaseline="central" textAnchor="middle">
                {`${vi ? 'Kệ' : 'Rack'} ${two(rack.rack)}`}
              </text>
            )}
          </g>
        )
      })}
      <ShelfMotion run={run} trail={trail} onTrailEnd={onTrailEnd} rectOf={cellRect} glyph={(at) => <DoneGlyph at={at} text={vi ? 'Đã lấy' : 'Picked'} />} text />
    </svg>
  )
}

function markKey(key: string, state: ShelfMark['state'], run: PickedRun | null, here: boolean): string {
  return state === 'done' && run && here ? `${key}-${String(run.id)}` : `${key}-${state}`
}
/** `picked`: ô vừa lấy; `chain`: lấy dồn, chỉ dấu tích nhấp nhẹ. */
function freshOf(run: PickedRun | null, state: ShelfMark['state'], rack: number, tier: number, cell: number): 'picked' | 'chain' | undefined {
  if (!run || state !== 'done' || !isAt(run.bin, rack, tier, cell)) return undefined
  return run.chain ? 'chain' : 'picked'
}

function ShelfMotion({ run, trail, onTrailEnd, rectOf, glyph, text }: ShelfRun & { rectOf: (at: BinPlace | null) => Rect | null; glyph: (at: Rect) => ReactNode; text: boolean }) {
  const from = run && !run.chain ? parseBinPlace(run.bin) : null
  const next = run?.next && run.next !== run.bin ? parseBinPlace(run.next) : null
  const at = rectOf(from)
  const old = trail ? rectOf(parseBinPlace(trail.bin)) : null
  return (
    <>
      {old && trail ? <rect key={`t${String(trail.id)}`} className="pk-motion-trail" x={old.x} y={old.y} width={old.w} height={old.h} rx={3} onAnimationEnd={onTrailEnd} /> : null}
      {run && at && from ? (
        <PickMotion key={run.id} run={run} at={at} to={next && sameLine(from, next) ? rectOf(next) : null} text={text}>
          {glyph(at)}
        </PickMotion>
      ) : null}
    </>
  )
}

/**
 * Một kệ lớn, ô quá nhỏ để chứa chữ. Ô có việc chỉ tô hình; hàng và cột của nó dẫn ra nhãn tầng, số ô,
 * còn số lượng nằm ở nhãn riêng cùng độ cao với tầng nên luôn đọc trọn.
 */
export function RackMap({ rack, tiers, marks, layout, scale, label, vi, run, trail, onTrailEnd }: ShelfRun & { rack: ShelfRack; tiers: number; marks: readonly ShelfMark[]; layout: RackLayout; scale: number; label: string; vi: boolean }) {
  const { cellWidth, rowHeight } = layout
  const { width, height, x, tag } = rackSize(rack, tiers, marks, layout, vi)
  const cells = Math.max(1, rack.cells)
  const board = rowHeight >= 20 ? 4 : 3
  const bottom = TOP + tiers * rowHeight
  const rowTop = (tier: number): number => TOP + (tiers - tier) * rowHeight
  const cellLeft = (cell: number): number => x + POST / 2 + (cell - 1) * cellWidth
  const now = marks.find((mark) => mark.state === 'now') ?? marks.find((mark) => mark.state === 'done')
  // Hai ô sát tầng nhau thì đẩy nhãn ra cho khỏi đè, vạch nối vẫn chỉ đúng tầng.
  const tags: { mark: ShelfMark; y: number }[] = []
  if (tag > 0) {
    for (const mark of [...marks].sort((a, b) => b.tier - a.tier || a.cell - b.cell)) {
      const want = rowTop(mark.tier) + (rowHeight - board) / 2 - TAG / 2
      const last = tags.at(-1)
      tags.push({ mark, y: Math.max(1, want, last ? last.y + TAG + 4 : 0) })
    }
    for (let i = tags.length - 1, limit = bottom - TAG; i >= 0; i--, limit = tags[i + 1]!.y - TAG - 4) tags[i]!.y = Math.max(0, Math.min(tags[i]!.y, limit))
  }
  return (
    <svg className="pk-shelf pk-rackmap" width={width * scale} height={height * scale} viewBox={`0 0 ${String(width)} ${String(height)}`} role="img" aria-label={label}>
      {now && (now.state === 'now' || (run && !run.chain)) ? (
        <g key={run ? run.id : 'beam'} className="pk-beam" data-leave={run ? '' : undefined}>
          <rect x={x - LABEL} y={rowTop(now.tier)} width={cellLeft(now.cell) - x + LABEL + 2} height={rowHeight - board} />
          <rect x={cellLeft(now.cell)} y={rowTop(now.tier) + rowHeight - board} width={cellWidth} height={bottom - rowTop(now.tier) - rowHeight + board} />
        </g>
      ) : null}
      {rack.bins.map((bin) => {
        if (!bin.filled || marks.some((mark) => mark.tier === bin.tier && mark.cell === bin.cell)) return null
        const inner = rowHeight - board
        const h = Math.min(inner * 0.62, 22)
        const w = Math.min(cellWidth * 0.46, h * 1.6)
        const cx = cellLeft(bin.cell) + cellWidth / 2
        return (
          <g key={`${String(bin.tier)}-${String(bin.cell)}`} className="pk-box">
            <rect x={cx - w / 2} y={rowTop(bin.tier) + inner - h} width={w} height={h} rx={1.5} />
            <rect className="pk-box-tape" x={cx - 1} y={rowTop(bin.tier) + inner - h} width={2} height={h * 0.34} />
          </g>
        )
      })}
      {Array.from({ length: tiers }, (_, i) => tiers - i).map((tier) => (
        <g key={tier}>
          <rect className="pk-board" x={x} y={rowTop(tier) + rowHeight - board} width={width - x} height={board} />
          <text className="pk-shelf-text" data-here={marks.some((mark) => mark.tier === tier) || undefined} x={x - 7} y={rowTop(tier) + (rowHeight - board) / 2 + 1} dominantBaseline="central" textAnchor="end">
            {`T${two(tier)}`}
          </text>
        </g>
      ))}
      {[x, width - POST].map((px) => (
        <rect key={px} className="pk-post" x={px} y={0} width={POST} height={bottom + 3} rx={1.5} />
      ))}
      {marks.map((mark) => {
        const left = cellLeft(mark.cell) + (mark.cell === 1 ? POST / 2 : 0) + 1
        const right = cellLeft(mark.cell) + cellWidth - (mark.cell === cells ? POST / 2 : 0) - 1
        const inner = rowHeight - board
        const y = rowTop(mark.tier)
        const inset = mark.state === 'later' ? 1 : 0
        return (
          <g key={markKey(`${String(rack.rack)}-${String(mark.tier)}-${String(mark.cell)}`, mark.state, run, isAt(run?.bin, rack.rack, mark.tier, mark.cell))} className="pk-mark" data-state={mark.state} data-fresh={freshOf(run, mark.state, rack.rack, mark.tier, mark.cell)}>
            {mark.state === 'later' && tag > 0 ? <path className="pk-lead" d={`M${String(x - LABEL)} ${String(y + rowHeight - board / 2)}H${String(left)}`} /> : null}
            <rect x={left + inset} y={y + inset} width={right - left - 2 * inset} height={inner - 2 * inset} rx={2.5} />
            {mark.state === 'done' ? <path pathLength={1} d={`M${String((left + right) / 2 - 5)} ${String(y + inner / 2)}l4 4 7-8`} /> : null}
          </g>
        )
      })}
      {Array.from({ length: cells }, (_, i) => i + 1).map((cell) => {
        const mark = now?.cell === cell ? now : marks.find((row) => row.cell === cell)
        const cx = cellLeft(cell) + cellWidth / 2
        return (
          <g key={cell} className="pk-foot" data-state={mark?.state}>
            {mark ? <rect x={cx - 10} y={bottom + 5} width={20} height={17} rx={3} /> : null}
            <text className="pk-shelf-text" x={cx} y={bottom + 14} dominantBaseline="central" textAnchor="middle">
              {cell}
            </text>
          </g>
        )
      })}
      <text className="pk-shelf-text" x={x - 7} y={bottom + 14} dominantBaseline="central" textAnchor="end">
        {vi ? 'Ô' : 'Bin'}
      </text>
      <ShelfMotion
        run={run}
        trail={trail}
        onTrailEnd={onTrailEnd}
        rectOf={(at) => {
          if (!at || at.rack !== rack.rack) return null
          const from = cellLeft(at.cell) + (at.cell === 1 ? POST / 2 : 0) + 1
          return { x: from, y: rowTop(at.tier), w: cellLeft(at.cell) + cellWidth - (at.cell === cells ? POST / 2 : 0) - 1 - from, h: rowHeight - board }
        }}
        glyph={(at) => <DoneGlyph at={at} text="" />}
        text={false}
      />
      {tags.map(({ mark, y }) => {
        const text = tagText(mark, marks.length > 1, vi)
        const at = rowTop(mark.tier) + (rowHeight - board) / 2
        const w = tag - 10
        return (
          <g key={`${String(mark.tier)}-${String(mark.cell)}`} className="pk-tag" data-state={mark.state}>
            <path d={`M${String(w - 1)} ${String(y + TAG / 2 - 5)}L${String(w + 9)} ${String(at)}L${String(w - 1)} ${String(y + TAG / 2 + 5)}`} />
            <rect x={0.75} y={y} width={w - 0.75} height={TAG} rx={4} />
            <text x={w / 2} y={y + TAG / 2 + 1} dominantBaseline="central" textAnchor="middle">
              {text}
            </text>
            {run && !run.chain && isAt(run.bin, rack.rack, mark.tier, mark.cell) ? <TagMotion key={run.id} run={run} width={w - 0.75} y={y} /> : null}
          </g>
        )
      })}
    </svg>
  )
}

/** Nhãn số lượng cạnh kệ đổi cùng nhịp với ô. */
function TagMotion({ run, width, y }: { run: PickedRun; width: number; y: number }) {
  return (
    <g className="pk-motion pk-motion-tag" aria-hidden>
      <Level rect={{ x: 0.75, y, w: width, h: TAG }} rx={4} left={0}>
        <text x={0.75 + width / 2} y={y + TAG / 2 + 1} dominantBaseline="central" textAnchor="middle">
          {run.text}
        </text>
      </Level>
    </g>
  )
}

/** Dấu tích và chữ của ô vừa lấy, vẽ đè lên phần hàng còn lại khi lấy một phần. */
function DoneGlyph({ at, text }: { at: Rect; text: string }) {
  const wide = text !== '' && at.w >= 73
  const cx = at.x + at.w / 2 - (text ? 1.5 : 0)
  const cy = at.y + at.h / 2 + (text ? 0.5 : 0)
  return (
    <g className="pk-motion-glyph">
      <path pathLength={1} d={`M${String(cx + (wide ? -34 : -5))} ${String(cy)}l4 4 7-8`} />
      {wide ? (
        <text x={cx + 9} y={cy} dominantBaseline="central" textAnchor="middle">
          {text}
        </text>
      ) : null}
    </g>
  )
}
