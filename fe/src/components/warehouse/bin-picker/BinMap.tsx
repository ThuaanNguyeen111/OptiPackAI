import { memo, useMemo, useRef } from 'react'
import { aisleNo, bayNo, rackTitle, sideName } from './bin-text'
import { isGoodFit, type Cell, type Fit, type Rack } from './bin-rules'

/** Dừng chuột ngần này mới xem trước, để đi ngang các kệ khác không làm đổi kệ. */
const DWELL_MS = 160

type Shapes = { full: string; part: string; frame: string; empty: string; good: string; over: string; counts: { empty: number; good: number } }

const box = (x: number, y: number, w: number, h: number): string => `M${x} ${y}h${w}v${h}h${-w}z`

function shapesOf(rack: Rack, fits: Map<string, Fit> | null, emptyOnly: boolean): Shapes {
  const s: Shapes = { full: '', part: '', frame: '', empty: '', good: '', over: '', counts: { empty: 0, good: 0 } }
  rack.tiers.forEach((row, line) => {
    for (const cell of row) {
      const x = (cell.no - 1) * 10 + 0.9
      const y = line * 10 + 1
      const good = fits !== null && isGoodFit(fits.get(cell.bin.id), cell)
      if (cell.stock === 0) s.counts.empty += 1
      if (good) { s.counts.good += 1; s.good += box(x, y, 8.2, 8); continue }
      if (cell.stock === 0) { s.empty += box(x, y, 8.2, 8) + box(x + 1.3, y + 1.3, 5.6, 5.4); continue }
      if (emptyOnly) { s.frame += box(x, y, 8.2, 8); continue }
      const rate = cell.bin.capacity ? Math.min(1, cell.stock / cell.bin.capacity) : 0.5
      if (rate >= 1) s.full += box(x, y, 8.2, 8)
      else { s.frame += box(x, y, 8.2, 8); s.part += box(x, y + 8 * (1 - rate), 8.2, 8 * rate) }
      if (cell.bin.capacity && cell.stock > cell.bin.capacity) s.over += box(x, y, 8.2, 2.2)
    }
  })
  return s
}

const MiniRack = memo(function MiniRack({ rack, fits, emptyOnly, active, pinned, draft, vi, tab, onPick }: { rack: Rack; fits: Map<string, Fit> | null; emptyOnly: boolean; active: boolean; pinned: boolean; draft: Cell | null; vi: boolean; tab: boolean; onPick: (key: string) => void }) {
  const s = useMemo(() => shapesOf(rack, fits, emptyOnly), [rack, fits, emptyOnly])
  const [count, word] = s.counts.good > 0 ? [s.counts.good, vi ? 'ô hợp' : 'match'] : [s.counts.empty, vi ? 'trống' : 'empty']
  return (
    // eslint-disable-next-line no-restricted-syntax -- cả hình kệ nhỏ là một nút, Button chung ép cao 36px
    <button
      type="button"
      className="bp-mini"
      data-rack={rack.key}
      data-active={active || undefined}
      data-pinned={pinned || undefined}
      data-good={s.counts.good > 0 || undefined}
      aria-pressed={pinned}
      tabIndex={tab ? 0 : -1}
      style={{ gridColumn: rack.legacy ? undefined : rack.no, '--tiers': rack.tiers.length } as React.CSSProperties}
      aria-label={`${rackTitle(rack, vi)}. ${vi ? `${rack.cells.length} ô, ${s.counts.empty} ô trống` : `${rack.cells.length} bins, ${s.counts.empty} empty`}${fits ? (vi ? `, ${s.counts.good} ô hợp` : `, ${s.counts.good} matching`) : ''}`}
      onClick={() => onPick(rack.key)}
    >
      <span className="bp-mini-head"><b>{rack.legacy ? null : <u>{vi ? 'Kệ ' : 'Rack '}</u>}{rack.legacy ? `${rack.aisle}-${bayNo(rack.no)}` : bayNo(rack.no)}</b>{count > 0 ? <i>{count}<span> {word}</span></i> : null}</span>
      <svg viewBox={`0 0 ${rack.columns * 10} ${rack.tiers.length * 10}`} preserveAspectRatio="none" aria-hidden>
        <path className="m-full" d={s.full} /><path className="m-frame" d={s.frame} /><path className="m-part" d={s.part} /><path className="m-over" d={s.over} />
        <path className="m-empty" fillRule="evenodd" d={s.empty} /><path className="m-good" d={s.good} />
        {draft ? <path className="m-draft" d={box((draft.no - 1) * 10 + 0.3, rack.tierNos.indexOf(draft.tier) * 10 + 0.3, 9.4, 9.4)} /> : null}
      </svg>
    </button>
  )
})

/** Sơ đồ mọi kệ của một khu: mỗi lối đi là hai hàng kệ nhìn nhau. */
export const BinMap = memo(function BinMap({ racks, fits, emptyOnly, activeKey, pinned, draft, vi, onPreview, onPick }: { racks: Rack[]; fits: Map<string, Fit> | null; emptyOnly: boolean; activeKey: string | null; pinned: boolean; draft: Cell | null; vi: boolean; onPreview: (key: string) => void; onPick: (key: string) => void }) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const aisles = useMemo(() => {
    const map = new Map<string, Rack[]>()
    for (const rack of racks) map.set(rack.legacy ? '' : rack.aisle, [...(map.get(rack.legacy ? '' : rack.aisle) ?? []), rack])
    return [...map.entries()].sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b, 'en', { numeric: true })))
  }, [racks])
  const bays = Math.max(3, ...racks.map((rack) => (rack.legacy ? 0 : rack.no)))
  const active = racks.some((rack) => rack.key === activeKey) ? activeKey : racks[0]?.key
  const mini = (rack: Rack) => <MiniRack key={rack.key} rack={rack} fits={fits} emptyOnly={emptyOnly} active={rack.key === activeKey} pinned={pinned && rack.key === activeKey} draft={draft?.rackKey === rack.key ? draft : null} vi={vi} tab={rack.key === active} onPick={onPick} />
  return (
    <div
      className="bp-map"
      data-dense={aisles.length > 3 || undefined}
      role="group"
      aria-label={vi ? 'Sơ đồ kệ của khu' : 'Racks in this zone'}
      style={{ '--bays': bays } as React.CSSProperties}
      onPointerMove={(event) => {
        if (event.pointerType !== 'mouse') return
        clearTimeout(timer.current)
        const key = (event.target as HTMLElement).closest<HTMLElement>('[data-rack]')?.dataset.rack
        if (key) timer.current = setTimeout(() => onPreview(key), DWELL_MS)
      }}
      onPointerLeave={() => clearTimeout(timer.current)}
      onKeyDown={(event) => {
        const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 1, ArrowUp: -1 }[event.key]
        if (!step) return
        event.preventDefault()
        const all = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-rack]')]
        const at = all.indexOf(document.activeElement as HTMLElement)
        const here = all[at]?.getBoundingClientRect()
        const next = /Left|Right/.test(event.key) || !here
          ? all[at + step]
          : all.filter((el) => (el.getBoundingClientRect().top - here.top) * step > 4).sort((a, b) => { const d = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return Math.abs(r.top - here.top) * 10 + Math.abs(r.left - here.left) }; return d(a) - d(b) })[0]
        next?.focus()
        if (next?.dataset.rack) onPick(next.dataset.rack)
      }}
    >
      {aisles.map(([aisle, list]) =>
        aisle === '' ? (
          <section className="bp-aisle bp-aisle-old" key="old">
            <h4>{vi ? 'Kệ mã kiểu cũ' : 'Racks with old codes'}</h4>
            <div className="bp-old">{list.map(mini)}</div>
          </section>
        ) : (
          <section className="bp-aisle" key={aisle}>
            {(['T', 'P'] as const).map((side) => (
              <div className="bp-side" data-side={side} key={side}><span>{sideName(side, vi)}</span><div>{list.filter((rack) => rack.side === side).map(mini)}</div></div>
            ))}
            <h4>{vi ? `Lối ${aisleNo(aisle)}` : `Aisle ${aisleNo(aisle)}`}</h4>
          </section>
        ),
      )}
    </div>
  )
})
