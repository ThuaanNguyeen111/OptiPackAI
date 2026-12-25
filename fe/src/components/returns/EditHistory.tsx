import { vnDateTime } from '../../lib/vn-day'
import { money } from '../dashboard/overview-format'

export type AmountEdit = { fromVnd: number | null; toVnd: number | null; note: string | null; by: string | null; at: string | null }

/** Lịch sử sửa một số tiền, mới nhất trên cùng. `emptyText` là chữ thay cho số khi chưa có. */
export function EditHistory({ edits, emptyText, vi }: { edits: AmountEdit[]; emptyText: string; vi: boolean }) {
  if (edits.length === 0) return null
  const amount = (value: number | null): string => (value === null ? emptyText : money(value))
  return (
    <details className="ret-edits">
      <summary>{vi ? `Lịch sử sửa, ${edits.length} lần` : `Edited ${edits.length} times`}</summary>
      <ol>
        {edits.toReversed().map((edit, index) => (
          <li key={index}>
            <b>{amount(edit.fromVnd)} → {amount(edit.toVnd)}</b>
            <span>
              {[edit.by, edit.at ? vnDateTime(edit.at) : vi ? 'Không ghi giờ' : 'Time not recorded'].filter(Boolean).join(', ')}
            </span>
            {edit.note ? <span>{edit.note}</span> : null}
          </li>
        ))}
      </ol>
    </details>
  )
}
