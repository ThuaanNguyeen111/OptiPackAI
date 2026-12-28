import { useEffect, useRef, type ReactNode } from 'react'
import { Check, GlassWater, Layers2, TriangleAlert } from 'lucide-react'
import { isLineDone, pickLineName, traySentence, type PickLine, type PickTray } from '../../../lib/pick-line'
import { pickProgressLabel } from '../../../lib/pick-list-display'
import { lineCompleteEnough } from '../../../lib/express-shortage'
import { Button } from '../../ui/Button'

export type PickIssue = { kind: 'damaged' | 'missing'; quantity: number; disabled: boolean; title?: string; onHandle: () => void }
export type PickListRow = { line: PickLine; issue: PickIssue | null }

/** Danh sách món theo đường đi trong kho (thứ tự máy chủ trả về, không xếp lại). */
export function PickList({
  vi,
  rows,
  activeKey,
  trays,
  onSelect,
  complete,
  footer,
}: {
  vi: boolean
  rows: readonly PickListRow[]
  activeKey: string
  trays: readonly PickTray[]
  onSelect: (line: PickLine) => void
  /** Nút Hoàn tất ở đầu danh sách; bỏ trống khi không ở bước lấy hàng hoặc nút lớn đang hiện. */
  complete?: { disabled: boolean; onClick: () => void }
  footer?: ReactNode
}) {
  const list = useRef<HTMLOListElement>(null)
  const lines = rows.map((row) => row.line)
  const pickedCount = lines.filter((line) => lineCompleteEnough(line)).length
  const totalUnits = lines.reduce((sum, line) => sum + line.quantity, 0)
  const pickedUnits = lines.reduce((sum, line) => sum + line.qtyPicked, 0)
  const damaged = rows.filter((row) => row.issue?.kind === 'damaged').length

  function scrollTo(selector: string, focus: boolean): void {
    const box = list.current
    const row = box?.querySelector<HTMLElement>(selector)
    if (!box || !row) return
    // Chỉ cuộn khung danh sách; màn hẹp danh sách dài theo trang thì không kéo cả trang khỏi ô quét.
    if (box.scrollHeight > box.clientHeight + 1) {
      const top = row.offsetTop
      const seen = top >= box.scrollTop && top + row.offsetHeight <= box.scrollTop + box.clientHeight
      if (!seen || focus) box.scrollTop = top - box.clientHeight / 2 + row.offsetHeight / 2
    } else if (focus) {
      row.scrollIntoView?.({ block: 'center' })
    }
    if (focus) row.querySelector('button')?.focus({ preventScroll: true })
  }
  useEffect(() => {
    scrollTo('[data-active]', false)
  }, [activeKey])

  return (
    <section className="pk-list" aria-label={vi ? 'Danh sách lấy hàng' : 'Picking list'} data-footer={footer ? '' : undefined}>
      <header>
        <p>
          <b>
            {pickedCount}/{lines.length} {vi ? 'món' : 'items'}
          </b>
          <span>
            {pickedUnits}/{totalUnits} {vi ? 'cái' : 'units'}
          </span>
        </p>
        {damaged > 0 ? (
          <Button variant="link" size="sm" className="pk-list-damaged" onClick={() => scrollTo('[data-issue="damaged"]', true)}>
            {vi ? `${String(damaged)} món hỏng` : `${String(damaged)} damaged`}
          </Button>
        ) : null}
        {complete ? (
          <Button variant="secondary" size="sm" className="pk-list-complete" disabled={complete.disabled} onClick={complete.onClick}>
            {vi ? 'Hoàn tất lấy hàng' : 'Complete picking'}
          </Button>
        ) : null}
        <div
          className="pk-progress"
          role="progressbar"
          aria-label={pickProgressLabel({ vi, pickedCount, lineCount: lines.length, pickedUnits, totalUnits })}
          aria-valuemin={0}
          aria-valuemax={totalUnits}
          aria-valuenow={pickedUnits}
        >
          <i style={{ width: `${String(totalUnits > 0 ? Math.min(100, (pickedUnits / totalUnits) * 100) : 0)}%` }} />
        </div>
      </header>
      <ol ref={list}>
        {rows.map(({ line, issue }) => {
          const done = isLineDone(line)
          const active = line.key === activeKey
          const name = pickLineName(line)
          const manyBins = line.pick_plan.length > 1
          return (
            <li key={line.key} data-active={active || undefined} data-done={done || undefined} data-issue={issue?.kind}>
              {/* eslint-disable-next-line no-restricted-syntax -- cả dòng món là một nút hai dòng chữ, Button chung ép cao 36px và chữ đậm */}
              <button type="button" aria-pressed={active} title={[name, line.variation, line.sku, traySentence(line, trays, vi)].filter(Boolean).join('\n')} onClick={() => onSelect(line)}>
                <span className="pk-row">
                  <span className="pk-row-name">
                    {done ? <Check className="pk-row-check" aria-label={vi ? 'Đã xong' : 'Done'} /> : null}
                    <b data-code={line.name ? undefined : ''}>{name}</b>
                    {line.variation ? <small>{line.variation}</small> : null}
                    {manyBins ? <Layers2 className="pk-row-flag" role="img" aria-label={vi ? `Lấy ở ${String(line.pick_plan.length)} ô` : `${String(line.pick_plan.length)} bins`} /> : null}
                    {line.is_fragile ? <GlassWater className="pk-row-flag" role="img" aria-label={vi ? 'Hàng dễ vỡ' : 'Fragile'} /> : null}
                  </span>
                  <span className="pk-row-count">
                    {line.qtyPicked}/{line.quantity}
                  </span>
                </span>
                <span className="pk-row">
                  <span className="pk-row-bin">{line.bin_code}</span>
                  <span className="pk-row-trays">{traySentence(line, trays, vi)}</span>
                </span>
              </button>
              {issue ? (
                <p className="pk-row-issue">
                  <TriangleAlert aria-hidden />
                  <span>
                    {issue.kind === 'missing'
                      ? vi ? `Thiếu ${String(issue.quantity)} cái, chờ lấy bổ sung` : `${String(issue.quantity)} missing, waiting for stock`
                      : vi ? `Hỏng ${String(issue.quantity)} cái, chờ lấy món thay` : `${String(issue.quantity)} damaged, pick a replacement`}
                  </span>
                  <Button size="sm" variant="secondary" disabled={issue.disabled} title={issue.title} onClick={issue.onHandle}>
                    {vi ? 'Xử lý' : 'Handle'}
                  </Button>
                </p>
              ) : null}
            </li>
          )
        })}
      </ol>
      {footer}
    </section>
  )
}
