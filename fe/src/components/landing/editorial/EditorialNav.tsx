import type { ReactNode } from 'react'
import { BrandMark } from '../../brand/BrandMark'
import { handleLandingHashClick } from '../scroll-landing'
import { LandingAuthCta } from '../LandingAuthCta'
import { LandingUserAvatar } from '../LandingUserAvatar'
import { LANDING_LINKS } from './landing-links'

export function EditorialNav(): ReactNode {
  return (
    <header className="sticky top-0 z-50 border-b border-ed-line bg-ed-sage">
      <div className="ed-wrap flex h-16 items-center gap-8">
        <a
          href="#top"
          onClick={(e) => handleLandingHashClick(e, '#top')}
          className="flex items-center gap-2.5 text-base font-semibold"
        >
          <BrandMark />
          OptiPackAI
        </a>

        {/* Màn hẹp: các liên kết này nằm ở chân trang. */}
        <nav aria-label="Mục trong trang" className="hidden items-center gap-6 sm:flex">
          {LANDING_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              onClick={(e) => handleLandingHashClick(e, link.href)}
              className="ed-link py-2 text-sm font-medium"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <LandingUserAvatar />
          <LandingAuthCta variant="header" />
        </div>
      </div>
    </header>
  )
}
