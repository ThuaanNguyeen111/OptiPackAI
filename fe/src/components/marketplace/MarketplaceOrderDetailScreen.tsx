import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, History, MoreHorizontal, Phone } from 'lucide-react'
import { listNotifications } from '../../api/notifications.api'
import { listReturns } from '../../api/returns.api'
import { getShipmentByGroup } from '../../api/shipments.api'
import { useAuth } from '../../context/use-auth'
import { usePortal } from '../../context/use-portal'
import { useLoad } from '../../hooks/useLoad'
import { addressOf, deliveryState, orderMoney } from '../../lib/order-view'
import { platformName } from '../../lib/platforms'
import { canAccessPath } from '../../lib/rbac'
import { canSellerCancelOrder, displayOrderNumber, isSellerCancelStatus, type OrderDetail } from '../../types/marketplace-orders'
import type { AppNotification } from '../../types/notifications'
import { displayRef } from '../../utils/displayRef'
import { formatCurrency, formatDateTime } from '../../utils/format'
import { OrderDelivery } from '../orders/detail/OrderDelivery'
import { OrderPeople } from '../orders/detail/OrderPeople'
import { OrderSamePhone } from '../orders/detail/OrderSamePhone'
import { OrderSheet, SingleOrderSheet } from '../orders/detail/OrderSheet'
import { sayIn } from '../orders/detail/order-text'
import { CopyButton, CopyIcon, DeliveryBadge } from '../orders/detail/parts'
import { useOrderBundle, type OrderBundle } from '../orders/detail/use-order-bundle'
import { buildSteps, cancelEventOf, useGroupTimeline } from '../orders/fulfillment-steps'
import { GroupMoneyCard } from '../orders/GroupMoneyCard'
import { OrderFulfillmentProgress } from '../orders/OrderFulfillmentProgress'
import { SellerCancelDialog, type SellerCancelTarget } from '../orders/SellerCancelDialog'
import { PortalTopBar } from '../portal/PortalTopBar'
import { Alert } from '../ui/Alert'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/DropdownMenu'
import { Drawer } from '../ui/Modal'
import { PageHeader } from '../ui/PageHeader'
import { Skeleton } from '../ui/Spinner'
import { useToast } from '../ui/toast-context'

export type MarketplaceOrderDetailScreenProps = {
  listPath: string
  detailPath: (orderId: string) => string
  groupFilterPath: (groupId: string) => string
  breadcrumbs: (orderLabel: string) => { label: string; to?: string }[]
}

const loadShipment = ({ groupId }: { groupId: string }) => getShipmentByGroup(groupId)
const loadReturns = async ({ groupId }: { groupId: string }) => (await listReturns({ order_group_id: groupId })).items

/** Nội dung dán cho hãng hoặc khách: người nhận, địa chỉ, món, tiền thu hộ. */
function shippingText(order: OrderDetail, vi: boolean): string {
  const money = orderMoney(order)
  return [
    [order.recipientName, order.recipientPhone].filter(Boolean).join(', '),
    addressOf(order),
    ...order.items.filter((item) => item.status !== 'canceled').map((item) => `${item.quantity} ${item.name}${item.variation ? ` (${item.variation})` : ''}`),
    money.payment === 'cod' ? `${vi ? 'Thu hộ' : 'Collect'} ${formatCurrency(money.due, order.currency)}` : '',
  ].filter(Boolean).join('\n')
}

function Loading({ vi }: { vi: boolean }) {
  return (
    <div aria-busy="true" aria-label={vi ? 'Đang tải đơn hàng' : 'Loading order'}>
      <Skeleton className="mt-2 h-8 w-56" />
      <Skeleton className="mt-2 mb-5 h-5 w-72 max-w-full" />
      <div className="od-grid">
        <Skeleton className="od-area-sheet h-96" />
        <Skeleton className="od-area-people h-80" />
      </div>
    </div>
  )
}

export function MarketplaceOrderDetailScreen({ listPath, detailPath, groupFilterPath, breadcrumbs }: MarketplaceOrderDetailScreenProps) {
  const { id } = useParams<{ id: string }>()
  const { locale } = usePortal()
  const vi = locale === 'vi'
  const t = sayIn(vi)
  const { bundle, error, code, reload } = useOrderBundle(id)
  const order = id ? (bundle?.details[id] ?? null) : null

  return (
    <>
      <PortalTopBar breadcrumbs={breadcrumbs(order ? displayOrderNumber(order) : '—')} />
      <main className="flex-1 overflow-auto bg-surface-sunken portal-gutter py-5 max-md:py-3">
        <div className="od">
          <Link to={listPath} className="od-back"><ArrowLeft aria-hidden />{t('Đơn hàng', 'Orders')}</Link>
          {bundle && order ? (
            <OrderView {...{ bundle, order, vi, listPath, detailPath, groupFilterPath, reload }} />
          ) : !id || error ? (
            <Alert
              tone="danger"
              className="mt-3"
              title={t('Không tải được đơn hàng', 'Could not load the order')}
              actions={id ? <Button size="sm" variant="secondary" onClick={reload}>{t('Thử lại', 'Try again')}</Button> : undefined}
            >
              {error ?? t('Đường dẫn thiếu mã đơn.', 'The link has no order id.')}
              {code === 'ORD_INVALID_ORDER_ID' || code === 'ORD_ORDER_NOT_FOUND' ? <span className="ml-1 font-mono text-xs">{code}</span> : null}
            </Alert>
          ) : (
            <Loading vi={vi} />
          )}
        </div>
      </main>
    </>
  )
}

function CancelRequest({ order, notice, vi }: { order: OrderDetail; notice: AppNotification | null; vi: boolean }) {
  const t = sayIn(vi)
  const platform = platformName(order.platform)
  return (
    <Alert tone="danger" title={t(`Khách xin hủy đơn ${displayOrderNumber(order)}, cần xác nhận trên ${platform}`, `Customer asked to cancel ${displayOrderNumber(order)}, confirm on ${platform}`)}>
      {notice?.message ? <p>{notice.message}</p> : null}
      <p>
        {t(`Phản hồi trên trang người bán của ${platform} trước hạn. OptiPack không duyệt hủy thay sàn.`, `Respond in the ${platform} seller portal before the deadline. OptiPack cannot approve it for the platform.`)}
      </p>
      {order.cancelTriggerTime ? <p>{t('Thời điểm kích hoạt', 'Triggered at')}: {formatDateTime(order.cancelTriggerTime)}</p> : null}
      {order.reverseOrderId ? <p>{t('Mã yêu cầu hoàn', 'Return request')}: <span className="font-mono">{displayRef(order.reverseOrderId)}</span></p> : null}
    </Alert>
  )
}

/** Thông báo chuông của đơn khi trường trên đơn chưa báo khách xin hủy. */
function useCancelNotice(order: OrderDetail): AppNotification | null {
  const flagged = Boolean(order.needCancelConfirm || order.isCancelPending)
  const [found, setFound] = useState<{ id: string; notice: AppNotification | null } | null>(null)
  useEffect(() => {
    if (flagged) return
    let live = true
    const timer = window.setTimeout(() => {
      listNotifications().then(
        (list) => {
          if (live) setFound({ id: order.id, notice: list.find((n) => n.type === 'cancel_confirmation_required' && n.relatedEntityId === order.id) ?? null })
        },
        () => undefined,
      )
    }, 400)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [flagged, order.id])
  return !flagged && found?.id === order.id ? found.notice : null
}

function OrderView({ bundle, order, vi, listPath, detailPath, groupFilterPath, reload }: {
  bundle: OrderBundle
  order: OrderDetail
  vi: boolean
  listPath: string
  detailPath: (orderId: string) => string
  groupFilterPath: (groupId: string) => string
  reload: () => void
}) {
  const t = sayIn(vi)
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { session, features } = useAuth()
  const { toast } = useToast()
  const { orders, details, groupError } = bundle
  const grouped = orders.length > 1
  // Đơn gộp mở màn cả nhóm trước; bấm vào một người nhận mới xem riêng (`?view=order`).
  const whole = grouped && params.get('view') !== 'order'
  const groupId = order.consolidatedGroupId
  const groupCode = groupId ? displayRef(order.consolidatedGroupCode) : null
  const [history, setHistory] = useState(false)
  const [cancelTarget, setCancelTarget] = useState<SellerCancelTarget | null>(null)

  const groupQuery = useMemo(() => (groupId ? { groupId } : null), [groupId])
  const timeline = useGroupTimeline(groupId)
  const shipment = useLoad(loadShipment, groupQuery)
  const returns = useLoad(loadReturns, groupQuery)
  const cancelNotice = useCancelNotice(order)

  const can = (path: string): boolean => session?.role !== undefined && canAccessPath(session.role, path, features)
  const groupPath = groupId && can('/app/order-groups') ? `/app/order-groups?group=${encodeURIComponent(groupId)}` : null
  const returnsBase = ['/app/admin/returns', '/app/returns'].find(can)
  const returnsPath = groupId && returnsBase ? `${returnsBase}?groupId=${encodeURIComponent(groupId)}` : null

  const viewed = whole ? orders : orders.filter((row) => row.id === order.id)
  // Nhóm có đơn đã hủy thì nhãn theo các đơn còn lại; các đơn khác bước nhau thì không ghi nhãn chung.
  const open = viewed.filter((row) => deliveryState(row) !== 'canceled')
  const states = [...new Set((open.length ? open : viewed).map(deliveryState))]
  const viewedDetails = viewed.flatMap((row) => details[row.id] ?? [])
  const asking = viewedDetails.filter((row) => row.needCancelConfirm || row.isCancelPending || (row.id === order.id && cancelNotice))
  const canceled = whole ? [] : viewedDetails.filter((row) => deliveryState(row) === 'canceled')
  const cancelEvent = cancelEventOf(timeline.items)
  const incidents = buildSteps(timeline.items, order.createdAt, vi).flatMap((step) => step.incidents)
  const viewedReturns = (returns.data ?? []).filter((slip) => !slip.sourceOrderId || viewed.some((row) => row.id === slip.sourceOrderId))
  const parcels = shipment.data?.carrierParcels ?? []
  const sharedParcel = parcels.length ? parcels.some((parcel) => (parcel.orderIds?.length ?? 0) > 1) : null

  const canCancel = !whole && canSellerCancelOrder(order, session?.role ?? null)
  const openInGroup = orders.filter((row) => isSellerCancelStatus(row.status)).length
  const canCancelGroup = grouped && openInGroup > 1 && canSellerCancelOrder(order, session?.role ?? null)
  const phone = order.recipientPhone.includes('*') ? '' : order.recipientPhone.replace(/\s/g, '')

  function select(orderId: string | null): void {
    if (orderId) void navigate(`${detailPath(orderId)}?view=order`, { replace: true })
    else setParams({}, { replace: true })
  }

  const delivery = (inside: boolean) => <OrderDelivery {...{ order, timeline, shipment, groupPath, returnsPath, inside, vi }} orders={viewed} returns={viewedReturns} />
  const number = displayOrderNumber(order)
  const copyText = viewedDetails.map((row) => shippingText(row, vi)).join('\n\n')
  return (
    <>
      <PageHeader
        className="od-header"
        title={whole ? t(`Nhóm ${orders.length} đơn`, `Group of ${orders.length} orders`) : number}
        titleExtra={
          <span className="od-title-extra">
            {whole ? null : <CopyIcon value={number} name={t('mã đơn', 'order number')} vi={vi} />}
            {states.length === 1 ? <DeliveryBadge order={open[0] ?? order} vi={vi} /> : null}
            {order.deliveryOption === 'express' ? <Badge tone="warning">{t('Hỏa tốc', 'Express')}</Badge> : null}
          </span>
        }
        description={
          whole ? (
            <span className="od-group-code"><span className="font-mono">{groupCode}</span>{groupCode ? <CopyIcon value={groupCode} name={t('mã nhóm', 'group code')} vi={vi} /> : null}</span>
          ) : (
            <>{platformName(order.platform)}, {t('đặt lúc', 'placed')} {formatDateTime(order.createdAt)}</>
          )
        }
        actionsClassName="od-actions"
        actions={
          <>
            {phone ? <a href={`tel:${phone}`} className="od-call"><Phone aria-hidden />{t('Gọi khách', 'Call customer')}</a> : null}
            <Button variant="secondary" className="max-md:hidden" icon={<History />} onClick={() => setHistory(true)}>{t('Lịch sử xử lý', 'Processing history')}</Button>
            <CopyButton
              className="od-copy-all"
              text={copyText}
              vi={vi}
              label={t('Sao chép thông tin giao hàng', 'Copy delivery details')}
              done={t('Đã sao chép', 'Copied')}
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" iconOnly className="od-more" aria-label={t('Thao tác khác', 'More actions')}><MoreHorizontal /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuItem className="md:hidden" onSelect={() => setHistory(true)}>{t('Lịch sử xử lý', 'Processing history')}</DropdownMenuItem>
                {groupPath ? <DropdownMenuItem onSelect={() => void navigate(groupPath)}>{t('Mở nhóm đơn', 'Open order group')}</DropdownMenuItem> : null}
                {grouped && groupId ? <DropdownMenuItem onSelect={() => void navigate(groupFilterPath(groupId))}>{t('Lọc nhóm trên danh sách', 'Filter group in list')}</DropdownMenuItem> : null}
                {canCancel || canCancelGroup ? <DropdownMenuSeparator /> : null}
                {canCancel ? <DropdownMenuItem destructive onSelect={() => setCancelTarget('order')}>{grouped ? t('Hủy riêng đơn này', 'Cancel this order only') : t('Hủy đơn', 'Cancel order')}</DropdownMenuItem> : null}
                {canCancelGroup ? <DropdownMenuItem destructive onSelect={() => setCancelTarget('group')}>{t(`Hủy cả nhóm (${openInGroup} đơn)`, `Cancel whole group (${openInGroup})`)}</DropdownMenuItem> : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      {asking.length || canceled.length || incidents.length ? (
        <div className="od-alerts">
          {asking.map((row) => <CancelRequest key={row.id} order={row} notice={row.id === order.id ? cancelNotice : null} vi={vi} />)}
          {canceled.map((row) => (
            <Alert key={row.id} tone="danger" title={row.sellerCanceled ? t('Người bán đã hủy đơn', 'Canceled by the seller') : t(`Đơn đã hủy trên ${platformName(row.platform)}`, `Canceled on ${platformName(row.platform)}`)}>
              {row.sellerCanceled && cancelEvent ? <>{formatDateTime(cancelEvent.occurredAt)}{cancelEvent.actor?.name ? `, ${cancelEvent.actor.name}` : ''}</> : null}
            </Alert>
          ))}
          {incidents.length ? (
            <Alert
              tone="warning"
              title={t(`Có ${incidents.length} sự cố trong kho: `, `${incidents.length} warehouse incident${incidents.length > 1 ? 's' : ''}: `) + [...new Set(incidents.map((i) => (i.kind === 'damaged' ? t('hàng hỏng', 'damaged') : t('thiếu hàng', 'missing'))))].join(', ')}
              actions={<Button size="sm" variant="secondary" onClick={() => setHistory(true)}>{t('Xem lịch sử xử lý', 'View processing history')}</Button>}
            />
          ) : null}
        </div>
      ) : null}

      <div className="od-grid">
        <div className="od-col">
          {grouped ? (
            <>
              <div className="od-area-sheet">
                <OrderSheet key={whole ? 'group' : order.id} {...{ orders, details, vi }} selectedId={whole ? null : order.id} onRetry={reload} />
              </div>
              <div className="od-area-delivery">{delivery(false)}</div>
            </>
          ) : (
            <SingleOrderSheet key={order.id} order={order} delivery={delivery} vi={vi} />
          )}
        </div>
        <div className="od-col">
          <div className="od-area-people">
            <OrderPeople {...{ orders, details, order, sharedParcel, groupError, vi }} selectedId={whole ? null : order.id} onSelect={select} onRetry={reload}>
              {grouped ? null : <OrderSamePhone {...{ order, listPath, detailPath, vi }} />}
            </OrderPeople>
          </div>
          <div className="od-area-profit">
            <GroupMoneyCard groupId={groupId} orderCount={orders.length} vi={vi} />
          </div>
        </div>
      </div>

      <Drawer open={history} onClose={() => setHistory(false)} size="sm" title={t('Lịch sử xử lý', 'Processing history')} description={groupCode ?? number} closeLabel={t('Đóng', 'Close')}>
        <OrderFulfillmentProgress
          inDrawer
          timeline={timeline}
          groupId={groupId}
          receivedAt={order.createdAt}
          canceled={order.status === 'canceled'}
          canceledBySeller={Boolean(order.sellerCanceled)}
          express={order.deliveryOption === 'express'}
          promisedDeliveryAt={order.promisedDeliveryAt ?? null}
        />
      </Drawer>
      <SellerCancelDialog
        order={order}
        groupOrders={orders}
        target={cancelTarget}
        vi={vi}
        onClose={() => setCancelTarget(null)}
        onDone={async () => {
          toast({ message: t('Đã hủy đơn, đã xếp lịch báo website', 'Order canceled, website update scheduled'), tone: 'success' })
          reload()
          await Promise.resolve()
        }}
      />
    </>
  )
}
