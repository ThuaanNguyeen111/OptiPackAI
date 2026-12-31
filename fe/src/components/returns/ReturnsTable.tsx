import type { KeyboardEvent } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { RETURN_REFUND_LABELS, RETURN_TYPE_LABELS, type ReturnListResult, type ReturnRequest, type ReturnTab } from '@optipack/ops-core/returns'
import { missingLossText } from '../../lib/return-cost'
import { waitingText } from '../../lib/parcel-decision'
import { slipTitle } from '../../lib/returns-view'
import { vnDateTime } from '../../lib/vn-day'
import { displayRef } from '../../utils/displayRef'
import { money, vnd } from '../dashboard/overview-format'
import { Button } from '../ui/Button'
import { HelpTip } from '../ui/HelpTip'
import { StatusBadge } from '../ui/StatusBadge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'
import { returnsHelp } from './returns-help'

const GROUPS: Record<ReturnTab, { vi: string; en: string }> = {
  need_action: { vi: 'Cần xử lý', en: 'Needs action' },
  warehouse: { vi: 'Kho đang xử lý', en: 'At the warehouse' },
  done: { vi: 'Đã xong', en: 'Done' },
}

/** Lên, xuống để đi giữa các phiếu mà không phải Tab qua từng nút. */
function moveFocus(event: KeyboardEvent<HTMLTableSectionElement>): void {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-slip]'))
  const next = rows[rows.indexOf(event.target as HTMLElement) + (event.key === 'ArrowDown' ? 1 : -1)]
  if (!rows.includes(event.target as HTMLElement) || !next) return
  event.preventDefault()
  next.focus()
}

export function ReturnsTable({
  data,
  vi,
  seesMoney,
  grouped,
  groupCounts,
  lossSort,
  onSortLoss,
  openId,
  onOpen,
}: {
  data: ReturnListResult
  vi: boolean
  /** false: không vẽ cột nào về tiền lỗ, kể cả cột trống. */
  seesMoney: boolean
  /** Chia nhóm theo việc cần làm. */
  grouped: boolean
  groupCounts: Record<ReturnTab, number> | null
  lossSort: 'loss_desc' | 'loss_asc' | null
  onSortLoss: () => void
  openId: string | null
  onOpen: (id: string) => void
}) {
  const lang = vi ? 'vi' : 'en'
  const help = returnsHelp(vi)
  const explain = vi ? 'Giải thích' : 'Explain'
  const columns = seesMoney ? 7 : 6

  const row = (slip: ReturnRequest) => {
    const first = slip.items[0]
    const loss = slip.cost ? missingLossText(slip.cost) : null
    const failed = slip.type === 'exchange' && slip.replacementStatus === 'failed'
    return (
      <TableRow key={slip.id} className="ret-row" selected={slip.id === openId}>
        <TableCell className="ret-name">
          <Button data-slip={slip.id} variant="ghost" aria-haspopup="dialog" className="ret-open" onClick={() => onOpen(slip.id)}>
            {slipTitle(slip, vi)}
          </Button>
          <span className="ret-sub">
            {first ? <span>{first.variation ? `${first.variation} ` : ''}× {first.quantity}</span> : null}
            <span className="font-mono">{displayRef(slip.rmaCode)}</span>
            <span className="font-mono">{displayRef(slip.orderGroupCode)}</span>
          </span>
        </TableCell>
        <TableCell>
          {[...new Set(slip.items.map((item) => item.reasonLabel || item.reasonCode))].join(', ')}
          {failed ? <b className="block text-xs text-danger">{vi ? 'Chưa tạo được đơn thay thế' : 'Replacement not created'}</b> : null}
        </TableCell>
        <TableCell className="text-ink-muted">{RETURN_TYPE_LABELS[slip.type]?.[lang] ?? slip.type}</TableCell>
        <TableCell>
          <StatusBadge domain="return" status={slip.status} locale={lang} />
          {slip.status === 'waiting_decision' && slip.parcel ? <span className="gl-days" data-late={slip.parcel.waitingDays >= 3 || undefined}>{waitingText(slip.parcel.waitingDays, vi)}</span> : null}
        </TableCell>
        <TableCell numeric>
          {typeof slip.refundAmount === 'number' ? <b className="block">{money(slip.refundAmount)}</b> : null}
          <span className="block text-xs text-ink-subtle">
            {slip.type === 'return_refund' && slip.status === 'closed' && slip.refundState === 'none'
              ? vi ? 'Hàng về bị hỏng' : 'Came back damaged'
              : RETURN_REFUND_LABELS[slip.refundState ?? 'none'][lang]}
          </span>
        </TableCell>
        {seesMoney ? (
          <TableCell numeric>
            {!slip.cost ? null : loss ? (
              <span className="text-ink-subtle">{loss[lang]}</span>
            ) : (
              <>
                <b className={slip.cost.totalVnd ? 'block text-danger' : 'block'}>{money(slip.cost.totalVnd ?? 0)}</b>
                {slip.cost.estimated ? <span className="block text-xs text-ink-subtle">{vi ? 'Ước tính' : 'Estimate'}</span> : null}
              </>
            )}
          </TableCell>
        ) : null}
        <TableCell numeric className="text-ink-muted">
          {slip.createdAt ? <><span className="block">{vnDateTime(slip.createdAt).slice(6)}</span><span className="block text-xs text-ink-subtle">{vnDateTime(slip.createdAt).slice(0, 5)}</span></> : vi ? 'Không ghi' : 'Not recorded'}
        </TableCell>
      </TableRow>
    )
  }

  return (
    <Table className="ret-table" aria-label={vi ? 'Phiếu trả hàng' : 'Return slips'}>
      <TableHeader>
        <TableRow>
          <TableHead>{vi ? 'Sản phẩm' : 'Item'}</TableHead>
          <TableHead>{vi ? 'Lý do' : 'Reason'}</TableHead>
          <TableHead>{vi ? 'Loại' : 'Type'}</TableHead>
          <TableHead>{vi ? 'Trạng thái' : 'Status'}</TableHead>
          <TableHead numeric>{vi ? 'Tiền hoàn (₫)' : 'Refund (₫)'}</TableHead>
          {seesMoney ? (
            <TableHead numeric aria-sort={lossSort === 'loss_desc' ? 'descending' : lossSort === 'loss_asc' ? 'ascending' : 'none'}>
              <Button variant="link" size="sm" className="text-xs text-ink" onClick={onSortLoss}>
                {vi ? 'Tổng lỗ (₫)' : 'Total loss (₫)'}
                {lossSort === 'loss_desc' ? <ArrowDown aria-hidden /> : lossSort === 'loss_asc' ? <ArrowUp aria-hidden /> : null}
              </Button>
              <HelpTip help={help.totalLoss} label={explain} />
            </TableHead>
          ) : null}
          <TableHead numeric>{vi ? 'Ngày tạo' : 'Created'}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody onKeyDown={moveFocus}>
        {data.items.flatMap((slip, index) => {
          const tab = slip.tab ?? null
          if (!grouped || !tab || tab === data.items[index - 1]?.tab) return [row(slip)]
          return [
            <TableRow key={`group-${tab}`} className="ret-group">
              <TableCell colSpan={columns}>
                {GROUPS[tab][lang]}
                {groupCounts ? <span> {groupCounts[tab]}</span> : null}
              </TableCell>
            </TableRow>,
            row(slip),
          ]
        })}
      </TableBody>
    </Table>
  )
}

/** Dòng tổng của mọi phiếu khớp bộ lọc, không chỉ trang đang xem. */
export function ReturnsTotals({ totals, vi }: { totals: NonNullable<ReturnListResult['totals']>; vi: boolean }) {
  const help = returnsHelp(vi)
  const explain = vi ? 'Giải thích' : 'Explain'
  return (
    <div className="ret-totals">
      {totals.countedCount > 0 ? <p>
        <span>{vi ? `Tổng lỗ của ${totals.countedCount} phiếu` : `Total loss of ${totals.countedCount} slips`}</span>
        <b className={totals.lossVnd ? 'text-danger' : undefined}>{vnd(totals.lossVnd)}</b>
      </p> : null}
      <p>
        <span>{vi ? 'Đã hoàn khách' : 'Refunded'}</span>
        <b>{vnd(totals.refundedVnd)}</b>
      </p>
      {totals.notCountedCount > 0 ? (
        <p>
          <span>{vi ? `${totals.notCountedCount} phiếu chưa tính` : `${totals.notCountedCount} not calculated`}<HelpTip help={help.notCalculated} label={explain} /></span>
        </p>
      ) : null}
      {totals.notApplicableCount > 0 ? (
        <p><span>{vi ? `${totals.notApplicableCount} phiếu chưa áp dụng (Lazada, Tiki)` : `${totals.notApplicableCount} not applicable (Lazada, Tiki)`}</span></p>
      ) : null}
    </div>
  )
}
