import { Users } from 'lucide-react'
import type { ReactNode } from 'react'
import { Tooltip } from '../../components/ui/Tooltip'
import { cn } from '../../lib/cn'
import { groupPlatformsLabel } from './group-platforms'
import type { OrderGroup } from '../../types/order-groups'

/**
 * 20/12/2026 — cách hiển thị đơn gộp trên trang Nhóm đơn.
 * - Bảng: cột "Đơn" gồm số đơn còn xử lý, biểu tượng xếp chồng khi gộp ≥ 2 đơn, biểu tượng người
 *   màu vàng khi khác tên người nhận. Đơn hủy chỉ làm mờ / gạch số (màu đỏ đã nằm ở cột Trạng thái).
 * - Khung chi tiết: phần "Vì sao gộp" (trường trùng nhau giữa các đơn, BE trả `consolidation`).
 */

function countTooltipLines(group: OrderGroup, vi: boolean): string[] {
  const { activeOrderCount: active, orderCount: total, canceledOrderCount: canceled } = group
  const lines: string[] = []
  if (canceled > 0) {
    lines.push(
      active === 0
        ? vi ? (total === 1 ? 'Đã hủy cả đơn' : `Đã hủy cả ${String(total)} đơn`) : `All ${String(total)} orders canceled`
        : vi ? `${String(active)}/${String(total)} đơn còn xử lý, ${String(canceled)} đơn đã hủy` : `${String(active)} of ${String(total)} orders active, ${String(canceled)} canceled`,
    )
  } else if (active >= 2) {
    lines.push(vi ? `Gộp ${String(active)} đơn, lấy hàng chung một lượt` : `${String(active)} orders picked together`)
  }
  if ((group.consolidation?.platforms.length ?? 0) > 1) {
    lines.push(vi ? `Gộp đa sàn: ${groupPlatformsLabel(group)}` : `Multi-platform: ${groupPlatformsLabel(group)}`)
  }
  if (group.recipientNamesDiffer) {
    lines.push(
      vi
        ? `${String(group.recipientNames.length)} người nhận khác tên: ${group.recipientNames.join(', ')}`
        : `${String(group.recipientNames.length)} recipient names: ${group.recipientNames.join(', ')}`,
    )
  }
  return lines
}

/** Ô cột "Số đơn" của bảng nhóm: số trơn như main; nhóm có đơn hủy ghi số còn xử lý / tổng, hủy hết gạch số. */
export function OrderCountCell({ group, vi }: { group: OrderGroup; vi: boolean }) {
  const { activeOrderCount: active, orderCount: total, canceledOrderCount: canceled } = group
  const allCanceled = canceled > 0 && active === 0
  const lines = countTooltipLines(group, vi)
  const body = (
    <span className="inline-flex items-center justify-end gap-1">
      {allCanceled ? (
        <span className="tabular-nums text-ink-subtle line-through">{total}</span>
      ) : (
        <span className="tabular-nums text-ink">
          {active}
          {canceled > 0 ? <span className="text-xs text-ink-subtle">/{total}</span> : null}
        </span>
      )}
    </span>
  )
  if (lines.length === 0) return body
  return (
    <Tooltip content={<span className="block max-w-64">{lines.join(' · ')}</span>}>
      <span
        tabIndex={0}
        aria-label={lines.join('. ')}
        className="inline-flex rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        {body}
      </span>
    </Tooltip>
  )
}

/** Phần "Vì sao gộp" trong khung chi tiết. Nhóm còn 1 đơn thì chỉ hiện liên kết tách / gộp, nếu có. */
export function GroupReason({ group, vi, children }: { group: OrderGroup; vi: boolean; children?: ReactNode }) {
  const links = group.hasMaskedRecipientName || group.mergedIntoGroupId || group.splitFromGroupId
  // Đơn tải lỗi thì phần Đơn không có tên người nhận, nên hiện ở đây.
  const names = group.recipientNames
  if (group.activeOrderCount < 2) {
    if (!links && (group.orders.length > 0 || names.length === 0)) return null
    return (
      <div className="nt-links">
        {group.orders.length === 0 && names.length > 0 ? <p>{vi ? 'Người nhận: ' : 'Recipient: '}{names.join(', ')}</p> : null}
        {children}
      </div>
    )
  }
  const reason = group.consolidation
  const rows = [
    [vi ? 'SĐT' : 'Phone', reason?.sharedPhone],
    [vi ? 'Địa chỉ' : 'Address', reason?.sharedAddress],
    [vi ? 'Tỉnh/thành' : 'City', reason?.sharedCity],
  ].filter((row): row is [string, string] => Boolean(row[1]))
  return (
    <section className="nt-section">
      <h3>
        {vi ? `Vì sao gộp ${String(group.activeOrderCount)} đơn` : `Why ${String(group.activeOrderCount)} orders are grouped`}
      </h3>
      {rows.length > 0 ? (
        <>
          <p className="text-ink-muted">{vi ? 'Trùng các thông tin:' : 'Shared details:'}</p>
          <dl className="nt-shared">
            {rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <p className="text-ink-muted">
          {vi ? 'Gộp theo quy tắc gộp đơn của shop hoặc do người điều phối gộp tay.' : 'Grouped by the shop rules or by hand.'}
        </p>
      )}
      {names.length > 0 ? (
        <p className={cn('flex items-start gap-1.5', group.recipientNamesDiffer && 'font-medium text-warning')}>
          {group.recipientNamesDiffer ? <Users aria-hidden className="mt-0.5 size-4 shrink-0" /> : null}
          <span className="min-w-0 break-words">
            {group.recipientNamesDiffer ? (vi ? 'Khác tên người nhận: ' : 'Names differ: ') : vi ? 'Người nhận: ' : 'Recipient: '}
            {names.join(', ')}
          </span>
        </p>
      ) : null}
      {group.hasMaskedRecipientName ? (
        <p className="text-ink-subtle">
          {vi ? 'Có đơn bị sàn che tên nên không so được tên.' : 'Some names are masked by the marketplace.'}
        </p>
      ) : null}
      {links ? <div className="flex flex-wrap gap-1">{children}</div> : null}
    </section>
  )
}
