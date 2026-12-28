import { Link } from 'react-router-dom'
import { ArrowUpRight, RotateCw } from 'lucide-react'
import { useDeadlineTick } from '../../../hooks/useDeadlineTick'
import type { Loaded } from '../../../hooks/useLoad'
import { cn } from '../../../lib/cn'
import { groupCurrentStatusLabel } from '../../../lib/fulfillment-progress'
import { deliveryState } from '../../../lib/order-view'
import { platformName } from '../../../lib/platforms'
import { ORDER_STATUS_LABELS, type MarketplaceOrderListItem, type OrderDetail } from '../../../types/marketplace-orders'
import { SHIPMENT_STATUS_LABELS, type Shipment } from '../../../types/shipments'
import { RETURN_REFUND_LABELS, type ReturnRequest } from '../../../types/returns'
import { formatCurrency, formatDateTime } from '../../../utils/format'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { HelpLabel } from '../../ui/HelpTip'
import { Skeleton } from '../../ui/Spinner'
import { StatusBadge } from '../../ui/StatusBadge'
import { buildSteps, type GroupTimeline } from '../fulfillment-steps'
import { CopyIcon, Fact } from './parts'
import { orderHelp, sayIn, type Say } from './order-text'

const HOUR_MS = 3_600_000

function shortTime(iso: string, now: number): string {
  const at = new Date(iso)
  const time = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' }).format(at)
  if (at.toDateString() === new Date(now).toDateString()) return time
  return `${time} ${new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit' }).format(at)}`
}

function PromisedTime({ at, open, now, t }: { at: string; open: boolean; now: number; t: Say }) {
  const left = new Date(at).getTime() - now
  return (
    <span className="od-codes">
      <b>{formatDateTime(at)}</b>
      {!open ? null : left < 0
        ? <Badge tone="danger">{t('Quá giờ hẹn', 'Past the promised time')}</Badge>
        : left <= HOUR_MS ? <Badge tone="warning">{t(`Còn ${Math.max(1, Math.round(left / 60_000))} phút`, `${Math.max(1, Math.round(left / 60_000))} min left`)}</Badge> : null}
    </span>
  )
}

function Waybill({ shipment, orderIds, vi }: { shipment: Shipment; orderIds: string[]; vi: boolean }) {
  const t = sayIn(vi)
  const parcels = (shipment.carrierParcels ?? []).filter((parcel) => {
    const ids = parcel.orderIds?.length ? parcel.orderIds : parcel.orderId ? [parcel.orderId] : []
    return ids.length === 0 || ids.some((id) => orderIds.includes(id))
  })
  const codes = [...new Set(parcels.flatMap((parcel) => (parcel.carrierOrderCode ? [parcel.carrierOrderCode] : [])))]
  if (codes.length === 0) codes.push(shipment.trackingCode || shipment.shipmentCode)
  const status = SHIPMENT_STATUS_LABELS[shipment.status]?.[vi ? 'vi' : 'en'] ?? shipment.status
  const driver = shipment.shipperName ? `${t('tài xế', 'driver')} ${shipment.shipperName}${shipment.shipperPhone ? `, ${shipment.shipperPhone}` : ''}` : null
  return (
    <>
      <span className="od-codes">
        <b>{shipment.carrierName ?? shipment.carrierCode ?? ''}</b>
        {codes.map((code) => (
          <span key={code} className="od-code"><span className="font-mono">{code}</span><CopyIcon value={code} name={t(`mã vận đơn ${code}`, `waybill ${code}`)} vi={vi} /></span>
        ))}
      </span>
      <small>{[status, driver].filter(Boolean).join(', ')}</small>
    </>
  )
}

function platformStatus(orders: MarketplaceOrderListItem[], vi: boolean): string {
  const name = (order: MarketplaceOrderListItem): string => ORDER_STATUS_LABELS[order.status]?.[vi ? 'vi' : 'en'] ?? order.status
  const first = orders[0]
  if (!first) return ''
  return orders.every((order) => order.status === first.status)
    ? name(first)
    : orders.map((order) => `${platformName(order.platform)}: ${name(order)}`).join(', ')
}

export function OrderDelivery({ order, orders, timeline, shipment, returns, groupPath, returnsPath, inside = false, vi }: {
  order: OrderDetail
  /** Các đơn đang xem: một đơn, hoặc cả nhóm. */
  orders: MarketplaceOrderListItem[]
  timeline: GroupTimeline
  shipment: Loaded<Shipment | null>
  returns: ReturnRequest[]
  /** null khi không có nhóm hoặc không được mở trang đó. */
  groupPath: string | null
  returnsPath: string | null
  /** Nằm trong khung Sản phẩm và tiền: không vẽ khung riêng. */
  inside?: boolean
  vi: boolean
}) {
  const t = sayIn(vi)
  const express = order.deliveryOption === 'express'
  const open = orders.some((o) => ['waiting', 'shipping'].includes(deliveryState(o)))
  const now = useDeadlineTick(express && open)
  const last = buildSteps(timeline.items, order.createdAt, vi).filter((step) => step.at !== null && step.key !== 'received').at(-1)
  const canceled = orders.every((o) => deliveryState(o) === 'canceled')
  return (
    <section className={cn('od-delivery', !inside && 'od-card')}>
      <header>
        <h2>{t('Giao hàng', 'Delivery')}</h2>
        {groupPath ? <Link to={groupPath}>{t('Mở nhóm đơn', 'Open order group')}<ArrowUpRight aria-hidden /></Link> : null}
      </header>
      <dl>
        <Fact label={t('Hình thức giao', 'Delivery type')}>
          <b>{express ? t('Hỏa tốc', 'Express') : t('Tiêu chuẩn', 'Standard')}</b>
        </Fact>
        <Fact label={t('Trong kho', 'In the warehouse')}>
          <b>{canceled ? t('Đã hủy', 'Canceled') : groupCurrentStatusLabel(order.fulfillmentStatus, vi ? 'vi' : 'en')}</b>
          {timeline.failed
            ? <small>{t('Không tải được lịch sử xử lý', 'Could not load the processing history')}</small>
            : last?.at && !canceled ? (
              <small>
                {last.actor ? `${last.actor}, ` : ''}
                {last.key.endsWith('-start') ? t('bắt đầu ', 'started ') : ''}
                {shortTime(last.at, now)}
              </small>
            ) : null}
        </Fact>
        <Fact label={t('Vận đơn', 'Waybill')}>
          {shipment.loading && !shipment.data
            ? <Skeleton className="h-5 w-32" />
            : shipment.error ? (
              <span role="alert" className="od-inline-error">
                <span>{t('Không tải được vận đơn', 'Could not load the waybill')}</span>
                <Button size="sm" variant="secondary" icon={<RotateCw />} onClick={shipment.retry}>{t('Thử lại', 'Try again')}</Button>
              </span>
            ) : shipment.data ? <Waybill shipment={shipment.data} orderIds={orders.map((o) => o.id)} vi={vi} /> : <b>{t('Chưa tạo', 'Not created')}</b>}
        </Fact>
        <Fact label={<HelpLabel help={orderHelp(vi).platform} label={t('Giải thích', 'About')}>{t('Trạng thái trên sàn', 'Platform status')}</HelpLabel>}>
          <b>{platformStatus(orders, vi)}</b>
        </Fact>
        {express && order.promisedDeliveryAt ? (
          <Fact label={t('Hẹn giao trước', 'Promised by')}><PromisedTime at={order.promisedDeliveryAt} {...{ open, now, t }} /></Fact>
        ) : null}
        {returns.map((slip) => (
          <Fact key={slip.id} label={t('Trả hàng', 'Return')}>
            <span className="od-codes">
              {returnsPath ? <Link to={returnsPath}>{slip.rmaCode}</Link> : <b>{slip.rmaCode}</b>}
              <StatusBadge domain="return" status={slip.status} locale={vi ? 'vi' : 'en'} />
            </span>
            {slip.refundAmount != null && slip.refundState && slip.refundState !== 'none'
              ? <small>{RETURN_REFUND_LABELS[slip.refundState][vi ? 'vi' : 'en']} {formatCurrency(slip.refundAmount, order.currency)}</small>
              : null}
          </Fact>
        ))}
      </dl>
    </section>
  )
}
