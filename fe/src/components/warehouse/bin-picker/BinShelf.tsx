import { memo, useMemo, useRef, type KeyboardEvent } from 'react'
import { Check } from 'lucide-react'
import type { ColorRecord } from '../../../api/catalog.api'
import { useElementWidth } from '../../../hooks/useElementWidth'
import { cn } from '../../../lib/cn'
import { lookOf, type Look } from './bin-look'
import { isFree, isGoodFit, type Cell, type Fit, type Rack } from './bin-rules'
import { fmt, placeText, type Names } from './bin-text'

export function Dot({ hex }: { hex: string | null }) {
  return <i className="bp-dot" data-none={hex ? undefined : true} style={hex ? { background: hex } : undefined} aria-hidden />
}

/** Cùng mốc với bin-picker.css: dưới mức này mỗi tầng xếp 3 ô một hàng. */
const PHONE = 700
let pen: CanvasRenderingContext2D | null | undefined
/** Bề rộng thật của chữ, theo phông đang dùng. Không có canvas thì ước theo cỡ chữ. */
function textWidth(text: string, size: number, weight = 400): number {
  if (pen === undefined) pen = typeof ResizeObserver === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  if (!pen) return text.length * size * 0.62
  pen.font = `${weight} ${size}px ${getComputedStyle(document.body).fontFamily}`
  return pen.measureText(text).width
}
const CELL_PADDING = 19

type ShelfProps = {
  rack: Rack
  fits: Map<string, Fit> | null
  colors: Map<string, ColorRecord>
  names: Names
  draftId: string | null
  spotId: string | null
  suggested: Map<string, number>
  emptyOnly: boolean
  /** Tầng còn lắp thêm được ô, khi khu đã hết ô. */
  space: { tier: number; room: number } | null
  vi: boolean
  onHover: (id: string | null) => void
  onPick: (id: string) => void
  onConfirm: (id: string) => void
}

/** Kệ hiện to. Ô liền nhau cùng sản phẩm chung một nhãn tên, trong ô chỉ còn thứ khác nhau. */
export const BinShelf = memo(function BinShelf({ rack, fits, colors, names, draftId, spotId, suggested, emptyOnly, space, vi, onHover, onPick, onConfirm }: ShelfProps) {
  const looks = useMemo(() => new Map(rack.cells.map((cell) => [cell.bin.id, lookOf(cell, colors, names)])), [rack, colors, names])
  const shelf = useRef<HTMLDivElement>(null)
  const width = useElementWidth(shelf)
  const phone = width !== null && window.innerWidth <= PHONE
  const columnWidth = width === null ? Infinity : phone ? (width - 12) / 3 : Math.min(280, (width - 54 - (rack.columns - 1) * 6) / rack.columns)
  // Mã phải nằm trọn một dòng ở mọi ô của kệ. Không đủ chỗ thì bỏ hẳn, vì nửa sau của mã (TRANG-M) trùng nhau giữa các sản phẩm.
  const longest = useMemo(() => Math.max(0, ...[...looks.values()].map((look) => (look.product ? textWidth(look.code, 12) : 0))), [looks])
  const shortCode = longest + CELL_PADDING > columnWidth
  // Ô hẹp không đủ cho size và màu trên một dòng: size xuống cạnh số lượng ở cả kệ, tên màu không bị cắt.
  const tight = useMemo(() => Math.max(0, ...[...looks.values()].map((look) => (look.size && look.color ? textWidth(look.size, 14, 700) + textWidth(look.color, 12) + 34 : 0))), [looks]) > columnWidth
  const stop = rack.cells.find((cell) => cell.bin.id === draftId) ?? [...suggested.keys()].map((id) => rack.cells.find((cell) => cell.bin.id === id)).find(Boolean) ?? rack.tiers.flat()[0]

  const move = (event: KeyboardEvent<HTMLDivElement>): void => {
    const id = (event.target as HTMLElement).closest<HTMLElement>('[data-cell]')?.dataset.cell
    const at = rack.cells.find((cell) => cell.bin.id === id)
    if (!at) return
    if (event.key === 'Enter' && id === draftId) { event.preventDefault(); onConfirm(at.bin.id); return }
    const dx = { ArrowLeft: -1, ArrowRight: 1 }[event.key] ?? 0
    const dy = { ArrowUp: 1, ArrowDown: -1 }[event.key] ?? 0
    if (!dx && !dy) return
    event.preventDefault()
    const pool = rack.cells.filter((cell) => (dx ? cell.tier === at.tier && (cell.no - at.no) * dx > 0 : (cell.tier - at.tier) * dy > 0))
    const next = pool.sort((a, b) => Math.abs(a.tier - at.tier) * 100 + Math.abs(a.no - at.no) - Math.abs(b.tier - at.tier) * 100 - Math.abs(b.no - at.no))[0]
    if (next) document.getElementById(`bp-${next.bin.id}`)?.focus()
  }

  const cellOf = (cell: Cell, column: number) => {
    const look = looks.get(cell.bin.id)!
    const fit = fits?.get(cell.bin.id)
    const good = fits !== null && isGoodFit(fit, cell)
    const capacity = cell.bin.capacity
    const rate = capacity ? Math.min(1, cell.stock / capacity) : cell.stock > 0 ? 0.5 : 0
    const over = capacity !== null && cell.stock > capacity
    const rank = suggested.get(cell.bin.id)
    const hidden = emptyOnly && !isFree(cell)
    const picked = draftId === cell.bin.id
    const amount = capacity === null ? fmt(cell.stock, vi) : `${fmt(cell.stock, vi)}/${fmt(capacity, vi)}`
    const codeText = look.product ? (shortCode ? null : look.code) : look.code ? look.code.split('-').map((part, index, all) => <span key={index}>{part}{index < all.length - 1 ? '-' : ''}<wbr /></span>) : vi ? `Ô ${cell.no}` : `Bin ${cell.no}`
    const said = [
      `${placeText(cell, vi)}, ${cell.bin.binCode}`,
      look.plannedOnly ? `${vi ? 'Trống' : 'Empty'}${look.type ? `, ${look.type}` : ''}` : (look.name ?? look.code),
      look.waiting ? (vi ? 'Đã gán, chưa có hàng' : 'Assigned, no stock') : '', look.color, look.size, look.code, amount, good ? (vi ? 'Ô hợp' : 'Match') : '', rank ? (vi ? `Gợi ý ${rank}` : `Suggestion ${rank}`) : '',
    ].filter(Boolean).join(', ')
    return (
      // eslint-disable-next-line no-restricted-syntax -- cả ô kệ là một nút nhiều dòng chữ, Button chung ép cao 36px và chữ đậm
      <button
        key={cell.bin.id}
        id={`bp-${cell.bin.id}`}
        type="button"
        className="bp-cell"
        data-cell={cell.bin.id}
        data-state={look.waiting ? 'waiting' : cell.stock === 0 ? 'empty' : rate >= 1 ? 'full' : 'part'}
        data-over={over || undefined}
        data-good={good || undefined}
        data-picked={picked ? (fit && !fit.ok ? 'no' : 'yes') : undefined}
        data-spot={spotId === cell.bin.id || undefined}
        data-hidden={hidden || undefined}
        aria-pressed={picked}
        aria-label={said}
        tabIndex={cell === stop ? 0 : -1}
        {...(cell === stop ? { 'data-autofocus': true } : {})}
        style={{ gridColumn: column, '--rate': rate } as React.CSSProperties}
      >
        {hidden ? <span className="bp-hidden">{vi ? `Ô ${cell.no}` : `Bin ${cell.no}`}</span> : (
          <>
            <span className="bp-what">
              {look.size && !tight ? <span className="bp-size">{look.size}</span> : null}
              <span className="bp-color" data-none={look.color ? undefined : true}>{look.color ? <><Dot hex={look.hex} />{look.color}</> : vi ? 'Chưa khai màu' : 'No color set'}</span>
            </span>
            {codeText === null ? null : <span className="bp-code" data-line={look.product ? true : undefined}>{codeText}</span>}
            <span className="bp-fill">{look.size && tight ? <span className="bp-size">{look.size}</span> : null}<span className="bp-qty">{amount}</span>{capacity === null ? <small>{vi ? 'chưa khai sức chứa' : 'no capacity set'}</small> : <span className="bp-bar" aria-hidden><i /></span>}</span>
            {rank ? <span className="bp-tag">{rank}</span> : null}
            {picked ? <span className="bp-tick" aria-hidden><Check /></span> : null}
          </>
        )}
      </button>
    )
  }

  return (
    <div
      className="bp-shelf"
      ref={shelf}
      role="group"
      aria-label={vi ? 'Các ô trong kệ' : 'Bins on this rack'}
      style={{ '--columns': rack.columns, '--tiers': rack.tiers.length } as React.CSSProperties}
      onKeyDown={move}
      onPointerOver={(event) => { if (event.pointerType === 'mouse') onHover((event.target as HTMLElement).closest<HTMLElement>('[data-cell]')?.dataset.cell ?? null) }}
      onPointerLeave={() => onHover(null)}
      onFocus={(event) => { if (event.target.matches(':focus-visible')) onHover(event.target.dataset.cell ?? null) }}
      onBlur={() => onHover(null)}
      onClick={(event) => { const id = (event.target as HTMLElement).closest<HTMLElement>('[data-cell]')?.dataset.cell; if (id) onPick(id) }}
      onDoubleClick={(event) => { const id = (event.target as HTMLElement).closest<HTMLElement>('[data-cell]')?.dataset.cell; if (id) onConfirm(id) }}
    >
      {rack.tiers.map((row, index) => (
        <div className="bp-tier" key={rack.tierNos[index]}>
          <span className="bp-tier-no">{vi ? 'Tầng' : 'Tier'} <b>{rack.tierNos[index]}</b></span>
          <div className="bp-row">
            {groupRow(row, looks, emptyOnly).map((group) => (
              <div className="bp-group" key={group[0]!.bin.id} data-empty={isFree(group[0]!) || undefined} data-span={Math.min(3, group.length)} style={{ gridColumn: `${group[0]!.no} / span ${group[group.length - 1]!.no - group[0]!.no + 1}`, '--span': group[group.length - 1]!.no - group[0]!.no + 1 } as React.CSSProperties}>
                <GroupName cells={group} look={looks.get(group[0]!.bin.id)!} hidden={emptyOnly && !isFree(group[0]!)} width={columnWidth * group.length + 6 * (group.length - 1)} phone={phone} shortCode={shortCode} vi={vi} />
                {group.map((cell) => cellOf(cell, cell.no - group[0]!.no + 1))}
              </div>
            ))}
            {space?.tier === rack.tierNos[index] && row.length < rack.columns ? <span className="bp-room" style={{ gridColumn: `${(row[row.length - 1]?.no ?? 0) + 1} / -1` }}>{vi ? `Còn lắp được ${space.room} ô` : `Room for ${space.room} more bins`}</span> : null}
          </div>
        </div>
      ))}
    </div>
  )
})

function groupRow(row: Cell[], looks: Map<string, Look>, emptyOnly: boolean): Cell[][] {
  const out: Cell[][] = []
  const keyOf = (cell: Cell): string => {
    const look = looks.get(cell.bin.id)!
    if (emptyOnly && !isFree(cell)) return 'hidden'
    if (look.plannedOnly) return `trong|${look.type}`
    return look.product ? `${look.waiting ? 'cho' : 'sp'}|${look.product}|${look.name ?? ''}|${look.more > 0 ? cell.bin.id : ''}` : `o|${cell.bin.id}`
  }
  for (const cell of row) {
    const last = out[out.length - 1]
    const before = last?.[last.length - 1]
    if (last && before && before.no === cell.no - 1 && keyOf(before) === keyOf(cell)) last.push(cell)
    else out.push([cell])
  }
  return out
}

function GroupName({ cells, look, hidden, width, phone, shortCode, vi }: { cells: Cell[]; look: Look; hidden: boolean; width: number; phone: boolean; shortCode: boolean; vi: boolean }) {
  if (hidden) return <span className="bp-band is-hidden" aria-hidden />
  const empty = vi ? 'Trống' : 'Empty'
  const more = look.more > 0 ? <em>{vi ? `+${look.more} mã khác` : `+${look.more} more`}</em> : null
  if (look.plannedOnly) {
    // Thử câu đủ, câu ngắn, rồi chỉ còn "Trống": không để nhãn bị cắt giữa chữ.
    const options = look.type ? [vi ? `Trống, dành cho ${look.type}` : `Empty, for ${look.type}`, `${empty} · ${look.type}`] : []
    return (
      <span className="bp-band is-empty" aria-hidden>
        <b>{phone ? empty : (options.find((text) => textWidth(text, 13, 600) + 6 <= width) ?? empty)}</b>
        {phone && look.type ? <small>{look.type}</small> : null}
      </span>
    )
  }
  if (look.waiting) {
    const name = look.name ?? (look.product || look.code)
    const options = vi ? [`Đã gán, chưa có hàng · ${name}`, `Đã gán · ${name}`] : [`Assigned, no stock · ${name}`, `Assigned · ${name}`]
    const [short, full] = vi ? ['Đã gán', 'Đã gán, chưa có hàng'] : ['Assigned', 'Assigned, no stock']
    const fits = (text: string): boolean => textWidth(text, 13, 600) + 6 <= width
    return (
      <span className="bp-band is-waiting" aria-hidden>
        <b>{phone ? short : (options.find(fits) ?? (fits(full) ? full : short))}</b>
        {phone ? <small>{name}</small> : null}
        {more}
      </span>
    )
  }
  const product = look.product && look.name && (phone || (shortCode ? width >= 150 : cells.length > 2)) ? look.product : ''
  return (
    <span className={cn('bp-band', !look.name && 'is-code')} aria-hidden>
      <b>{look.name ?? (look.product || look.code)}</b>
      {product ? <small>{product}</small> : null}
      {more}
    </span>
  )
}
