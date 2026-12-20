import { Layers, Users } from 'lucide-react'
import type { ReactNode } from 'react'
import { Tooltip } from '../../components/ui/Tooltip'
import { cn } from '../../lib/cn'
import { groupPlatformsLabel } from './group-platforms'
import type { OrderGroup } from '../../types/order-groups'

/**
 * 20/12/2026 — cách hiển thị đơn gộp trên trang Nhóm đơn.
 * - Bảng: cột "Đơn" gồm số đơn còn xử lý, biểu tượng xếp chồng khi gộp ≥ 2 đơn, biểu tượng người
 *   màu vàng khi khác tên người nhận. Đơn hủy chỉ làm mờ / gạch số (màu đỏ đã nằm ở cột Trạng thái).
 * - Khung chi tiết: hộp "Vì sao gộp" (trường trùng nhau giữa các đơn, BE trả `consolidation`).
 */

function countTooltipLines(group: OrderGroup, vi: boolean): string[] {
  const { activeOrderCount: active, orderCount: total, canceledOrderCount: canceled } = group
  const lines: string[] = []
  if (canceled > 0) {
    lines.push(
      active === 0
        ? vi ? `Đã hủy cả ${String(total)} đơn` : `All ${String(total)} orders canceled`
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

/**
 * Số đơn của nhóm. `withUnit` (21/12/2026): hiện kèm chữ "đơn", đặt ngay dưới mã nhóm trong bảng
 * (bỏ cột "Đơn" riêng để bảng gọn, không phải kéo ngang).
 */
export function OrderCountCell({ group, vi, withUnit = false }: { group: OrderGroup; vi: boolean; withUnit?: boolean }) {
  const { activeOrderCount: active, orderCount: total, canceledOrderCount: canceled } = group
  const allCanceled = canceled > 0 && active === 0
  const lines = countTooltipLines(group, vi)
  const body = (
    <span className={cn('inline-flex items-center gap-1', !withUnit && 'justify-end')}>
      {active >= 2 ? <Layers aria-hidden className="size-3.5 text-ink-subtle" /> : null}
      {allCanceled ? (
        <span className="tabular-nums text-ink-subtle line-through">{total}</span>
      ) : (
        <span className="tabular-nums text-ink">
          {active}
          {canceled > 0 ? <span className="text-xs text-ink-subtle">/{total}</span> : null}
        </span>
      )}
      {withUnit ? <span className="text-ink-subtle">{vi ? 'đơn' : total === 1 ? 'order' : 'orders'}</span> : null}
      {group.recipientNamesDiffer ? <Users aria-hidden className="size-3.5 text-warning" /> : null}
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

/** Hộp "Vì sao gộp" trong khung chi tiết nhóm (nhóm còn ≥ 2 đơn hiệu lực). */
export function ConsolidationReasonBox({
  group,
  vi,
  children,
}: {
  group: OrderGroup
  vi: boolean
  /** Chỗ chèn nút / liên kết tách-gộp. */
  children?: ReactNode
}) {
  const reason = group.consolidation
  const active = group.activeOrderCount
  const multiPlatform = (reason?.platforms.length ?? 0) > 1
  const shared: string[] = []
  if (reason?.sharedPhone) shared.push(vi ? `SĐT ${reason.sharedPhone}` : `phone ${reason.sharedPhone}`)
  if (reason?.sharedAddress) shared.push(vi ? `địa chỉ ${reason.sharedAddress}` : `address ${reason.sharedAddress}`)
  if (reason?.sharedCity) shared.push(reason.sharedCity)
  if (reason?.sameName && group.recipientNames[0]) shared.push(vi ? `tên ${group.recipientNames[0]}` : `name ${group.recipientNames[0]}`)

  return (
    <div
      className={cn(
        'col-span-full rounded-md border p-2.5 text-xs',
        group.recipientNamesDiffer ? 'border-warning/40 bg-warning-soft/40' : 'border-line bg-surface-alt',
      )}
    >
      <p className="flex items-center gap-1.5 text-sm font-medium text-ink">
        <Layers aria-hidden className="size-4 text-ink-muted" />
        {vi ? `Gộp ${String(active)} đơn` : `${String(active)} orders grouped`}
        {multiPlatform ? <span className="font-normal text-ink-muted">· {groupPlatformsLabel(group)}</span> : null}
      </p>
      {shared.length > 0 ? (
        <p className="mt-1 text-ink-muted">
          {vi ? 'Gộp vì cùng ' : 'Grouped because they share '}
          {shared.map((part, index) => (
            <span key={part}>
              {index > 0 ? ', ' : ''}
              <span className="font-medium text-ink">{part}</span>
            </span>
          ))}
          .
        </p>
      ) : (
        <p className="mt-1 text-ink-muted">
          {vi ? 'Gộp theo quy tắc gộp đơn của shop hoặc do người điều phối gộp tay.' : 'Grouped by the shop rules or by hand.'}
        </p>
      )}
      {group.recipientNamesDiffer ? (
        <p className="mt-1 flex items-start gap-1 font-medium text-warning">
          <Users aria-hidden className="mt-px size-3.5 shrink-0" />
          {vi ? 'Khác tên người nhận: ' : 'Different recipient names: '}
          {group.recipientNames.join(' · ')}
        </p>
      ) : group.recipientNames[0] ? (
        <p className="mt-1 text-ink-muted">
          {vi ? 'Người nhận: ' : 'Recipient: '}
          <span className="text-ink">{group.recipientNames[0]}</span>
        </p>
      ) : null}
      {group.hasMaskedRecipientName ? (
        <p className="mt-1 text-ink-subtle">
          {vi ? 'Có đơn bị sàn che tên nên không so được tên.' : 'Some names are masked by the marketplace.'}
        </p>
      ) : null}
      <p className="mt-1 text-ink-subtle">
        {vi
          ? 'Lấy hàng chung một lượt; mỗi đơn vẫn có kiện và vận đơn riêng.'
          : 'Picked together; each order still gets its own parcel and shipment.'}
      </p>
      {children ? <div className="mt-1.5 flex flex-wrap gap-1">{children}</div> : null}
    </div>
  )
}
