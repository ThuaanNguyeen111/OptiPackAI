import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronDown, GlassWater, Layers2, TriangleAlert, X } from 'lucide-react'
import { isLineDone, pickLineName, traySentence, type PickLine, type PickTray } from '../../../lib/pick-line'
import { pickProgressLabel } from '../../../lib/pick-list-display'
import { lineCompleteEnough } from '../../../lib/express-shortage'
import { Button } from '../../ui/Button'
import { PickList, type PickListRow } from './PickList'
import { useStops } from './use-stops'

type Props = { vi: boolean; rows: readonly PickListRow[]; activeKey: string; trays: readonly PickTray[]; onSelect: (line: PickLine) => void; complete?: { disabled: boolean; onClick: () => void } }

function pickTotals(rows: readonly PickListRow[]) {
  const lines = rows.map((row) => row.line)
  return {
    count: lines.length,
    picked: lines.filter((line) => lineCompleteEnough(line)).length,
    units: lines.reduce((sum, line) => sum + line.quantity, 0),
    pickedUnits: lines.reduce((sum, line) => sum + line.qtyPicked, 0),
    damaged: rows.filter((row) => row.issue?.kind === 'damaged').length,
    missing: rows.filter((row) => row.issue?.kind === 'missing').length,
  }
}

function Progress({ vi, rows }: { vi: boolean; rows: readonly PickListRow[] }) {
  const t = pickTotals(rows)
  return (
    <div className="pk-progress" role="progressbar" aria-label={pickProgressLabel({ vi, pickedCount: t.picked, lineCount: t.count, pickedUnits: t.pickedUnits, totalUnits: t.units })} aria-valuemin={0} aria-valuemax={t.units} aria-valuenow={t.pickedUnits}>
      <i style={{ transform: `scaleX(${String(t.units > 0 ? Math.min(1, t.pickedUnits / t.units) : 0)})` }} />
    </div>
  )
}

/** Các chặng đi lấy nằm thành một dải phía trên kệ, đúng thứ tự máy chủ trả về. */
export function PickStrip({ vi, rows, activeKey, trays, onSelect, complete }: Props) {
  const t = pickTotals(rows)
  const [open, setOpen] = useState(false)
  const few = rows.length <= 2
  const { track, show } = useStops(rows.length)
  const first = useRef(true)
  const active = rows.findIndex((row) => row.line.key === activeKey)
  useLayoutEffect(() => {
    show(active, !first.current)
    first.current = false
  }, [active, show])
  return (
    <section className="pk-strip" data-few={few || undefined} aria-label={vi ? 'Danh sách lấy hàng' : 'Picking list'}>
      <div className="pk-strip-sum">
        <p>
          <b>
            {t.picked}/{t.count} {vi ? 'món' : 'items'}
          </b>
          <span>
            {t.pickedUnits}/{t.units} {vi ? 'cái' : 'units'}
          </span>
        </p>
        <Progress vi={vi} rows={rows} />
        <p className="pk-strip-links">
          {few ? null : (
            <Button variant="link" size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              {vi ? `Xem cả ${String(t.count)} món` : `See all ${String(t.count)}`}
              <ChevronDown aria-hidden data-open={open || undefined} />
            </Button>
          )}
          {t.damaged + t.missing > 0 ? (
            <Button variant="link" size="sm" className="pk-list-damaged" onClick={() => show(rows.findIndex((row) => row.issue), true)}>
              {t.damaged > 0 ? (vi ? `${String(t.damaged)} món hỏng` : `${String(t.damaged)} damaged`) : vi ? `${String(t.missing)} món thiếu` : `${String(t.missing)} missing`}
            </Button>
          ) : null}
        </p>
      </div>
      <ol ref={track} tabIndex={-1}>
        {rows.map(({ line, issue }, i) => {
          const done = isLineDone(line)
          const name = pickLineName(line)
          const zone = line.zone_code !== rows[i - 1]?.line.zone_code ? line.zone_code : ''
          return (
            <li key={line.key} data-active={line.key === activeKey || undefined} data-done={done || undefined} data-issue={issue?.kind} data-zone={(i > 0 && zone !== '') || undefined}>
              {/* eslint-disable-next-line no-restricted-syntax -- cả chặng là một nút hai dòng chữ, Button chung ép cao 36px và chữ đậm */}
              <button type="button" aria-pressed={line.key === activeKey} title={[name, line.variation, line.sku, traySentence(line, trays, vi)].filter(Boolean).join('\n')} onClick={() => onSelect(line)}>
                <span className="pk-stop-top">
                  {done ? <Check className="pk-row-check" aria-label={vi ? 'Đã xong' : 'Done'} /> : null}
                  <span className="pk-row-bin">{line.bin_code}</span>
                  {line.pick_plan.length > 1 ? <Layers2 role="img" aria-label={vi ? `Lấy ở ${String(line.pick_plan.length)} ô` : `${String(line.pick_plan.length)} bins`} /> : null}
                  {line.is_fragile ? <GlassWater role="img" aria-label={vi ? 'Hàng dễ vỡ' : 'Fragile'} /> : null}
                  <span className="pk-row-count">
                    {line.qtyPicked}/{line.quantity}
                  </span>
                </span>
                <span className="pk-stop-name">
                  <b data-code={line.name ? undefined : ''}>{name}</b>
                  {line.variation ? <small>{line.variation}</small> : null}
                </span>
                {issue ? null : <span className="pk-stop-trays">{traySentence(line, trays, vi)}</span>}
              </button>
              {issue ? (
                <p className="pk-stop-issue">
                  <TriangleAlert aria-hidden />
                  <span>{issue.kind === 'missing' ? (vi ? `Thiếu ${String(issue.quantity)}` : `${String(issue.quantity)} missing`) : vi ? `Hỏng ${String(issue.quantity)}` : `${String(issue.quantity)} damaged`}</span>
                  <Button size="sm" variant="secondary" disabled={issue.disabled} title={issue.title} onClick={issue.onHandle}>
                    {vi ? 'Xử lý' : 'Handle'}
                  </Button>
                </p>
              ) : null}
            </li>
          )
        })}
      </ol>
      {complete && !complete.disabled ? (
        <Button variant="secondary" className="pk-strip-complete" onClick={complete.onClick}>
          {vi ? 'Hoàn tất lấy hàng' : 'Complete picking'}
        </Button>
      ) : null}
      {open ? (
        <ListSheet onClose={() => setOpen(false)} vi={vi}>
          <PickList vi={vi} rows={rows} activeKey={activeKey} trays={trays} onSelect={(line) => { setOpen(false); onSelect(line) }} {...(complete ? { complete } : {})} />
        </ListSheet>
      ) : null}
    </section>
  )
}

/** Bảng đủ món, đè lên kệ nên mở ra không đẩy gì. Bấm ra ngoài hoặc Esc thì đóng. */
function ListSheet({ vi, onClose, children }: { vi: boolean; onClose: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    const away = (e: PointerEvent): void => {
      if (!(e.target as HTMLElement).closest('.pk-sheet, .pk-strip-links')) onClose()
    }
    document.addEventListener('keydown', key)
    document.addEventListener('pointerdown', away)
    return () => {
      document.removeEventListener('keydown', key)
      document.removeEventListener('pointerdown', away)
    }
  }, [onClose])
  return (
    <div ref={box} className="pk-sheet">
      {children}
      <Button variant="ghost" iconOnly size="sm" className="pk-sheet-close" aria-label={vi ? 'Đóng danh sách' : 'Close list'} onClick={onClose}>
        <X />
      </Button>
    </div>
  )
}
