'use client'

import { useState } from 'react'
import { ApiError, saveAdminSalePrice } from '@optipack/storefront-core/api-client'
import { NumberField } from '@/components/ui/number-field'

interface SalePriceManagerProps {
  markupPercent: number | null
  disabled: boolean
  onSaved: (markupPercent: number | null) => void
  onUnauthorized: () => void
}

/** % lời chung của cửa hàng. Lưu chỉ đổi giá gợi ý, không đổi giá bán của sản phẩm nào. */
export function SalePriceManager({ markupPercent, disabled, onSaved, onUnauthorized }: SalePriceManagerProps) {
  const [draft, setDraft] = useState(markupPercent)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true); setError(''); setSaved(false)
    try {
      const result = await saveAdminSalePrice(draft)
      onSaved(result.markupPercent); setSaved(true)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) { onUnauthorized(); return }
      setError(err instanceof Error ? err.message : 'Chưa lưu được')
    } finally { setBusy(false) }
  }

  return <form className="admin-sale-price" onSubmit={(event) => void save(event)}>
    <label className="form-field">% lời chung
      <NumberField min={0} max={500} decimals={1} allowEmpty disabled={busy || disabled} placeholder="VD 50" value={draft} onChange={(next) => { setDraft(next); setSaved(false) }} />
    </label>
    <button className="admin-secondary" disabled={busy || disabled || draft === markupPercent}>{busy ? 'Đang lưu…' : 'Lưu %'}</button>
    <p className="admin-hint">Giá gợi ý = giá nhập lô mới nhất cộng % lời, làm tròn lên 1,000₫. Giá bán chỉ đổi khi bạn bấm dùng giá gợi ý rồi lưu sản phẩm.</p>
    <p role="status" className={error ? 'admin-warning' : 'admin-hint'}>{error || (saved ? 'Đã lưu % lời' : '')}</p>
  </form>
}
