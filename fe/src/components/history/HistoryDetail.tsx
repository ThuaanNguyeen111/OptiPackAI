import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { HistoryItem } from '../../api/history.api'
import type { Locale } from '../../context/portal-context-value'
import { groupLabel, moneyChange } from '../../lib/history-view'
import { platformName } from '../../lib/platforms'
import { BOX_STATE_LABELS, INSPECTION_LABELS } from '../../lib/return-words'
import { vnDateTime } from '../../lib/vn-day'
import { formatActivityDetails, hideActivityIds } from '../../utils/activity-details'
import { PhotoThumbs } from '../ui/PhotoThumbs'

/** Chi tiết một thao tác. Dùng chung cho cột bên phải và ngăn trên màn hẹp. */
export function HistoryDetail({
  item,
  locale,
  groupHref,
  onOpenGroup,
}: {
  item: HistoryItem
  locale: Locale
  /** null: đang xem đúng nhóm này rồi. */
  groupHref: string | null
  onOpenGroup: () => void
}) {
  const vi = locale === 'vi'
  const lang = vi ? 'vi' : 'en'
  const money = moneyChange(item, vi)
  const info = item.returnInfo
  const { fields } = formatActivityDetails(
    { fromStatus: item.fromStatus, toStatus: item.toStatus, quantity: item.quantity, ...item.details },
    locale,
    false,
  )
  const facts: { key: string; label: string; value: ReactNode }[] = []
  if (info) {
    const list = (values: ReactNode[]) => values.map((value, index) => <span key={index} className="block">{value}</span>)
    facts.push(
      { key: 'rma', label: vi ? 'Phiếu' : 'Slip', value: <span className="font-mono text-xs">{info.rmaCode}</span> },
      { key: 'type', label: vi ? 'Loại phiếu' : 'Slip type', value: info.typeLabel },
      {
        key: 'order',
        label: vi ? 'Đơn' : 'Order',
        value: <>{info.orderCodes.length ? <span className="font-mono text-xs">{info.orderCodes.join(', ')}</span> : vi ? 'Chưa có mã' : 'No code'}{info.platform ? <span className="text-ink-muted">, {platformName(info.platform) || info.platform}</span> : null}</>,
      },
      { key: 'items', label: vi ? 'Sản phẩm' : 'Items', value: list(info.items.map((row) => <>{row.name ?? row.sku}{row.variation ? `, ${row.variation}` : ''} × {row.quantity}{row.name ? <span className="block font-mono text-xs text-ink-subtle">{row.sku}</span> : null}</>)) },
      { key: 'reason', label: vi ? 'Lý do' : 'Reason', value: [...new Set(info.items.map((row) => row.reasonLabel).filter(Boolean))].join(', ') },
    )
    if (info.inspection) {
      const several = info.inspection.length > 1
      facts.push(
        {
          key: 'inspection',
          label: vi ? 'Kết quả kiểm' : 'Inspection',
          value: list(info.inspection.map((row) => `${several ? `${info.items.find((sold) => sold.sku === row.sku)?.name ?? row.sku} × ${row.quantity}: ` : ''}${INSPECTION_LABELS[row.result]?.[lang] ?? row.result}`)),
        },
        { key: 'box', label: vi ? 'Khách gửi về bằng' : 'Sent back in', value: info.boxState ? (BOX_STATE_LABELS[info.boxState]?.[lang] ?? info.boxState) : vi ? 'Chưa ghi' : 'Not recorded' },
      )
    }
  }
  facts.push(...fields)
  if (!fields.some((field) => field.key.startsWith('sku')) && !info && item.skus.length > 0) {
    facts.push({ key: 'skus', label: 'SKU', value: <span className="font-mono text-xs">{hideActivityIds(item.skus.join(', '))}</span> })
  }
  facts.push(
    { key: 'actor', label: vi ? 'Người làm' : 'By', value: item.actor?.name ? hideActivityIds(item.actor.name) : vi ? 'Không ghi' : 'Not recorded' },
    { key: 'at', label: vi ? 'Lúc' : 'At', value: vnDateTime(item.occurredAt) || (vi ? 'Không ghi giờ' : 'Time not recorded') },
  )

  return (
    <div className="his-detail">
      {money ? (
        <dl className="his-change">
          <div><dt>{vi ? 'Số cũ' : 'Before'}</dt><dd>{money.from}</dd></div>
          <div><dt>{vi ? 'Số mới' : 'After'}</dt><dd>{money.to}</dd></div>
        </dl>
      ) : null}
      <dl className="his-facts">
        {facts.map((fact) => fact.value ? <div key={fact.key}><dt>{fact.label}</dt><dd>{fact.value}</dd></div> : null)}
      </dl>
      {item.photoUrls?.length ? (
        <div className="mt-3">
          <h3 className="mb-1.5 text-sm font-semibold">{vi ? 'Ảnh kiện' : 'Parcel photos'}</h3>
          <PhotoThumbs urls={item.photoUrls} alt={vi ? 'Ảnh kiện' : 'Parcel photo'} size="h-14 w-14" />
        </div>
      ) : null}
      {item.orderGroupId && groupHref ? (
        <Link
          to={groupHref}
          onClick={onOpenGroup}
          aria-label={vi ? `Xem dòng thời gian của nhóm ${groupLabel(item.orderGroupCode, item.orderGroupId)}` : `View timeline of group ${groupLabel(item.orderGroupCode, item.orderGroupId)}`}
          className="mt-4 inline-flex h-9 w-full items-center justify-center gap-2 rounded-md border border-frame bg-surface px-3.5 text-sm font-semibold text-ink hover:bg-surface-alt focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {vi ? 'Xem nhóm' : 'View group'} <span className="font-mono text-xs">{groupLabel(item.orderGroupCode, item.orderGroupId)}</span>
        </Link>
      ) : null}
    </div>
  )
}
