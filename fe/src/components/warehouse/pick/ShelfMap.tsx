import type { ReactNode } from 'react'
import type { ShelfRack } from '../../../lib/shelf-map'
import { clamp, LABEL } from './shelf-fit'

export type ShelfMark = { rack: number; tier: number; cell: number; bin: string; text: string; /** Chữ ngắn khi ô hẹp. */ short: string; state: 'now' | 'later' | 'done' }

const TOP = 8
const FOOT = 24
const FLOOR = 34
const two = (value: number): string => String(value).padStart(2, '0')
const points = (...at: [number, number][]): string => at.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')

/** Thùng hàng: mặt trước phẳng để chữ không bị méo; `d` là chiều sâu. */
function Carton({ x, y, w, h, d, tone, plain, children }: { x: number; y: number; w: number; h: number; d: number; tone?: 'now' | 'later'; plain?: boolean; children?: ReactNode }) {
  const rise = d * 0.6
  const tape = clamp(w * 0.13, 2, 11)
  const detail = !plain && w >= 26 && h >= 18
  return (
    <g className="pk-c" data-tone={tone}>
      <polygon className="pk-c-top" points={points([x, y], [x + d, y - rise], [x + w + d, y - rise], [x + w, y])} />
      <polygon className="pk-c-side" points={points([x + w, y], [x + w + d, y - rise], [x + w + d, y + h - rise], [x + w, y + h])} />
      <polygon className="pk-c-tape" points={points([x + w / 2 - tape / 2, y], [x + w / 2 - tape / 2 + d, y - rise], [x + w / 2 + tape / 2 + d, y - rise], [x + w / 2 + tape / 2, y])} />
      <rect className="pk-c-front" x={x} y={y} width={w} height={h} />
      <rect className="pk-c-tape" x={x + w / 2 - tape / 2} y={y} width={tape} height={h * (tone ? 0.2 : 0.36)} />
      {detail && !tone ? (
        <>
          <rect className="pk-c-label" x={x + w * 0.64} y={y + h * 0.58} width={w * 0.26} height={h * 0.26} rx={1} />
          <path className="pk-c-ink" d={`M${(x + w * 0.68).toFixed(1)} ${(y + h * 0.66).toFixed(1)}h${(w * 0.18).toFixed(1)}m${(-w * 0.18).toFixed(1)} ${(h * 0.09).toFixed(1)}h${(w * 0.11).toFixed(1)}`} />
        </>
      ) : null}
      {children}
    </g>
  )
}

/** Cách xếp thùng trong ô có hàng: cố định theo vị trí ô, để kệ không đổi dáng mỗi lần vẽ. [trái, rộng, cao, tầng dưới] theo phần của ô. */
const STACKS: readonly (readonly [number, number, number, number][])[] = [
  [[0.08, 0.46, 0.62, 0], [0.58, 0.34, 0.44, 0]],
  [[0.1, 0.36, 0.4, 0], [0.5, 0.4, 0.66, 0], [0.13, 0.28, 0.28, 0.4]],
  [[0.2, 0.56, 0.52, 0]],
  [[0.07, 0.27, 0.48, 0], [0.37, 0.27, 0.48, 0], [0.67, 0.25, 0.34, 0]],
  [[0.14, 0.4, 0.7, 0], [0.58, 0.32, 0.36, 0]],
  [[0.1, 0.5, 0.36, 0], [0.16, 0.38, 0.3, 0.36], [0.64, 0.27, 0.5, 0]],
]
const SMALL: readonly (readonly [number, number, number, number][])[] = [[[0.14, 0.44, 0.66, 0], [0.6, 0.28, 0.44, 0]], [[0.2, 0.56, 0.56, 0]], [[0.12, 0.34, 0.5, 0], [0.5, 0.38, 0.72, 0]]]

export type ShelfSize = { width: number; height: number }

/** Mặt kệ vẽ từ các ô có thật, tầng 01 dưới cùng. Nhìn xiên nhẹ, thấy mặt trên và mặt bên của kệ, thùng. */
export function ShelfMap({ racks, tiers, marks, size, label, pill, vi, calm, run, face }: { /** Khu, dãy, bên: để tìm đúng ô kế trên hình. */ face: string; racks: readonly ShelfRack[]; tiers: number; marks: readonly ShelfMark[]; size: ShelfSize; label: string; pill: string; vi: boolean; /** Đang quét, gõ: ô cần lấy thôi nhấp nháy. */ calm: boolean; run: { id: number; bin: string; chain: boolean } | null }) {
  const { width: W, height: H } = size
  const cells = Math.max(1, ...racks.map((rack) => rack.cells))
  const n = racks.length
  const gap = 26
  const tall = clamp((H - TOP - FOOT - FLOOR) / tiers, 15, 176)
  const capCell = n === 1 ? (cells <= 3 ? 300 : 170) : 190
  const fitRack = (W - LABEL - 20 - gap * (n - 1)) / n
  const cellW0 = Math.min((fitRack - 7) / cells, capCell)
  const depth = clamp(Math.min(cellW0, tall) * 0.17, 3.5, 20)
  const rise = depth * 0.6
  const rowH = clamp((H - TOP - rise - FOOT - FLOOR) / tiers, 15, 176)
  const post = clamp(cellW0 * 0.07, 4, 9)
  const board = clamp(rowH * 0.07, 3, 8)
  const cellW = Math.min((fitRack - post - depth / n) / cells, capCell)
  const rackW = cellW * cells + post
  const left = LABEL + Math.max(0, (W - LABEL - 20 - depth - (rackW * n + gap * (n - 1))) / 2)
  const bottom = H - FOOT - FLOOR
  const inner = rowH - board
  const here = marks.find((mark) => mark.state !== 'later')
  const hereRack = racks.findIndex((rack) => rack.rack === here?.rack)
  const pillX = here && hereRack >= 0 ? left + hereRack * (rackW + gap) + post / 2 + (here.cell - 0.5) * cellW : left + rackW / 2
  const pillW = pill.length * 7.2 + 26
  const pillAt = clamp(pillX, LABEL + pillW / 2, W - pillW / 2 - 4)
  const tight = cellW < 74
  /** Chữ trên ô: cỡ lớn nhất còn vừa, không vừa thì chữ ngắn, không vừa nữa thì để dòng dưới sàn nói. */
  const words = (text: string, short: string, w: number, h: number): { text: string; size: number } | null => {
    for (const option of [text, short]) for (const px of [28, 17, 13, 12]) if (option.length * px * 0.58 <= w - 4 && px * 1.25 <= h) return { text: option, size: px }
    return null
  }
  return (
    <svg className="pk-shelf" data-face={face} width={W} height={H} viewBox={`0 0 ${String(W)} ${String(H)}`} role="img" aria-label={label}>
      {/* Sàn lối đi */}
      <rect className="pk-floor" x={0} y={bottom + FOOT} width={W} height={FLOOR} />
      <path className="pk-floor-line" d={`M0 ${String(bottom + FOOT + FLOOR / 2)}H${String(W)}`} />
      {Array.from({ length: tiers }, (_, i) => i + 1).map((tier) => (
        <text key={tier} className="pk-shelf-text" data-here={tier === here?.tier || undefined} x={left - 9} y={bottom - (tier - 0.5) * rowH - board / 2} dominantBaseline="central" textAnchor="end">{`T${two(tier)}`}</text>
      ))}
      {racks.map((rack, index) => {
        const x = left + index * (rackW + gap)
        const top = bottom - tiers * rowH
        const near = rack.rack === here?.rack
        return (
          <g key={rack.rack} className="pk-rack" data-here={near || undefined}>
            <ellipse className="pk-shade" cx={x + rackW / 2 + depth / 2} cy={bottom + 3} rx={rackW / 2 + 5} ry={4} />
            <rect className="pk-back" x={x + depth} y={top - rise} width={rackW} height={bottom - top} />
            <polygon className="pk-wall" points={points([x, top], [x + depth, top - rise], [x + depth, bottom - rise], [x, bottom])} />
            {Array.from({ length: tiers }, (_, i) => {
              const y = bottom - i * rowH - board
              return <polygon key={i} className="pk-deck" points={points([x, y], [x + depth, y - rise], [x + rackW + depth, y - rise], [x + rackW, y])} />
            })}
            {rack.bins.map((bin) => {
              const mark = marks.find((row) => row.rack === rack.rack && row.tier === bin.tier && row.cell === bin.cell)
              const cx = x + post / 2 + (bin.cell - 1) * cellW
              const cy = bottom - bin.tier * rowH
              const key = `${String(bin.tier)}-${String(bin.cell)}`
              if (!mark) {
                const spot = `${String(rack.rack)}-${String(bin.tier)}-${String(bin.cell)}`
                const hit = <rect data-at={spot} x={cx + 2} y={cy + 1} width={cellW - 4} height={inner - 2} fill="none" />
                if (!bin.filled) return <g key={key}>{hit}</g>
                const seed = (rack.rack * 7 + bin.tier * 5 + bin.cell * 3) % (tight ? SMALL.length : STACKS.length)
                const room = inner - rise - 3
                const d = depth * 0.72
                return (
                  <g key={key}>
                    {hit}
                    {(tight ? SMALL : STACKS)[seed]!.map(([px, pw, ph, lift], i) => {
                      const w = Math.min(cellW * pw, 96) - d * 0.35
                      const h = Math.min(room * ph, 74)
                      return <Carton key={i} x={cx + cellW * px + d * 0.15} y={cy + inner - h - Math.min(room * lift, 74 * (lift / 0.4)) - rise * 0.12} w={w} h={h} d={d} />
                    })}
                  </g>
                )
              }
              const small = inner < 40 || tight
              const w = small ? cellW - depth - 5 : Math.min(cellW * 0.72, 168)
              const h = small ? inner - rise - 3 : Math.min(inner * 0.72, 104)
              const gx = cx + (cellW - w - depth * 0.7) / 2
              const gy = cy + inner - h - rise * 0.12
              const fresh = run && mark.state === 'done' && run.bin === mark.bin ? (run.chain ? 'chain' : 'picked') : undefined
              const word = mark.state === 'done' ? null : words(mark.text, mark.short, w, h * (small ? 0.95 : 0.78))
              const doneWords = mark.state === 'done' && cellW >= 76 ? mark.text.split(', ') : []
              const mid = cy + inner / 2 - rise * 0.2
              return (
                <g key={`${key}-${mark.state}-${fresh ? String(run!.id) : ''}`} className="pk-mark" data-state={mark.state} data-fresh={fresh}>
                  <rect className="pk-cell" data-cell={mark.bin} x={cx + 2} y={cy + 1} width={cellW - 4} height={inner - 2} rx={3} />
                  {fresh === 'picked' ? <rect className="pk-was" x={cx + 2} y={cy + 1} width={cellW - 4} height={inner - 2} rx={3} /> : null}
                  {mark.state === 'now' ? <rect className="pk-pulse" data-calm={calm || undefined} x={cx + 2} y={cy + 1} width={cellW - 4} height={inner - 2} rx={3} /> : null}
                  {mark.state === 'done' ? (
                    <>
                      <g data-fly-from={mark.bin} className="pk-gone">
                        <Carton x={gx} y={gy} w={w} h={h} d={depth * 0.7} tone="now" />
                      </g>
                      <g className="pk-did">
                        <path pathLength={1} d={`M${String(cx + cellW / 2 - (doneWords.length ? (Math.max(...doneWords.map((t) => t.length)) * 7.4) / 2 + 9 : 6))} ${String(mid)}l4.5 4.5 8-9`} />
                        {doneWords.map((text, i) => (
                          <text key={text} x={cx + cellW / 2 + 10} y={mid + (i - (doneWords.length - 1) / 2) * 17 + 1} dominantBaseline="central" textAnchor="middle">
                            {doneWords.length > 1 && i === 1 ? text.replace(/^c/, 'C').replace(/^l/, 'L') : text}
                          </text>
                        ))}
                      </g>
                    </>
                  ) : (
                    <Carton x={gx} y={gy} w={w} h={h} d={depth * 0.7} tone={mark.state} plain={small}>
                      {word ? (
                        <text style={{ fontSize: word.size }} x={gx + w / 2} y={gy + h * (small ? 0.54 : 0.6)} dominantBaseline="central" textAnchor="middle">
                          {word.text}
                        </text>
                      ) : null}
                    </Carton>
                  )}
                </g>
              )
            })}
            {Array.from({ length: tiers }, (_, i) => {
              const y = bottom - i * rowH - board
              return (
                <g key={i}>
                  <rect className="pk-board" x={x} y={y} width={rackW} height={board} />
                  <rect className="pk-board-lip" x={x} y={y} width={rackW} height={Math.max(1, board * 0.3)} />
                </g>
              )
            })}
            <rect className="pk-board" x={x} y={top - 2} width={rackW} height={Math.max(2, board * 0.6)} />
            {[x - post / 2, x + rackW - post / 2].map((px) => (
              <g key={px}>
                {px > x ? (
                  <>
                    <polygon className="pk-post-side" points={points([px + post, top - 2], [px + post + depth, top - 2 - rise], [px + post + depth, bottom - rise], [px + post, bottom])} />
                    <path className="pk-brace" d={Array.from({ length: tiers }, (_, i) => `M${String(px + post)} ${String(bottom - i * rowH)}l${String(depth)} ${String(-rowH * 0.5 - rise)}L${String(px + post)} ${String(bottom - (i + 1) * rowH)}`).join('')} />
                    <rect className="pk-post" x={px + post + depth - post * 0.35} y={top - 6 - rise} width={post * 0.7} height={bottom - top + 4} />
                  </>
                ) : null}
                <rect className="pk-post" x={px} y={top - 6} width={post} height={bottom - top + 9} />
                {post >= 5 ? <path className="pk-holes" d={Array.from({ length: Math.floor((bottom - top) / 13) }, (_, i) => `M${String(px + post / 2)} ${String(top + 4 + i * 13)}v4`).join('')} /> : null}
              </g>
            ))}
            {n === 1 ? (
              Array.from({ length: Math.max(1, rack.cells) }, (_, i) => (
                <text key={i} className="pk-shelf-text" data-here={i + 1 === here?.cell || undefined} x={x + post / 2 + (i + 0.5) * cellW} y={bottom + FOOT / 2 + 3} dominantBaseline="central" textAnchor="middle">
                  {tight ? String(i + 1) : `${vi ? 'Ô' : 'Bin'} ${String(i + 1)}`}
                </text>
              ))
            ) : (
              <text className="pk-shelf-text" data-here={near || undefined} x={x + rackW / 2} y={bottom + FOOT / 2 + 3} dominantBaseline="central" textAnchor="middle">
                {`${vi ? 'Kệ' : 'Rack'} ${two(rack.rack)}`}
              </text>
            )}
          </g>
        )
      })}
      {here && pill ? (
        <g className="pk-here" data-state={here.state}>
          <path d={`M${String(pillX - 6)} ${String(bottom + FOOT + 6)}l6-6 6 6z`} />
          <rect x={pillAt - pillW / 2} y={bottom + FOOT + 5} width={pillW} height={24} rx={4} />
          <text x={pillAt} y={bottom + FOOT + 18} dominantBaseline="central" textAnchor="middle">
            {pill}
          </text>
        </g>
      ) : null}
    </svg>
  )
}
