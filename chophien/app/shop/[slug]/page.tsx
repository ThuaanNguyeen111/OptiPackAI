import Image from 'next/image'
import { notFound } from 'next/navigation'
import { Footer } from '@/components/layout/footer'
import { Header } from '@/components/layout/header'
import { ProductDetail } from '@/components/product/product-detail'
import { pickRelated, RelatedProducts } from '@/components/product/related-products'
import { getProduct, getProducts } from '@optipack/storefront-core/api-client'

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const product = await getProduct((await params).slug)
  if (!product) notFound()
  const related = await getProducts().then((catalog) => pickRelated(catalog, product)).catch(() => [])
  return <><Header cartCount={0} /><main className="page-shell"><div className="product-page"><ProductDetail product={product} /><RelatedProducts products={related} /></div></main><Footer /></>
}
