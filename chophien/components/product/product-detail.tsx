'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import type { Product, ProductVariant } from '@optipack/storefront-core/types'
import { useCart } from '@/components/cart/cart-provider'
import { NumberField } from '@/components/ui/number-field'
import { isCustomerSignedIn } from '@optipack/storefront-core/api-client'

type VariantOption = { item: ProductVariant; color: string; size: string }

function splitVariant(item: ProductVariant): { color: string; size: string } {
  const color = item.color?.trim() ?? ''
  const size = item.size?.trim() ?? ''
  if (color || size) return { color, size }
  const [head, ...rest] = item.variantName.split(/\s*\/\s*/)
  if (rest.length > 0) return { color: head.trim(), size: rest.join(' / ').trim() }
  return { color: item.variantName.trim(), size: '' }
}

function uniqueValues(options: VariantOption[], key: 'color' | 'size'): string[] {
  return [...new Set(options.map((option) => option[key]).filter(Boolean))]
}

export function ProductDetail({ product }: { product: Product }) {
  const { add } = useCart()
  const gallery = product.galleryImages?.length ? product.galleryImages : [product.thumbnailUrl]
  const [selectedImage, setSelectedImage] = useState(0)
  const firstBuyable = product.variants.find((item) => item.availableQuantity > 0)
  const [selectedId, setSelectedId] = useState(
    firstBuyable?.id ?? product.variants.find((item) => item.isDefault)?.id ?? product.variants[0]?.id,
  )
  const [quantity, setQuantity] = useState(1)
  // 21/12/2026 (Thuận chốt) — chưa đăng nhập thì không cho thêm vào giỏ, báo đăng nhập trước.
  const [needLogin, setNeedLogin] = useState(false)
  const [addedTick, setAddedTick] = useState(0)
  const variant = product.variants.find((item) => item.id === selectedId) ?? product.variants[0]
  const justAdded = addedTick > 0

  useEffect(() => {
    if (addedTick === 0) return
    const timer = window.setTimeout(() => setAddedTick(0), 1800)
    return () => window.clearTimeout(timer)
  }, [addedTick])

  if (!variant) return null

  const soldOut = variant.availableQuantity <= 0
  const options: VariantOption[] = product.variants.map((item) => ({ item, ...splitVariant(item) }))
  const colors = uniqueValues(options, 'color')
  const sizes = uniqueValues(options, 'size')
  const current = options.find((option) => option.item.id === variant.id) ?? options[0]

  function choose(next: VariantOption | undefined) {
    if (!next || next.item.availableQuantity <= 0) return
    setSelectedId(next.item.id)
    setQuantity(1)
  }

  function selectColor(color: string) {
    const pool = options.filter((option) => option.color === color && option.item.availableQuantity > 0)
    choose(pool.find((option) => option.size === current?.size) ?? pool[0])
  }

  function selectSize(size: string) {
    choose(options.find((option) => option.color === current?.color && option.size === size && option.item.availableQuantity > 0))
  }

  return <div className="product-detail">
    <div className="gallery-layout">
      <div className="gallery-thumbs" aria-label="Ảnh sản phẩm">
        {gallery.map((image, index) => <button
          className={index === selectedImage ? 'gallery-thumb selected' : 'gallery-thumb'}
          key={image}
          type="button"
          aria-label={`Xem ảnh ${index + 1}`}
          aria-pressed={index === selectedImage}
          onClick={() => setSelectedImage(index)}
        >
          <Image src={image} alt="" fill sizes="80px" />
        </button>)}
      </div>
      <div className="gallery-main">
        <Image src={gallery[selectedImage]} alt={product.name} fill priority sizes="(max-width: 800px) 100vw, 50vw" />
        <span className="gallery-counter">{selectedImage + 1} / {gallery.length}</span>
      </div>
    </div>

    <div className="detail-copy">
      {product.categoryName ? <nav className="detail-crumbs" aria-label="Đường dẫn"><Link href="/shop">Sản phẩm</Link> / <Link href={`/shop?category=${encodeURIComponent(product.categoryId ?? product.categoryName)}`}>{product.categoryName}</Link></nav> : null}
      <h1>{product.name}</h1>
      <div className="detail-price">
        <strong>{variant.price.toLocaleString('en-US')}₫</strong>
        {variant.compareAtPrice && variant.compareAtPrice > variant.price ? <>
          <s aria-label={`Giá gốc ${variant.compareAtPrice.toLocaleString('en-US')}₫`}>{variant.compareAtPrice.toLocaleString('en-US')}₫</s>
          <span className="stamp">−{Math.round((1 - variant.price / variant.compareAtPrice) * 100)}%</span>
        </> : null}
      </div>
      <p className="detail-description">{product.description}</p>

      <div className="variant-picker">
        {colors.length > 0 && <div className="variant-group">
          <span className="variant-picker-label">Màu</span>
          <div className="variant-list">
            {colors.map((color) => {
              const unavailable = !options.some((option) => option.color === color && option.item.availableQuantity > 0)
              const selected = current?.color === color
              return <button
                className={['variant-button', selected ? 'selected' : '', unavailable ? 'sold-out' : ''].filter(Boolean).join(' ')}
                key={color}
                type="button"
                disabled={unavailable}
                aria-pressed={selected}
                aria-label={unavailable ? `${color}, hết hàng` : color}
                onClick={() => selectColor(color)}
              >{color}</button>
            })}
          </div>
        </div>}
        {sizes.length > 0 && <div className="variant-group">
          <span className="variant-picker-label">Size</span>
          <div className="variant-list">
            {sizes.map((size) => {
              const match = options.find((option) => option.color === current?.color && option.size === size)
              const unavailable = !match || match.item.availableQuantity <= 0
              const selected = current?.size === size
              return <button
                className={['variant-button', selected ? 'selected' : '', unavailable ? 'sold-out' : ''].filter(Boolean).join(' ')}
                key={size}
                type="button"
                disabled={unavailable}
                aria-pressed={selected}
                aria-label={unavailable ? `Size ${size}, hết hàng` : `Size ${size}`}
                onClick={() => selectSize(size)}
              >{size}</button>
            })}
          </div>
        </div>}
      </div>

      <div className="quantity-row">
        <label>Số lượng
          <span className="quantity-control">
            <button type="button" aria-label="Giảm số lượng" disabled={soldOut || quantity <= 1} onClick={() => setQuantity((current) => Math.max(1, current - 1))}>−</button>
            {/* 21/12/2026 — gõ đè số mới thoải mái, kiểm khi rời ô (1…tồn) */}
            <NumberField
              aria-label="Số lượng"
              min={1}
              max={Math.max(1, variant.availableQuantity)}
              value={soldOut ? 0 : quantity}
              disabled={soldOut}
              onChange={(next) => setQuantity(next ?? 1)}
            />
            <button type="button" aria-label="Tăng số lượng" disabled={soldOut || quantity >= variant.availableQuantity} onClick={() => setQuantity((current) => Math.min(variant.availableQuantity, current + 1))}>+</button>
          </span>
        </label>
        {/* 22/10/2026 — hết hàng (kể cả SKU chưa do kho OptiPack quản) → không cho thêm vào giỏ */}
        <button
          className={justAdded ? 'button is-added' : 'button'}
          type="button"
          disabled={soldOut}
          onClick={() => { void (async () => { if (!(await isCustomerSignedIn())) { setNeedLogin(true); return } setNeedLogin(false); add(product, variant, quantity); setAddedTick((tick) => tick + 1) })() }}
        >{soldOut ? 'Hết hàng' : justAdded ? 'Đã thêm' : 'Thêm vào giỏ'}</button>
      </div>
      {needLogin && <p className="login-required-note" role="alert">Vui lòng <a href={`/auth/login?returnTo=${encodeURIComponent(typeof window === 'undefined' ? '/' : window.location.pathname)}`}>đăng nhập</a> trước khi thêm vào giỏ và đặt hàng.</p>}
      <p className="stock-note">{soldOut ? 'Phiên bản này tạm hết hàng.' : `Còn ${variant.availableQuantity} sản phẩm.`}</p>

      {product.sizeChart?.length > 0 && <section className="size-guide" aria-labelledby="size-guide-title">
        <div className="size-guide-heading"><div><h2 id="size-guide-title">Bảng size</h2></div><span>cm</span></div>
        <div className="size-table-wrap"><table><thead><tr><th>Size</th>{product.sizeChartType === 'shoes' ? <th>Bàn chân</th> : <><th>Ngực</th><th>Eo</th><th>Hông</th><th>Dài</th></>}</tr></thead><tbody>{product.sizeChart.map((row) => <tr key={row.size}><th scope="row">{row.size}</th>{product.sizeChartType === 'shoes' ? <td>{row.length_cm ?? '—'}</td> : <><td>{row.bust_cm ?? '—'}</td><td>{row.waist_cm ?? '—'}</td><td>{row.hip_cm ?? '—'}</td><td>{row.length_cm ?? '—'}</td></>}</tr>)}</tbody></table></div>
        {product.sizeGuideNote && <p className="size-guide-note">{product.sizeGuideNote}</p>}
      </section>}
      {!product.sizeChart?.length && product.sizeGuideNote && <p className="size-guide-note size-guide-note-standalone">{product.sizeGuideNote}</p>}
    </div>
  </div>
}
