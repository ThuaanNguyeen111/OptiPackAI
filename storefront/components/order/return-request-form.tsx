'use client'

import { useState } from 'react'
import { createReturn } from '@optipack/storefront-core/api-client'
import { RETURN_REASON_OPTIONS, SHOP_FAULT_RETURN_REASONS } from '@optipack/storefront-core/order-labels'
import { RefundSummary } from './refund-summary'
import type { StorefrontOrderItem, StorefrontReturn } from '@optipack/storefront-core/types'

type Props = {
  orderId: string
  items: StorefrontOrderItem[]
  onCreated: (created: StorefrontReturn) => void
  onCancel: () => void
}

/**
 * Gộp các dòng cùng SKU trong đơn. Cửa hàng chỉ nhận trả TOÀN BỘ đơn (21/12/2026) nên số lượng là
 * số đã nhận: bỏ phần người bán báo giao thiếu (`short_quantity`), khách chưa nhận phần đó.
 */
function groupBySku(items: StorefrontOrderItem[]) {
  const map = new Map<string, { sku: string; name: string; variant: string; quantity: number; amount: number }>()
  for (const item of items) {
    const received = item.quantity - (item.short_quantity ?? 0)
    if (received <= 0) continue
    // Cùng công thức với cửa hàng: đơn giá thực trả × số trả, không gồm phí vận chuyển.
    const amount = Math.round((item.line_total / item.quantity) * received)
    const current = map.get(item.sku_snapshot)
    if (current) { current.quantity += received; current.amount += amount }
    else map.set(item.sku_snapshot, { sku: item.sku_snapshot, name: item.product_name_snapshot, variant: item.variant_snapshot, quantity: received, amount })
  }
  return [...map.values()]
}

export function ReturnRequestForm({ orderId, items, onCreated, onCancel }: Props) {
  const lines = groupBySku(items)
  const [reason, setReason] = useState<string>(RETURN_REASON_OPTIONS[0].value)
  const [choice, setChoice] = useState<'return_refund' | 'exchange' | null>(null)
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  // Lỗi của cửa hàng: khách chọn đổi hoặc hoàn tiền. Lý do khác chỉ hoàn tiền.
  const canExchange = SHOP_FAULT_RETURN_REASONS.includes(reason)
  const type = canExchange ? choice : 'return_refund'

  async function submit() {
    if (!lines.length) { setError('Đơn hàng không có sản phẩm nào để trả.'); return }
    if (!type) { setError('Vui lòng chọn đổi sản phẩm mới hoặc hoàn tiền.'); return }
    setSubmitting(true)
    setError('')
    try {
      const created = await createReturn(orderId, {
        type,
        items: lines.map((line) => ({ sku: line.sku, quantity: line.quantity, reason_code: reason })),
        customerNote: note,
      })
      onCreated(created)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể gửi yêu cầu trả hàng')
    } finally {
      setSubmitting(false)
    }
  }

  return <section className="return-form" aria-labelledby="return-form-title">
    <span className="eyebrow">Trả hàng</span>
    <h2 id="return-form-title">Yêu cầu trả hàng</h2>
    <p className="return-form-hint">Cửa hàng chỉ nhận trả toàn bộ đơn hàng, không trả riêng từng sản phẩm. Yêu cầu được gửi tới cửa hàng và chỉ áp dụng trong 15 ngày kể từ khi bạn nhận hàng.</p>

    <div className="return-form-lines">
      {lines.map((line) => <div className="return-form-line" key={line.sku} style={{ gridTemplateColumns: '1fr auto', cursor: 'default' }}>
        <span className="return-form-line-copy"><strong>{line.name}</strong><small>{line.variant} · {line.sku}</small></span>
        <span style={{ textAlign: 'right' }}><strong>{line.amount.toLocaleString('en-US')}₫</strong><br /><small aria-label={`Số lượng trả của ${line.name}`}>× {line.quantity}</small></span>
      </div>)}
    </div>
    <div className="form-field">
      <label htmlFor="return-reason">Lý do</label>
      <select id="return-reason" value={reason} onChange={(event) => setReason(event.target.value)}>
        {RETURN_REASON_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </div>
    {canExchange && <fieldset className="return-choice">
      <legend>Bạn muốn cửa hàng xử lý thế nào?</legend>
      <label className="delivery-option">
        <input type="radio" name="return-choice" checked={choice === 'exchange'} onChange={() => { setChoice('exchange'); setError('') }} />
        <span><strong>Đổi sản phẩm mới</strong><small className="delivery-option-note">Cửa hàng giao lại đúng sản phẩm bạn đã mua, không thu thêm tiền.</small></span>
      </label>
      <label className="delivery-option">
        <input type="radio" name="return-choice" checked={choice === 'return_refund'} onChange={() => { setChoice('return_refund'); setError('') }} />
        <span><strong>Hoàn tiền</strong><small className="delivery-option-note">Cửa hàng hoàn đủ tiền hàng sau khi nhận lại sản phẩm.</small></span>
      </label>
    </fieldset>}
    {lines.length > 0 && type === 'return_refund' && <RefundSummary amount={lines.reduce((sum, line) => sum + line.amount, 0)} done={false} note={canExchange ? 'Không gồm phí vận chuyển. Cửa hàng hoàn tiền sau khi nhận hàng trả.' : 'Không gồm phí vận chuyển. Cửa hàng kiểm tra hàng trả trước khi hoàn tiền; sản phẩm bị hỏng sẽ không được hoàn.'} />}

    <div className="form-field">
      <label htmlFor="return-note">Ghi chú thêm (không bắt buộc)</label>
      <textarea id="return-note" maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
    </div>

    {error && <p className="error" role="alert">{error}</p>}
    <div className="return-form-actions">
      <button className="button" disabled={submitting} onClick={() => void submit()} type="button">{submitting ? 'Đang gửi...' : type === 'exchange' ? 'Gửi yêu cầu đổi hàng' : 'Gửi yêu cầu trả toàn bộ đơn'}</button>
      <button className="button light" disabled={submitting} onClick={onCancel} type="button">Đóng</button>
    </div>
  </section>
}
