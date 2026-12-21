'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { Footer } from '@/components/layout/footer'
import { Header } from '@/components/layout/header'
import type { StorefrontOrder } from '@optipack/storefront-core/types'
import { ApiError, getOrders } from '@optipack/storefront-core/api-client'
import { getFulfillmentStatusLabel, getOrderStatusLabel } from '@optipack/storefront-core/order-labels'

export default function OrdersPage() {
  const router = useRouter()
  const [orders, setOrders] = useState<StorefrontOrder[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')

  useEffect(() => {
    // Không phụ thuộc cache localStorage: server là nguồn sự thật, 401 → về trang đăng nhập.
    getOrders()
      .then(setOrders)
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) return router.push('/auth/login?returnTo=/account/orders')
        setError(err instanceof Error ? err.message : 'Không thể tải đơn hàng')
      })
      .finally(() => setLoading(false))
  }, [router])

  // Tìm theo mã đơn hàng: không phân biệt hoa thường, bỏ khoảng trắng và dấu gạch (gõ "mxx41" cũng ra KA-MXX41...).
  const key = (value: string) => value.toLowerCase().replace(/[\s-]/g, '')
  const wanted = key(query)
  const shown = wanted ? orders.filter((order) => key(order.orderNumber).includes(wanted)) : orders

  return <>
    <Header />
    <main className="page-shell">
      <div className="page-title orders-page-title">
        <span className="eyebrow">Đơn hàng của bạn</span>
        <h1>Lịch sử đơn hàng</h1>
      </div>
      {error && <p className="error">{error}</p>}
      {!loading && !error && orders.length > 0 && <div className="orders-search">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Tìm theo mã đơn hàng, ví dụ KA-MXX41…"
          aria-label="Tìm theo mã đơn hàng"
        />
      </div>}
      {loading && !error ? <p className="order-loading">Đang tải đơn hàng...</p> : !error && !orders.length ? <div className="empty">Bạn chưa có đơn hàng nào. <Link href="/shop">Khám phá sản phẩm →</Link></div> : !shown.length ? <div className="empty">Không có đơn hàng nào khớp “{query.trim()}”. <button type="button" className="orders-search-clear" onClick={() => setQuery('')}>Xóa tìm kiếm</button></div> : <div className="orders-list">
        {shown.map((order) => <Link className="order-row" href={`/account/orders/${order.id}`} key={order.id}>
          <div className="order-row-main">
            <span className="order-label">Mã đơn hàng</span>
            <h3>{order.orderNumber}</h3>
            <p>{new Date(order.createdAt).toLocaleDateString('vi-VN')}</p>
          </div>
          <div className="order-status-group">
            {/* 23/10/2026 — cùng 1 nhãn với trang chi tiết (BE trả displayStatus); bản cũ không có thì dùng cách cũ */}
            <span className={`order-status order-status-tone-${order.displayStatus?.tone ?? 'info'}`}>{order.displayStatus?.label ?? (order.status === 'cancelled' ? getOrderStatusLabel(order.status, order.cancelSource) : getFulfillmentStatusLabel(order.fulfillmentStatus))}</span>
            {order.activeReturn && <span className="order-status order-status-return">Đang yêu cầu trả hàng</span>}
            {/* 29/10/2026 — hỏa tốc: nhãn riêng + "Trễ" khi quá giờ hẹn */}
            {order.deliveryOption === 'express' && <span className="order-status order-status-express">Hỏa tốc</span>}
            {order.isLate && <span className="order-status order-status-late">Trễ</span>}
          </div>
          <div className="order-total">
            <span>Tổng thanh toán</span>
            <strong>{order.totalAmount.toLocaleString('en-US')}₫</strong>
          </div>
          <span className="order-arrow" aria-hidden="true">→</span>
        </Link>)}
      </div>}
    </main>
    <Footer />
  </>
}
