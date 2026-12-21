import type { ReactNode } from 'react'
import {
  groupStatusTone,
  orderStatusTone,
  returnStatusTone,
  shipmentStatusTone,
  type StatusTone,
} from '../../lib/stage-colors'
import { ORDER_STATUS_LABELS } from '../../types/marketplace-orders'
import { GROUP_FULFILLMENT_STATUS_LABELS } from '../../types/order-groups'
import { RETURN_STATUS_LABELS } from '../../types/returns'
import { SHIPMENT_STATUS_LABELS } from '../../types/shipments'
import { Badge } from './Badge'

type Labels = Record<string, { vi: string; en: string }>

/** Một bảng duy nhất: loại trạng thái → nhãn + tone. */
const DOMAINS = {
  group: { labels: GROUP_FULFILLMENT_STATUS_LABELS as Labels, tone: groupStatusTone },
  order: { labels: ORDER_STATUS_LABELS as Labels, tone: orderStatusTone },
  shipment: { labels: SHIPMENT_STATUS_LABELS as Labels, tone: shipmentStatusTone },
  return: { labels: RETURN_STATUS_LABELS as Labels, tone: returnStatusTone },
} satisfies Record<string, { labels: Labels; tone: (status: string) => StatusTone }>

export type StatusDomain = keyof typeof DOMAINS

/** B13 — nhãn trạng thái nghiệp vụ. Trạng thái lạ hiện nguyên giá trị, tone trung tính. */
export function StatusBadge({
  domain,
  status,
  locale = 'vi',
  className,
  icon,
  label,
}: {
  domain: StatusDomain
  status: string
  locale?: 'vi' | 'en'
  className?: string
  icon?: ReactNode
  /** Chữ hiển thị thay cho nhãn mặc định của trạng thái (màu vẫn theo `status`). */
  label?: string
}) {
  const { labels, tone } = DOMAINS[domain]
  return (
    <Badge tone={tone(status)} className={className}>
      {icon}
      {label ?? labels[status]?.[locale] ?? status}
    </Badge>
  )
}
