'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { Footer } from '@/components/layout/footer'
import { Header } from '@/components/layout/header'
import { LostParcelNotice } from '@/components/order/lost-parcel-notice'
import { OrderProgressBar } from '@/components/order/order-progress'
import { OrderTimeline } from '@/components/order/order-timeline'
import { ReturnRequestForm } from '@/components/order/return-request-form'
import { acceptShortShipment, ApiError, cancelOrder, getOrder, getReturns } from '@optipack/storefront-core/api-client'
import { getFulfillmentStatusLabel, getOrderStatusLabel, getPaymentMethodLabel, getPaymentStatusLabel } from '@optipack/storefront-core/order-labels'
import { OPEN_RETURN_STATUSES } from '@optipack/storefront-core/order-labels'
import { formatPromisedTime } from '@optipack/storefront-core/express-delivery'
import type { StorefrontOrderDetail, StorefrontReturn } from '@optipack/storefront-core/types'

function formatVnd(value: number) {
  return `${value.toLocaleString('en-US')}₫`
}

export default function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter()
  const [order, setOrder] = useState<StorefrontOrderDetail | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    void params.then(({ id }) => getOrder(id)
      .then(setOrder)
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) return router.push(`/auth/login?returnTo=/account/orders/${id}`)
        setError(err instanceof Error ? err.message : 'Không thể tải chi tiết đơn hàng')
      }))
  }, [params, router])

  // 23/10/2026 — đơn chưa xong: tự tải lại mỗi 30 giây (chỉ khi tab đang mở) để khách thấy
  // ngay khi kho đóng gói / hãng lấy hàng / shipper đang giao, không phải tự bấm tải lại.
  const liveOrderId = order && order.displayStatus?.isFinal !== true ? order.id : null
  useEffect(() => {
    if (!liveOrderId) return
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      getOrder(liveOrderId).then(setOrder).catch(() => undefined)
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [liveOrderId])

  const [orderReturns, setOrderReturns] = useState<StorefrontReturn[]>([])
  const [showReturnForm, setShowReturnForm] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState('')
  // 23/12/2026 — máy chủ quyết định: kho đã lấy hàng thì khóa, trừ khi shop đang hỏi khách về giao thiếu / hàng tạm hết.
  const canCancel = order?.canCancel === true

  // 27/11/2026 — kho đề nghị giao thiếu: khách đồng ý (giao phần có sẵn) hoặc hủy đơn trước hạn.
  const [accepting, setAccepting] = useState(false)
  const shortPending = order?.shortShipConfirmation?.status === 'pending' && canCancel
  async function handleAcceptShort() {
    if (!order) return
    setAccepting(true)
    setCancelError('')
    try {
      await acceptShortShipment(order.id)
      setOrder(await getOrder(order.id)) // tải lại để thấy hành trình mới
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : 'Không thể xác nhận')
    } finally {
      setAccepting(false)
    }
  }

  async function handleCancel() {
    if (!order || !window.confirm('Bạn chắc chắn muốn hủy đơn hàng này?')) return
    setCancelling(true)
    setCancelError('')
    try {
      await cancelOrder(order.id)
      setOrder(await getOrder(order.id)) // tải lại để thấy hành trình mới
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : 'Không thể hủy đơn hàng')
    } finally {
      setCancelling(false)
    }
  }

  // Yêu cầu trả hàng đã gửi cho đơn này (nếu có) — chỉ cần khi đơn đã giao.
  const orderId = order?.id
  const delivered = order?.fulfillmentStatus === 'delivered'
  useEffect(() => {
    if (!orderId || !delivered) return
    getReturns()
      .then((all) => setOrderReturns(all.filter((item) => item.orderId === orderId)))
      .catch(() => setOrderReturns([]))
  }, [orderId, delivered])
  const openReturn = orderReturns.find((item) => OPEN_RETURN_STATUSES.includes(item.status))
  const canReturn = delivered && !openReturn && !order?.fullyReturned

  const subtotal = order?.subtotal ?? order?.items.reduce((sum, item) => sum + item.line_total, 0) ?? 0
  const discount = order?.discountAmount ?? 0
  const shippingFee = order?.shippingFee ?? 0
  const shortUnits = order?.items.reduce((sum, item) => sum + (item.short_quantity ?? 0), 0) ?? 0
  const shortRefund = order?.shortRefundAmount ?? 0
  // Phí giao lại nằm ngoài tổng tiền lúc đặt.
  const redeliveryFee = order?.redelivery?.extraFee ?? 0
  // 11/12/2026 — hỏa tốc thiếu hàng: tên món thiếu + giờ hết hạn (quá hạn đơn tự hủy).
  const shortNames = order?.items
    .filter((item) => (item.short_quantity ?? 0) > 0)
    .map((item) => `${item.product_name_snapshot}${item.variant_snapshot ? ` ${item.variant_snapshot}` : ''}`)
    .join(', ') ?? ''
  const expressDeadline = order?.shortShipConfirmation?.deadlineAt
    ? new Date(order.shortShipConfirmation.deadlineAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false })
    : ''
  const refunded = order?.refundedAmount ?? 0
  const partialReason = order?.partialDeliveryReason ?? null

  return <>
    <Header />
    <main className="page-shell">
      <div className="form-card order-detail-card">
        <Link className="order-back-link" href="/account/orders">← Lịch sử đơn hàng</Link>
        {error && <p className="error" role="alert">{error}</p>}
        {!error && !order && <p className="order-loading">Đang tải chi tiết đơn hàng...</p>}
        {order && <>
          <div className="order-detail-header">
            <div className="page-title">
              <span className="eyebrow">Chi tiết đơn hàng</span>
              <h1>{order.orderNumber}</h1>
              <p className="order-detail-date">Đặt ngày {new Date(order.createdAt).toLocaleDateString('vi-VN')}</p>
            </div>
            {/* 23/10/2026 — 1 nhãn trạng thái chung (trước: trạng thái đơn ở đây, trạng thái giao ở ô dưới → lệch nhau) */}
            <span className={`order-detail-status order-status-tone-${order.displayStatus?.tone ?? 'info'}`}>{order.displayStatus?.label ?? getOrderStatusLabel(order.status, order.cancelSource)}</span>
          </div>

          {/* 22/10/2026 — người bán hủy / giao thiếu: nói rõ cho khách vì sao và tiền được xử lý ra sao */}
          {order.cancelSource === 'seller' && <div className="order-seller-notice" role="status">
            <strong>Người bán đã hủy đơn hàng này</strong>
            <p>Lý do: {order.cancelReason ?? 'Người bán không thể giao đơn này'}.</p>
            {(order.paymentStatus === 'refunded' || order.paymentStatus === 'partially_refunded')
              && <p>Số tiền bạn đã thanh toán sẽ được hoàn lại theo phương thức thanh toán ban đầu.</p>}
          </div>}
          {/* 27/11/2026 — chờ khách xác nhận giao thiếu: 2 nút ngay trong khung */}
          {/* 11/12/2026 — hỏa tốc thiếu hàng: hỏi khách tối đa 30 phút, quá hạn đơn tự hủy */}
          {shortPending && order.deliveryOption === 'express' && <div className="order-seller-notice order-short-confirm" role="status">
            <strong>Đơn hỏa tốc cần bạn xác nhận{expressDeadline ? ` trước ${expressDeadline}` : ''}</strong>
            <p>Trong lúc kiểm tra chất lượng trước khi giao, sản phẩm {shortNames || `${shortUnits} sản phẩm`} không đạt tiêu chuẩn và hiện chưa có hàng thay thế. Để đơn vẫn kịp giao trong khung giờ hỏa tốc, bạn chọn giúp:</p>
            <ul className="order-short-options">
              <li><strong>Nhận các sản phẩm còn lại</strong> — cần trả khi nhận hàng {formatVnd(Math.max(0, order.totalAmount - shortRefund))} (đã trừ {formatVnd(shortRefund)}, phí giao giữ nguyên).</li>
              <li><strong>Hủy đơn</strong> — bạn không phải trả gì.</li>
            </ul>
            <p>Nếu chưa nhận được lựa chọn của bạn{expressDeadline ? ` trước ${expressDeadline}` : ''}, đơn sẽ tự hủy để bạn không phải chờ.</p>
            <div className="order-short-actions">
              <button className="button" disabled={accepting || cancelling} onClick={() => void handleAcceptShort()} type="button">{accepting ? 'Đang xác nhận...' : 'Nhận các sản phẩm còn lại'}</button>
              <button className="button order-cancel-button" disabled={accepting || cancelling} onClick={() => void handleCancel()} type="button">{cancelling ? 'Đang hủy...' : 'Hủy đơn'}</button>
            </div>
          </div>}
          {shortPending && order.deliveryOption !== 'express' && <div className="order-seller-notice order-short-confirm" role="status">
            <strong>Shop cần bạn xác nhận: kho thiếu {shortUnits} sản phẩm</strong>
            <p>Shop có thể giao phần có sẵn và không tính tiền phần thiếu{shortRefund ? ` (giảm ${formatVnd(shortRefund)}, cần trả khi nhận ${formatVnd(Math.max(0, order.totalAmount - shortRefund))})` : ''}. Phí vận chuyển giữ nguyên.</p>
            {order.shortShipConfirmation?.deadlineAt && <p>Vui lòng chọn trước <strong>{new Date(order.shortShipConfirmation.deadlineAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}</strong>. Không phản hồi, shop sẽ giao phần có sẵn.</p>}
            <div className="order-short-actions">
              <button className="button" disabled={accepting || cancelling} onClick={() => void handleAcceptShort()} type="button">{accepting ? 'Đang xác nhận...' : 'Đồng ý nhận phần có sẵn'}</button>
              <button className="button order-cancel-button" disabled={accepting || cancelling} onClick={() => void handleCancel()} type="button">{cancelling ? 'Đang hủy...' : 'Hủy đơn'}</button>
            </div>
          </div>}
          {/* 27/11/2026 — kho lấy lại mà tồn không đủ: đơn chờ shop bổ sung hàng */}
          {order.backorder && order.status !== 'cancelled' && <div className="order-seller-notice order-backorder" role="status">
            <strong>Một số sản phẩm tạm hết — shop đang bổ sung hàng</strong>
            <p>{order.backorder.items.map((b) => {
              const line = order.items.find((item) => item.sku_snapshot.trim().toUpperCase() === b.sku.trim().toUpperCase())
              return `${line ? `${line.product_name_snapshot} (${line.variant_snapshot})` : b.sku}: thiếu ${b.missing_quantity}`
            }).join(' · ')}</p>
            <p>Shop sẽ giao ngay khi có đủ hàng. Nếu không muốn chờ, bạn có thể hủy đơn miễn phí bên dưới — đơn COD nên bạn chưa bị trừ tiền.</p>
          </div>}
          {/* Đi chung kiện: chỉ nói khi hàng còn trên đường, để khách không từ chối nhầm cả kiện. */}
          {order.sharedDelivery && ['shipped', 'failed_delivery'].includes(order.fulfillmentStatus) && <div className="order-seller-notice order-shared-notice" role="status">
            <strong>Đơn này giao chung kiện với đơn {order.sharedDelivery.orders.map((o) => `${o.number} (${o.shop})`).join(', ')}</strong>
            {order.sharedDelivery.collectAmount !== null && <p>Shipper thu một lần cho cả kiện: <strong>{formatVnd(order.sharedDelivery.collectAmount)}</strong>, đã gồm đơn này.</p>}
            <p>Muốn trả một đơn, bạn nhận hàng rồi gửi yêu cầu trả. Từ chối nhận thì cả kiện quay về.</p>
          </div>}
          {order.redelivery && ['shipped', 'failed_delivery'].includes(order.fulfillmentStatus) && <div className="order-seller-notice order-shared-notice" role="status">
            <strong>Shop đang giao lại cho bạn (lần {order.redelivery.tripNo})</strong>
            {redeliveryFee > 0 && <p>Lần giao trước chưa tới nơi nên đơn có thêm phí giao lại {formatVnd(redeliveryFee)}, như shop đã báo bạn.</p>}
            {order.redelivery.collectAmount !== null && !order.sharedDelivery && <p>Shipper thu khi giao: <strong>{formatVnd(order.redelivery.collectAmount)}</strong>.</p>}
          </div>}
          <LostParcelNotice order={order} onAnswered={async () => setOrder(await getOrder(order.id))} />
          {partialReason && <div className="order-seller-notice" role="status">
            <strong>Bạn đã nhận được một phần đơn hàng</strong>
            <p>{partialReason}{shortRefund ? ` Phần này không tính tiền, đã trừ ${formatVnd(shortRefund)}.` : ''}</p>
          </div>}
          {order.cancelSource !== 'seller' && shortUnits > 0 && !shortPending && !partialReason && <div className="order-seller-notice" role="status">
            <strong>Kho giao thiếu {shortUnits} sản phẩm</strong>
            <p>Những sản phẩm thiếu không được tính tiền{shortRefund ? ` — giảm trừ ${formatVnd(shortRefund)}` : ''}. Phí vận chuyển giữ nguyên.</p>
            {shortRefund > 0 && order.status !== 'cancelled' && <p>Số tiền cần trả khi nhận hàng: <strong>{formatVnd(Math.max(0, order.totalAmount - shortRefund))}</strong>.</p>}
          </div>}

          {/* 29/10/2026 — hỏa tốc: giờ hẹn giao, người giao, cảnh báo khi trễ hẹn. 01/12/2026: người giao là tài xế Ahamove */}
          {order.deliveryOption === 'express' && order.status !== 'cancelled' && <div className={order.isLate ? 'order-express-box late' : 'order-express-box'} role="status">
            {order.isLate && <strong className="order-express-late">Giao chậm hơn dự kiến</strong>}
            <p>
              <strong>Giao hỏa tốc</strong>
              {order.promisedDeliveryAt && <> — dự kiến giao trước <strong>{formatPromisedTime(order.promisedDeliveryAt)}</strong></>}
            </p>
            {order.isLate && order.fulfillmentStatus !== 'delivered' && <p>Đơn của bạn đang được giao chậm hơn giờ hẹn. Shop đã được báo và đang ưu tiên giao sớm nhất; bạn có thể liên hệ người giao bên dưới.</p>}
            {order.shipperName
              ? <p>Người giao: <strong>{order.shipperName}</strong>{order.shipperPhone && <> — <a href={`tel:${order.shipperPhone}`}>{order.shipperPhone}</a></>}</p>
              : order.fulfillmentStatus !== 'delivered' && <p>Tên và số điện thoại tài xế Ahamove sẽ hiện ở đây khi có tài xế nhận đơn.</p>}
          </div>}

          {order.progress && <OrderProgressBar progress={order.progress} carrier={order.carrier} trackingCode={order.trackingCode} />}

          <div className="order-detail-layout">
            <section aria-labelledby="order-items-title">
              <div className="order-section-heading">
                <h2 id="order-items-title">Sản phẩm trong đơn</h2>
                <span>{order.items.length} sản phẩm</span>
              </div>
              <div className="order-detail-items">
                {order.items.map((item) => <div className="order-detail-item" key={`${item.variant_id}-${item.sku_snapshot}`}>
                  <div className="order-detail-image">
                    {item.image_snapshot ? <Image src={item.image_snapshot} alt={item.product_name_snapshot} fill sizes="88px" /> : null}
                  </div>
                  <div className="order-detail-item-copy">
                    <h3>{item.product_name_snapshot}</h3>
                    <p>{item.variant_snapshot}</p>
                    <p>{formatVnd(item.unit_price)} × {item.quantity}</p>
                    {(item.short_quantity ?? 0) > 0 && <p className="order-item-short">{partialReason ? 'Không giao được' : 'Giao thiếu'} {item.short_quantity} — không tính tiền</p>}
                  </div>
                  <strong className="order-detail-item-price">{formatVnd(item.line_total)}</strong>
                </div>)}
              </div>
            </section>

            <aside className="order-cost-panel" aria-labelledby="order-cost-title">
              <span className="eyebrow">Chi phí</span>
              <h2 id="order-cost-title">Tóm tắt thanh toán</h2>
              <div className="order-cost-line"><span>Tạm tính</span><strong>{formatVnd(subtotal)}</strong></div>
              <div className="order-cost-line"><span>Giảm giá</span><strong>{discount ? `− ${formatVnd(discount)}` : '—'}</strong></div>
              <div className="order-cost-line"><span>Phí vận chuyển</span><strong>{shippingFee ? formatVnd(shippingFee) : 'Miễn phí'}</strong></div>
              <div className="order-cost-total"><span>Tổng thanh toán</span><strong>{formatVnd(order.totalAmount)}</strong></div>
              {shortRefund > 0 && <div className="order-cost-line"><span>{partialReason ? 'Trừ phần không nhận được' : 'Giảm trừ do giao thiếu'}</span><strong>− {formatVnd(shortRefund)}</strong></div>}
              {/* 26/11/2026 — giao thiếu: số khách thật sự trả khi nhận (COD), phí ship giữ nguyên */}
              {redeliveryFee > 0 && <div className="order-cost-line"><span>Phí giao lại</span><strong>{formatVnd(redeliveryFee)}</strong></div>}
              {shortRefund + redeliveryFee > 0 && order.status !== 'cancelled' && <div className="order-cost-total"><span>{order.paymentStatus === 'paid' ? 'Đã thanh toán' : 'Cần trả khi nhận hàng'}</span><strong>{formatVnd(Math.max(0, order.totalAmount - shortRefund) + redeliveryFee)}</strong></div>}
              {/* 23/12/2026 — đang có yêu cầu trả hàng: số tiền dự kiến hoàn */}
              {openReturn?.expectedRefundAmount ? <div className="order-cost-line"><span>Dự kiến hoàn (trả hàng)</span><strong>{formatVnd(openReturn.expectedRefundAmount)}</strong></div> : null}
              {refunded > 0 && <div className="order-cost-line"><span>Đã hoàn tiền</span><strong>{formatVnd(refunded)}</strong></div>}
            </aside>
          </div>

          <div className="order-detail-facts">
            <div><span>Phương thức thanh toán</span><strong>{getPaymentMethodLabel(order.paymentMethod)}</strong></div>
            <div><span>Trạng thái thanh toán</span><strong>{getPaymentStatusLabel(order.paymentStatus)}</strong></div>
            <div><span>Giao hàng</span><strong>{order.displayStatus?.label ?? getFulfillmentStatusLabel(order.fulfillmentStatus)}</strong>{order.activeReturn && <em className="order-status order-status-return">Đang yêu cầu trả hàng</em>}</div>
          </div>

          {order.cancelLockedByPicking && <div className="order-cancel-box"><p className="return-hint">Kho đã lấy hàng cho đơn này nên bạn không tự hủy được nữa. Cần hủy gấp, vui lòng liên hệ cửa hàng.</p></div>}

          {canCancel && <div className="order-cancel-box">
            <button className="button order-cancel-button" disabled={cancelling} onClick={() => void handleCancel()} type="button">{cancelling ? 'Đang hủy...' : 'Hủy đơn hàng'}</button>
            {cancelError && <p className="error" role="alert">{cancelError}</p>}
          </div>}

          {delivered && <div className="order-cancel-box">
            {openReturn
              ? <p className="return-hint">Bạn đã gửi yêu cầu trả hàng cho đơn này — <Link href={`/account/returns/${openReturn.id}`}>{openReturn.statusLabel}</Link></p>
              : canReturn && !showReturnForm && <button className="button order-cancel-button" onClick={() => setShowReturnForm(true)} type="button">Yêu cầu trả hàng</button>}
            {!openReturn && orderReturns.length > 0 && <Link href="/account/returns">Xem các yêu cầu trả hàng trước đây →</Link>}
          </div>}
          {canReturn && showReturnForm && <ReturnRequestForm
            orderId={order.id}
            items={order.items}
            onCancel={() => setShowReturnForm(false)}
            onCreated={(created) => { setShowReturnForm(false); router.push(`/account/returns/${created.id}`) }}
          />}

          {/* Thanh tiến trình đã hiện hãng + mã vận đơn → danh sách mốc bên dưới chỉ còn chi tiết từng mốc. */}
          <OrderTimeline
            events={order.events ?? []}
            trackingCode={order.progress ? null : order.trackingCode}
            tripCode={order.tripCode}
            carrier={order.progress ? null : order.carrier}
            title={order.progress ? 'Chi tiết từng mốc' : undefined}
          />

          {order.shippingAddress && <section className="order-address-panel" aria-labelledby="order-address-title">
            <span className="eyebrow">Giao đến</span>
            <h2 id="order-address-title">Thông tin nhận hàng</h2>
            <p><strong>{order.shippingAddress.recipient_name}</strong> · {order.shippingAddress.phone}</p>
            <p>{order.shippingAddress.address_line}, {order.shippingAddress.ward}{order.shippingAddress.district ? `, ${order.shippingAddress.district}` : ''}, {order.shippingAddress.province}</p>
          </section>}
        </>}
      </div>
    </main>
    <Footer />
  </>
}
