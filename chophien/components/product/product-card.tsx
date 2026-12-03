import Image from 'next/image'
import Link from 'next/link'
import { formatVnd, maxDiscountPercent, priceRange, totalAvailable } from '@optipack/storefront-core/product-pricing'
import type { Product } from '@optipack/storefront-core/types'

/** Giá gốc của biến thể rẻ nhất — chỉ hiện khi thật sự cao hơn giá bán. */
function compareAt(product: Product, min: number): number | null {
  const cheapest = product.variants.find((v) => v.price === min)
  return cheapest?.compareAtPrice && cheapest.compareAtPrice > min ? cheapest.compareAtPrice : null
}

export function ProductCard({ product }: { product: Product }) {
  const { min, max } = priceRange(product)
  const available = totalAvailable(product)
  const soldOut = available === 0
  const discount = maxDiscountPercent(product)
  const original = compareAt(product, min)
  const colors = new Set(product.variants.map((v) => v.color?.trim()).filter(Boolean)).size
  const sizes = new Set(product.variants.map((v) => v.size?.trim()).filter(Boolean)).size
  const options = [colors > 1 ? `${colors} màu` : null, sizes > 1 ? `${sizes} size` : null].filter(Boolean).join(' · ')

  return (
    <article className={`product-card${soldOut ? ' is-sold-out' : ''}`}>
      <Link href={`/shop/${product.slug}`} aria-label={soldOut ? `${product.name}, hết hàng` : product.name}>
        <div className="product-image">
          <Image className="product-image-main" src={product.thumbnailUrl} alt="" fill sizes="(max-width: 700px) 50vw, 25vw" />
          {soldOut ? <span className="stamp stamp-muted">Hết hàng</span> : discount > 0 ? <span className="stamp">−{discount}%</span> : null}
        </div>
        <div className="product-card-info">
          <h3>{product.name}</h3>
          <div className="ticket-line">
            <strong>{min === 0 ? 'Liên hệ' : min === max ? formatVnd(min) : `từ ${formatVnd(min)}`}</strong>
            {original ? <s aria-label={`Giá gốc ${formatVnd(original)}`}>{formatVnd(original)}</s> : null}
          </div>
          <p className="product-card-meta">
            {soldOut ? 'Tạm hết' : `Còn ${available}`}{options ? ` · ${options}` : ''}
          </p>
        </div>
      </Link>
    </article>
  )
}
