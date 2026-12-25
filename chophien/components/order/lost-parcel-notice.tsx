'use client'

import { useState } from 'react'
import { answerLostParcel } from '@optipack/storefront-core/api-client'
import type { StorefrontOrderDetail } from '@optipack/storefront-core/types'

/** Hãng làm mất kiện hàng: khách chọn nhận gửi lại hoặc không nhận nữa. */
export function LostParcelNotice({ order, onAnswered }: { order: StorefrontOrderDetail; onAnswered: () => Promise<void> }) {
  const [busy, setBusy] = useState<'resend' | 'decline' | null>(null)
  const [error, setError] = useState('')
  const done = order.status === 'cancelled' || order.displayStatus?.isFinal === true
  const lost = (order.lostParcels ?? []).filter((item) => item.state === 'waiting' || (item.state === 'resend' && !done))
  if (order.status === 'cancelled' || lost.length === 0) return null

  const names = (items: { sku: string; quantity: number }[]) => items.map((entry) => {
    const line = order.items.find((item) => item.sku_snapshot.trim().toUpperCase() === entry.sku.trim().toUpperCase())
    return `${line ? [line.product_name_snapshot, line.variant_snapshot].filter(Boolean).join(' ') : entry.sku} × ${entry.quantity}`
  })

  async function answer(lossId: string, decision: 'resend' | 'decline') {
    if (decision === 'decline' && !window.confirm('Bạn không muốn nhận lại các sản phẩm này? Lựa chọn này không đổi lại được.')) return
    setBusy(decision)
    setError('')
    try {
      await answerLostParcel(order.id, lossId, decision)
      await onAnswered()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa gửi được lựa chọn, vui lòng thử lại')
    } finally {
      setBusy(null)
    }
  }

  return <>
    {lost.map((item) => <div className="order-seller-notice order-short-confirm" key={item.id} role="status">
      <strong>{item.state === 'waiting' ? 'Kiện hàng của bạn bị thất lạc' : 'Shop đang gửi lại hàng cho bạn'}</strong>
      <ul className="order-short-options">{names(item.items).map((name) => <li key={name}>{name}</li>)}</ul>
      {item.state === 'waiting' ? <>
        <p>Đơn vị vận chuyển đã làm mất các sản phẩm trên. Shop xin lỗi vì sự cố này. Bạn có muốn nhận gửi lại không? Gửi lại không mất thêm phí, phần không nhận sẽ không tính tiền.</p>
        {!item.inStock && <p>Sản phẩm đang tạm hết hàng nên gửi lại có thể lâu hơn bình thường.</p>}
        <div className="order-short-actions">
          <button className="button" disabled={busy !== null} onClick={() => void answer(item.id, 'resend')} type="button">{busy === 'resend' ? 'Đang gửi...' : 'Nhận gửi lại'}</button>
          <button className="button order-cancel-button" disabled={busy !== null} onClick={() => void answer(item.id, 'decline')} type="button">{busy === 'decline' ? 'Đang gửi...' : 'Không nhận nữa'}</button>
        </div>
      </> : <p>Kho đang chuẩn bị đúng các sản phẩm bị mất. Bạn không phải đặt lại đơn.</p>}
    </div>)}
    {error && <p className="error" role="alert">{error}</p>}
  </>
}
