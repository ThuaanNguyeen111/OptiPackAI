'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect } from 'react'
import type { Product, ProductVariant } from '@/types/storefront'

export type AddedNotice = {
  id: number
  product: Product
  variant: ProductVariant
  quantity: number
}

function variantLabel(variant: ProductVariant): string {
  const parts = [variant.color?.trim(), variant.size?.trim()].filter(Boolean)
  return parts.length > 0 ? parts.join(' · ') : variant.variantName
}

export function CartAddedNotice({ notice, onClose }: { notice: AddedNotice; onClose: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(onClose, 4500)
    return () => window.clearTimeout(timer)
  }, [notice.id, onClose])

  const image = notice.variant.imageUrl || notice.product.thumbnailUrl

  const label = variantLabel(notice.variant)

  return (
    <aside className="cart-notice" role="status" aria-live="polite" aria-label={`Đã thêm ${notice.quantity} ${notice.product.name}, ${label} vào giỏ`} key={notice.id}>
      <p>Đã thêm vào giỏ</p>
      <button className="cart-notice-close" type="button" aria-label="Đóng" onClick={onClose}>×</button>
      <div className="cart-notice-item">
        <span className="cart-notice-thumb">
          <Image src={image} alt="" fill sizes="64px" />
        </span>
        <span>
          <strong>{notice.product.name}</strong>
          <small>{label} · ×{notice.quantity}</small>
        </span>
      </div>
      <Link className="cart-notice-link" href="/cart" onClick={onClose}>Xem giỏ hàng</Link>
    </aside>
  )
}
