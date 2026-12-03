import Link from 'next/link'
import { Footer } from '@/components/layout/footer'
import { Header } from '@/components/layout/header'
import { ProductCard } from '@/components/product/product-card'
import { getCategories, getProducts } from '@optipack/storefront-core/api-client'
import { formatVnd, maxDiscountPercent, priceRange, totalAvailable } from '@optipack/storefront-core/product-pricing'
import type { Category } from '@optipack/storefront-core/types'

export default async function HomePage() {
  const [products, categories] = await Promise.all([getProducts(), getCategories().catch((): Category[] => [])])
  const inStock = products.filter((p) => totalAvailable(p) > 0)
  const deals = inStock.filter((p) => maxDiscountPercent(p) > 0).sort((a, b) => maxDiscountPercent(b) - maxDiscountPercent(a))
  // Phiếu đầu trang: món giảm nhiều nhất; chưa có món giảm thì lấy món nổi bật còn hàng.
  const slip = (deals.length > 0 ? deals : inStock.filter((p) => p.isFeatured)).slice(0, 6)
  const rest = inStock.filter((p) => !deals.includes(p)).slice(0, 8)
  const usedCategories = categories.filter((c) => products.some((p) => p.categoryId === c.id))
  const today = new Date().toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' })

  return <>
    <Header cartCount={0} />
    <main>
      <section className="hero">
        <div className="hero-copy">
          <h1>Giá hời,<br />ghi rõ từng dòng.</h1>
          <p>Mỗi món có giá phiên, giá gốc gạch ngang và số còn lại trong kho. Không cần đoán.</p>
          <form className="hero-search" action="/shop" role="search">
            <input name="q" type="search" placeholder="Bạn đang tìm món gì?" aria-label="Tìm sản phẩm" />
            <button className="button" type="submit">Tìm</button>
          </form>
          {usedCategories.length > 0 ? <ul className="hero-categories" aria-label="Danh mục">
            {usedCategories.map((c) => <li key={c.id}><Link href={`/shop?category=${encodeURIComponent(c.id)}`}>{c.name}</Link></li>)}
          </ul> : null}
        </div>
        {slip.length > 0 ? <aside className="slip" aria-labelledby="slip-title">
          <header className="slip-head">
            <h2 id="slip-title">{deals.length > 0 ? 'Phiếu giảm giá hôm nay' : 'Món nổi bật hôm nay'}</h2>
            <time>{today}</time>
          </header>
          <ol className="slip-lines">
            {slip.map((p) => {
              const { min } = priceRange(p)
              const off = maxDiscountPercent(p)
              return <li key={p.id}>
                <Link href={`/shop/${p.slug}`}>
                  <span className="slip-name">{p.name}</span>
                  <span className="slip-leader" aria-hidden="true" />
                  <span className="slip-price">{min ? formatVnd(min) : 'Liên hệ'}</span>
                  {off > 0 ? <span className="slip-off">−{off}%</span> : null}
                </Link>
              </li>
            })}
          </ol>
          <p className="slip-note">Giá có thể khác theo màu, size. Xem từng món để biết số còn lại.</p>
        </aside> : null}
      </section>

      {products.length === 0 ? <section className="section"><p className="empty">Sạp đang soạn hàng, quay lại sau ít phút nhé.</p></section> : null}

      {deals.length > 0 ? <section className="section" aria-labelledby="deals-title">
        <div className="section-heading"><h2 id="deals-title">Đang giảm giá</h2><Link href="/shop?sort=discount">Xem hết món giảm</Link></div>
        <div className="product-grid">{deals.slice(0, 8).map((p) => <ProductCard key={p.id} product={p} />)}</div>
      </section> : null}

      {rest.length > 0 ? <section className="section" aria-labelledby="more-title">
        <div className="section-heading"><h2 id="more-title">Thêm món trên sạp</h2><Link href="/shop">Xem tất cả</Link></div>
        <div className="product-grid">{rest.map((p) => <ProductCard key={p.id} product={p} />)}</div>
      </section> : null}
    </main>
    <Footer />
  </>
}
