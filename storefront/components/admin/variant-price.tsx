'use client'

import { formatVnd, suggestedPrice } from '@optipack/storefront-core/product-pricing'
import { NumberField } from '@/components/ui/number-field'

interface VariantPriceProps {
  label: string
  price: number
  onPrice: (price: number) => void
  /** Giá nhập lô mới nhất bên kho; null = chưa nhập lô nào có giá, undefined = biến thể chưa lưu. */
  importCostVnd?: number | null
  importCostEstimated?: boolean
  /** % lời riêng của SKU; null = theo % chung. */
  markupPercent: number | null
  onMarkup: (markup: number | null) => void
  sharedMarkup: number | null
}

/** Ô giá bán kèm giá nhập và giá gợi ý. Gợi ý không tự đổi giá: Admin bấm dùng, rồi lưu sản phẩm. */
export function VariantPrice({ label, price, onPrice, importCostVnd, importCostEstimated, markupPercent, onMarkup, sharedMarkup }: VariantPriceProps) {
  const suggestion = suggestedPrice(importCostVnd ?? null, markupPercent ?? sharedMarkup)
  return <div className="admin-price">
    <NumberField aria-label={`Giá ${label}`} required thousands min={0} value={price} onChange={(next) => onPrice(next ?? 0)} />
    {importCostVnd === null && <small>Kho chưa có giá nhập</small>}
    {importCostVnd != null && <>
      <small>Giá nhập {formatVnd(importCostVnd)}{importCostEstimated && ' (ước tính)'}</small>
      <label className="admin-markup">Lời %
        <NumberField aria-label={`Phần trăm lời ${label}`} title="Bỏ trống thì theo % lời chung" min={0} max={500} decimals={1} allowEmpty
          placeholder={sharedMarkup === null ? '—' : String(sharedMarkup)} value={markupPercent} onChange={onMarkup} />
      </label>
      {suggestion !== null && (suggestion === price
        ? <small>Đúng giá gợi ý</small>
        : <button type="button" className="admin-suggest" onClick={() => onPrice(suggestion)}>Dùng giá gợi ý {formatVnd(suggestion)}</button>)}
    </>}
  </div>
}
