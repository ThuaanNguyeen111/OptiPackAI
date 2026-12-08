import Image from 'next/image'
import Link from 'next/link'
import { formatVnd, priceRange, totalAvailable } from '@optipack/storefront-core/product-pricing'
import type { Product } from '@optipack/storefront-core/types'
import { siteConfig } from '@/lib/site-config'

export function pickRelated(catalog: Product[], current: Product, limit = 4): Product[] {
  const others = catalog.filter((item) => item.id !== current.id && item.slug !== current.slug && item.status !== 'hidden' && item.status !== 'draft')
  const sameCategory = others.filter((item) => (current.categoryId && item.categoryId === current.categoryId) || (current.categoryName && item.categoryName === current.categoryName))
  const rest = others.filter((item) => !sameCategory.includes(item))
  const inStockFirst = (list: Product[]) => [...list.filter((item) => totalAvailable(item) > 0), ...list.filter((item) => totalAvailable(item) <= 0)]
  return [...inStockFirst(sameCategory), ...inStockFirst(rest)].slice(0, limit)
}

export function RelatedProducts({ products }: { products: Product[] }) {
  if (products.length === 0) return null
  return (
    <aside className="related-rail" aria-labelledby="related-title">
      <span className="eyebrow">Gợi ý cho bạn</span>
      <h2 id="related-title">Sản phẩm liên quan</h2>
      <ul className="related-list">
        {products.map((product) => {
          const { min, max } = priceRange(product)
          const soldOut = totalAvailable(product) <= 0
          const price = min === 0 ? 'Liên hệ' : min === max ? formatVnd(min) : `Từ ${formatVnd(min)}`
          return (
            <li key={product.id}>
              <Link className={soldOut ? 'related-card is-sold-out' : 'related-card'} href={`/shop/${product.slug}`}>
                <span className="related-thumb">
                  <Image src={product.thumbnailUrl} alt="" fill sizes="72px" />
                </span>
                <span className="related-copy">
                  <small>{product.categoryName ?? siteConfig.name}</small>
                  <strong>{product.name}</strong>
                  <em>{soldOut ? 'Hết hàng' : price}</em>
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </aside>
  )
}
