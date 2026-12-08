import type { ReactNode } from 'react'
import { handleLandingHashClick } from '../scroll-landing'
import { LandingAuthCta } from '../LandingAuthCta'
import { LANDING_LINKS } from './landing-links'

export function EditorialFooter(): ReactNode {
  return (
    <footer className="carton carton-edge-top ed-carton">
      <div className="ed-wrap flex flex-col items-start gap-8 pt-16 pb-14 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="ed-title">Có tài khoản rồi thì đăng nhập để vào việc.</h2>
          <p className="ed-lead">Tài khoản do Admin cấp. Quên mật khẩu thì tự đặt lại qua email.</p>
        </div>
        <LandingAuthCta variant="footer" />
      </div>
      <div className="ed-wrap flex flex-col gap-x-8 gap-y-3 border-t border-ed-line py-5 text-sm sm:flex-row sm:items-center">
        <nav aria-label="Mục trong trang, chân trang" className="flex gap-6 sm:mr-auto">
          {LANDING_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              onClick={(e) => handleLandingHashClick(e, link.href)}
              className="ed-link py-2 font-medium"
            >
              {link.label}
            </a>
          ))}
        </nav>
        <span>Đồ án tốt nghiệp FA26SE036</span>
        <span>© {new Date().getFullYear()} OptiPackAI · AOFP Capstone</span>
      </div>
    </footer>
  )
}
