import { Boxes, Container, Package, PackageX, ScanLine, Shield, Truck, Warehouse, type LucideIcon } from 'lucide-react'
import { historyShippingLine, type HistoryItem } from '../../api/history.api'
import { historySentence, moneyChange } from '../../lib/history-view'
import { vnDateTime } from '../../lib/vn-day'
import type { Locale } from '../../context/portal-context-value'
import { activityStatusLabel, hideActivityIds } from '../../utils/activity-details'
import { Button } from '../ui/Button'

const ICONS: Record<string, LucideIcon> = {
  orders: Package,
  picking: ScanLine,
  packing: Boxes,
  shipping: Truck,
  returns: PackageX,
  warehouse: Warehouse,
  packaging_materials: Container,
  auth: Shield,
}

export function CategoryTag({ item }: { item: HistoryItem }) {
  const Icon = ICONS[item.category] ?? Package
  return (
    <span className="his-kind" data-kind={item.category}>
      <Icon className="size-4 shrink-0" aria-hidden />
      {item.categoryLabel}
    </span>
  )
}

/** Mã phiếu, mã nhóm, mã đơn không bị gãy giữa hai dòng. */
export function Sentence({ text }: { text: string }) {
  return text.split(/((?:RMA|NG|KA)-[\w-]+)/).map((part, index) =>
    index % 2 ? <span key={index} className="whitespace-nowrap">{part}</span> : part,
  )
}

export function HistoryRow({
  item,
  locale,
  active,
  showStatus,
  onOpen,
}: {
  item: HistoryItem
  locale: Locale
  active: boolean
  /** Dòng thời gian của một nhóm: hiện thêm trạng thái trước, sau và thông tin vận đơn. */
  showStatus: boolean
  onOpen: () => void
}) {
  const vi = locale === 'vi'
  const money = moneyChange(item, vi)
  const shipping = showStatus ? historyShippingLine(item) : null
  const before = item.fromStatus ? activityStatusLabel(item.fromStatus, locale) : ''
  const after = item.toStatus ? activityStatusLabel(item.toStatus, locale) : ''
  // Câu chính đã ghi đủ hai trạng thái thì không lặp lại ở dòng dưới.
  const told = item.summary.includes(`${before} → ${after}`)
  const photos = item.photoUrls?.length ?? 0
  return (
    <li>
      <Button data-his={item.id} variant="ghost" aria-current={active || undefined} className="his-row" onClick={onOpen}>
        <span className="his-time">{vnDateTime(item.occurredAt).slice(0, 5)}</span>
        <CategoryTag item={item} />
        <span className="his-main">
          <b><Sentence text={historySentence(item, vi)} /></b>
          <span className="his-sub">
            {item.actor?.name ? <span>{hideActivityIds(item.actor.name)}</span> : null}
            {item.skus.length > 0 ? <span className="font-mono">{hideActivityIds(item.skus.join(', '))}</span> : null}
            {showStatus && before && after && !told ? (
              <span>{before} {vi ? 'sang' : 'to'} {after}</span>
            ) : null}
            {shipping ? <span>{hideActivityIds(shipping).replaceAll(' · ', ', ')}</span> : null}
            {photos > 0 ? <span>{vi ? `${photos} ảnh` : `${photos} photos`}</span> : null}
          </span>
        </span>
        {money ? (
          <span className="his-money">
            <span>{vi ? 'Sửa tiền' : 'Amount changed'}</span>
            <span><s>{money.from}</s><span className="sr-only"> {vi ? 'thành' : 'to'} </span><span aria-hidden> → </span><b>{money.to}</b></span>
          </span>
        ) : null}
      </Button>
    </li>
  )
}
