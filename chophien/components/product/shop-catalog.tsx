'use client'

import { useEffect, useMemo, useState } from 'react'
import { ProductCard } from '@/components/product/product-card'
import { maxDiscountPercent, normalizeText, priceRange, totalAvailable } from '@optipack/storefront-core/product-pricing'
import type { Category, Product } from '@optipack/storefront-core/types'

type SortKey = 'featured' | 'discount' | 'price-asc' | 'price-desc' | 'name'

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'featured', label: 'Mặc định' },
  { value: 'discount', label: 'Giảm nhiều nhất' },
  { value: 'price-asc', label: 'Giá thấp đến cao' },
  { value: 'price-desc', label: 'Giá cao đến thấp' },
  { value: 'name', label: 'Tên A–Z' },
]

const PRICE_BANDS: { id: string; label: string; match: (amount: number) => boolean }[] = [
  { id: '', label: 'Tất cả mức giá', match: () => true },
  { id: 'under-200', label: 'Dưới 200.000₫', match: (amount) => amount > 0 && amount < 200_000 },
  { id: '200-500', label: '200.000₫ – 500.000₫', match: (amount) => amount >= 200_000 && amount <= 500_000 },
  { id: '500-1000', label: '500.000₫ – 1.000.000₫', match: (amount) => amount > 500_000 && amount <= 1_000_000 },
  { id: 'over-1000', label: 'Trên 1.000.000₫', match: (amount) => amount > 1_000_000 },
]

function isSortKey(value: string | undefined): value is SortKey {
  return SORT_OPTIONS.some((option) => option.value === value)
}

/** Danh mục trên URL có thể là id, slug hoặc tên ("tops" từ trang chủ). */
function matchesCategory(product: Product, key: string, categories: Category[]): boolean {
  const normalized = key.toLowerCase()
  const category = categories.find((item) => item.id === key || item.slug.toLowerCase() === normalized || item.name.toLowerCase() === normalized)
  if (category) return product.categoryId === category.id || product.categoryName?.toLowerCase() === category.name.toLowerCase()
  return product.categoryId === key || product.categoryName?.toLowerCase() === normalized
}

function matchesName(product: Product, query: string): boolean {
  if (!query) return true
  const name = normalizeText(product.name)
  return query.split(/\s+/).every((word) => name.includes(word))
}

function sortProducts(list: Product[], sort: SortKey): Product[] {
  const lowest = (product: Product) => priceRange(product).min || Number.MAX_SAFE_INTEGER
  if (sort === 'discount') return [...list].sort((a, b) => maxDiscountPercent(b) - maxDiscountPercent(a))
  if (sort === 'price-asc') return [...list].sort((a, b) => lowest(a) - lowest(b))
  if (sort === 'price-desc') return [...list].sort((a, b) => priceRange(b).min - priceRange(a).min)
  if (sort === 'name') return [...list].sort((a, b) => a.name.localeCompare(b.name, 'vi'))
  return list
}

export function ShopCatalog({
  products,
  categories,
  initialCategory,
  initialQuery,
  initialSort,
}: {
  products: Product[]
  categories: Category[]
  initialCategory?: string
  initialQuery?: string
  initialSort?: string
}) {
  const [query, setQuery] = useState(initialQuery ?? '')
  const [category, setCategory] = useState(initialCategory ?? '')
  const [priceBand, setPriceBand] = useState('')
  const [sort, setSort] = useState<SortKey>(isSortKey(initialSort) ? initialSort : 'featured')

  const usedCategories = useMemo(
    () => categories.filter((item) => products.some((product) => matchesCategory(product, item.id, categories))),
    [categories, products],
  )

  useEffect(() => {
    const params = new URLSearchParams()
    if (category) params.set('category', category)
    if (query.trim()) params.set('q', query.trim())
    if (sort !== 'featured') params.set('sort', sort)
    const search = params.toString()
    window.history.replaceState(null, '', search ? `/shop?${search}` : '/shop')
  }, [category, query, sort])

  const categoryKey = category.toLowerCase()
  const activeCategory = category
    ? categories.find((item) => item.id === category || item.slug.toLowerCase() === categoryKey || item.name.toLowerCase() === categoryKey)
    : undefined

  const inCategory = useMemo(
    () => products.filter((product) => !category || matchesCategory(product, category, categories)),
    [products, categories, category],
  )

  const visibleBands = PRICE_BANDS.filter((band) => band.id === '' || inCategory.some((product) => band.match(priceRange(product).min)))

  const visible = useMemo(() => {
    const needle = normalizeText(query)
    const band = PRICE_BANDS.find((item) => item.id === priceBand) ?? PRICE_BANDS[0]!
    const matched = products.filter((product) => {
      if (category && !matchesCategory(product, category, categories)) return false
      if (band && !band.match(priceRange(product).min)) return false
      return matchesName(product, needle)
    })
    const available = matched.filter((product) => totalAvailable(product) > 0)
    const soldOut = matched.filter((product) => totalAvailable(product) === 0)
    return [...sortProducts(available, sort), ...sortProducts(soldOut, sort)]
  }, [products, categories, category, query, sort, priceBand])

  const title = activeCategory?.name ?? (category ? `${category[0]?.toUpperCase() ?? ''}${category.slice(1)}` : 'Tất cả sản phẩm')
  const filtered = Boolean(category || query.trim() || priceBand)
  const reset = () => { setCategory(''); setQuery(''); setPriceBand(''); setSort('featured') }

  return (
    <>
      <div className="page-title shop-heading">
        <h1>{title}</h1>
      </div>

      <div className="shop-layout">
        <aside className="shop-sidebar">
          <section className="shop-filter" aria-labelledby="shop-categories">
            <h2 id="shop-categories">Danh mục</h2>
            <ul>
              <li>
                <button type="button" className={!category ? 'is-active' : ''} onClick={() => setCategory('')}>
                  <span>Tất cả</span>
                  <small>{products.length}</small>
                </button>
              </li>
              {usedCategories.map((item) => {
                const count = products.filter((product) => matchesCategory(product, item.id, categories)).length
                const selected = activeCategory?.id === item.id
                return (
                  <li key={item.id}>
                    <button type="button" className={selected ? 'is-active' : ''} aria-pressed={selected} onClick={() => setCategory(item.id)}>
                      <span>{item.name}</span>
                      <small>{count}</small>
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>

          <section className="shop-filter" aria-labelledby="shop-prices">
            <h2 id="shop-prices">Mức giá</h2>
            <ul>
              {visibleBands.map((band) => {
                const count = band.id ? inCategory.filter((product) => band.match(priceRange(product).min)).length : inCategory.length
                const selected = priceBand === band.id
                return (
                  <li key={band.id || 'all-prices'}>
                    <button type="button" className={selected ? 'is-active' : ''} aria-pressed={selected} onClick={() => setPriceBand(band.id)}>
                      <span>{band.label}</span>
                      <small>{count}</small>
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        </aside>

        <div className="shop-results">
          <label className="shop-search">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Tìm theo tên sản phẩm"
              aria-label="Tìm theo tên sản phẩm"
            />
            {query ? <button type="button" className="shop-search-clear" onClick={() => setQuery('')} aria-label="Xoá từ khoá">×</button> : null}
          </label>

          <div className="shop-toolbar">
            <span className="shop-count">{visible.length} sản phẩm</span>
            <label className="shop-sort">
              <span>Sắp xếp</span>
              <select value={sort} onChange={(event) => setSort(event.target.value as SortKey)} aria-label="Sắp xếp">
                {SORT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
          </div>

          {visible.length ? (
            <div className="product-grid">{visible.map((product) => <ProductCard key={product.id} product={product} />)}</div>
          ) : (
            <div className="empty">
              <p>Không tìm thấy sản phẩm phù hợp{query.trim() ? ` với “${query.trim()}”` : ''}.</p>
              {filtered ? <button type="button" className="button light" onClick={reset}>Xoá bộ lọc</button> : null}
            </div>
          )}
        </div>
      </div>
    </>
  )
}
