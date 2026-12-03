import Image from 'next/image'
import Link from 'next/link'
import { Footer } from '@/components/layout/footer'
import { Header } from '@/components/layout/header'
import { ProductCard } from '@/components/product/product-card'
import { getProducts } from '@optipack/storefront-core/api-client'
import { siteConfig } from '@/lib/site-config'

export default async function HomePage() {
  const products = await getProducts()
  return <><Header cartCount={0} /><main><section className="hero"><div className="hero-copy"><span className="eyebrow">Spring / Summer 2026</span><h1>Essentials for every day.</h1><p>Những thiết kế tối giản, chất liệu dễ chịu và đủ linh hoạt để đồng hành cùng bạn mỗi ngày.</p><Link className="button" href="/shop">Khám phá bộ sưu tập</Link></div><div className="hero-image"><Image src="/kaira-assets/images/banner-image-1.jpg" alt={`${siteConfig.name} collection`} fill priority sizes="50vw" /></div></section><section className="section"><div className="section-heading"><h2>New arrivals</h2><Link href="/shop">Xem tất cả →</Link></div><div className="product-grid">{products.filter((product) => product.isFeatured).slice(0, 4).map((product) => <ProductCard key={product.id} product={product} />)}</div></section><section className="section"><div className="section-heading"><h2>Complete the look</h2><Link href="/shop">Khám phá tất cả →</Link></div><div className="category-strip">{[['tops','Tops'],['dresses','Dresses'],['bags','Bags'],['accessories','Accessories'],['bottoms','Bottoms'],['shoes','Shoes']].map(([slug, name], index) => <Link key={slug} className="category-tile" href={`/shop?category=${slug}`}><span>{String(index + 1).padStart(2, '0')}</span><h3>{name}</h3></Link>)}</div></section></main><Footer /></>
}
