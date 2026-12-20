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
  const rows: Array<{ label: string; value: string }> = []
  if (reason?.sharedPhone) rows.push({ label: vi ? 'SĐT' : 'Phone', value: reason.sharedPhone })
  if (reason?.sharedAddress) rows.push({ label: vi ? 'Địa chỉ' : 'Address', value: reason.sharedAddress })
  if (reason?.sharedCity) rows.push({ label: vi ? 'Tỉnh/thành' : 'City', value: reason.sharedCity })
  const names = group.recipientNames

  // 21/12/2026 — trình bày dạng bảng nhỏ: tiêu đề 1 dòng, sàn dòng dưới, mỗi trường trùng 1 hàng nhãn / giá trị.
  return (
    <div
      className={cn(
        'col-span-full overflow-hidden rounded-md border text-xs',
        group.recipientNamesDiffer ? 'border-warning/40' : 'border-line',
      )}
    >
      <div className={cn('px-3 py-2', group.recipientNamesDiffer ? 'bg-warning-soft/50' : 'bg-surface-alt')}>
        <p className="flex items-center gap-1.5 whitespace-nowrap text-sm font-semibold text-ink">
          <Layers aria-hidden className="size-4 shrink-0 text-ink-muted" />
          {vi ? `Gộp ${String(active)} đơn` : `${String(active)} orders grouped`}
        </p>
        {multiPlatform ? <p className="mt-0.5 pl-[22px] text-ink-muted">{groupPlatformsLabel(group)}</p> : null}
      </div>
      <div className="space-y-2 px-3 py-2.5">
        {rows.length > 0 ? (
          <div>
            <p className="mb-1 text-ink-subtle">{vi ? 'Các đơn trùng nhau ở' : 'Shared by all orders'}</p>
            <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-2 gap-y-1">
              {rows.map((row) => (
                <div key={row.label} className="contents">
                  <dt className="text-ink-subtle">{row.label}</dt>
                  <dd className="break-words font-medium text-ink">{row.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        ) : (
          <p className="text-ink-muted">
            {vi ? 'Gộp theo quy tắc gộp đơn của shop hoặc do người điều phối gộp tay.' : 'Grouped by the shop rules or by hand.'}
          </p>
        )}
        {names.length > 0 ? (
          <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-2">
            <span className={cn('flex items-start gap-1', group.recipientNamesDiffer ? 'font-medium text-warning' : 'text-ink-subtle')}>
              {group.recipientNamesDiffer ? <Users aria-hidden className="mt-px size-3.5 shrink-0" /> : null}
              {group.recipientNamesDiffer ? (vi ? 'Khác tên' : 'Names differ') : vi ? 'Người nhận' : 'Recipient'}
            </span>
            <ul className="space-y-0.5 font-medium text-ink">
              {names.map((name) => (
                <li key={name} className="break-words">{name}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {group.hasMaskedRecipientName ? (
          <p className="text-ink-subtle">
            {vi ? 'Có đơn bị sàn che tên nên không so được tên.' : 'Some names are masked by the marketplace.'}
          </p>
        ) : null}
      </div>
      <p className="border-t border-line px-3 py-2 text-ink-subtle">
        {vi
          ? 'Lấy hàng chung một lượt; mỗi đơn vẫn có kiện và vận đơn riêng.'
          : 'Picked together; each order still gets its own parcel and shipment.'}
      </p>
      {children ? <div className="flex flex-wrap gap-1 border-t border-line px-3 py-2">{children}</div> : null}
    </div>
  )
}
