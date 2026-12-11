import Link from 'next/link'
import { siteConfig } from '@/lib/site-config'

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-brand">
        <span className="brand-stamp">{siteConfig.name}</span>
        <p>Giá phiên, giá gốc và số còn lại ghi rõ trên từng món. Đơn đóng gói và giao qua kho OptiPack.</p>
      </div>
      <nav aria-label="Mua sắm">
        <h2>Mua sắm</h2>
        <Link href="/shop">Tất cả món</Link>
        <Link href="/shop?sort=discount">Giảm nhiều nhất</Link>
        <Link href="/cart">Giỏ hàng</Link>
      </nav>
      <nav aria-label="Tài khoản">
        <h2>Tài khoản</h2>
        <Link href="/account">Tài khoản của tôi</Link>
        <Link href="/account/orders">Đơn của tôi</Link>
        <Link href="/account/returns">Đổi trả</Link>
      </nav>
      <nav aria-label="Nhà phát triển">
        <h2>Nhà phát triển</h2>
        {/* Route /developer chuyển sang Developer Console của sàn (AOFP-532); thẻ a vì không phải trang Next. */}
        <a href="/developer">App key &amp; Open API</a>
      </nav>
      <small>© 2026 {siteConfig.name}</small>
    </footer>
  )
}
