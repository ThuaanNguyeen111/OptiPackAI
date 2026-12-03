'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { useCart } from '@/components/cart/cart-provider'
import { siteConfig } from '@/lib/site-config'

const iconProps = {
  width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.75, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true,
}

export function Header({ cartCount: fallbackCount = 0 }: { cartCount?: number }) {
  const { count: currentCount } = useCart()
  const cartCount = currentCount || fallbackCount
  const [menuOpen, setMenuOpen] = useState(false)
  const [stamped, setStamped] = useState(false)
  const previousCount = useRef(cartCount)
  const mountedAt = useRef(0)

  useEffect(() => {
    mountedAt.current = Date.now()
  }, [])

  // Khoảnh khắc chuyển động duy nhất của trang: số trong giỏ "đóng dấu" xuống khi vừa thêm món.
  useEffect(() => {
    const increased = cartCount > previousCount.current
    previousCount.current = cartCount
    if (!increased || Date.now() - mountedAt.current < 800) return
    setStamped(true)
    const timer = window.setTimeout(() => setStamped(false), 600)
    return () => window.clearTimeout(timer)
  }, [cartCount])

  return (
    <header className="site-header">
      <Link className="brand" href="/" aria-label={`${siteConfig.name} — trang chủ`}>
        <span className="brand-stamp">{siteConfig.name}</span>
      </Link>
      <form className="header-search" action="/shop" role="search">
        <svg {...iconProps} width={18} height={18}><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
        <input name="q" type="search" placeholder="Tìm áo, quần, túi…" aria-label="Tìm sản phẩm" />
      </form>
      <button className="mobile-menu" type="button" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen} aria-controls="main-nav" aria-label={menuOpen ? 'Đóng menu' : 'Mở menu'}>
        <svg {...iconProps}>{menuOpen ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}</svg>
      </button>
      <nav id="main-nav" className={menuOpen ? 'main-nav open' : 'main-nav'} aria-label="Danh mục chính">
        <Link href="/shop">Tất cả món</Link>
        <Link href="/shop?sort=discount">Giảm nhiều nhất</Link>
        <Link href="/account/orders">Đơn của tôi</Link>
      </nav>
      <div className="header-actions">
        <Link href="/account" aria-label="Tài khoản" className="icon-link">
          <svg {...iconProps}><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></svg>
        </Link>
        <Link className={stamped ? 'cart-link icon-link is-stamped' : 'cart-link icon-link'} href="/cart" aria-label={`Giỏ hàng, ${cartCount} sản phẩm`}>
          <svg {...iconProps}><path d="M3 4h2l2.2 11h10.6L20 7H6.2" /><circle cx="9" cy="19.5" r="1.3" /><circle cx="17" cy="19.5" r="1.3" /></svg>
          <span className="cart-count">{cartCount}</span>
        </Link>
      </div>
    </header>
  )
}
