import type { ShelfRack } from '../../../lib/shelf-map'

/** Ô có việc trên mặt kệ. `now`: ô đang tới; `later`: ô kế của cùng món; `done`: vừa lấy xong. */
export type ShelfMark = { rack: number; tier: number; cell: number; text: string; state: 'now' | 'later' | 'done' }

const TOP = 6
const BOARD = 5
const POST = 6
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
}: {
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
                  <g key={key} className="pk-mark" data-state={mark.state}>
                    <rect x={cx - cellWidth / 2 + POST / 2 + pad - 1} y={y + pad} width={cellWidth - POST / 2 - pad + 1} height={inner - pad} rx={3} />
                    {mark.state === 'done' ? (
                      <path d={`M${String(cx + (wide ? -34 : -5))} ${String(y + inner / 2 + 1)}l4 4 7-8`} />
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
    </svg>
  )
}
