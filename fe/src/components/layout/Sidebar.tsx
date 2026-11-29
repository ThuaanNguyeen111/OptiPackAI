/** B1–B2 — một menu bên dùng chung cho mọi vai trò. Danh mục ở `lib/nav-config.ts`. */
import { useEffect, useState, type ReactNode } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import { Link, NavLink } from 'react-router-dom'
import { listMarketplaceShops } from '../../api/marketplace.api'
import { useAuth } from '../../context/use-auth'
import { usePortal } from '../../context/use-portal'
import { usePreserveNavScroll } from '../../hooks/usePreserveNavScroll'
import { useShortageCount } from '../../hooks/useShortageCount'
import { cn } from '../../lib/cn'
import { buildNav, SHORTAGE_PATH, type NavItem } from '../../lib/nav-config'
import { stageOfPath, type FulfillmentStage } from '../../lib/stage-colors'
import { USER_ROLE_LABELS, UserRole } from '../../types/auth'
import { BrandMark } from '../brand/BrandMark'
import { Tooltip } from '../ui/Tooltip'
import { Button } from '../ui/Button'

const STAGE_ICON: Record<FulfillmentStage, string> = {
  pick: 'text-(--ui-sidebar-stage-pick)',
  pack: 'text-(--ui-sidebar-stage-pack)',
  ship: 'text-(--ui-sidebar-stage-ship)',
  return: 'text-(--ui-sidebar-stage-return)',
}

/** Trùng điểm gãy `lg` của Tailwind. */
const DESKTOP_QUERY = '(min-width: 1024px)'

const focusRing = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sidebar-accent'
const iconButton = cn(
  'flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-ink',
  focusRing,
)

/** Chủ cửa hàng: sàn nào đang kết nối (đọc từ BE, không viết cứng). */
function ConnectedPlatforms({ vi, onNavigate }: { vi: boolean; onNavigate: () => void }) {
  const [platforms, setPlatforms] = useState<string[] | 'error' | null>(null)

  useEffect(() => {
    let cancelled = false
    const sources = [
      { id: 'lazada', label: 'Lazada' },
      { id: 'aurelle', label: 'AURELLE' },
    ] as const
    void Promise.all(
      sources.map((source) =>
        listMarketplaceShops(source.id)
          .then((list) => (list.some((shop) => shop.isActive) ? source.label : null))
          .catch(() => 'error' as const),
      ),
    ).then((results) => {
      if (cancelled) return
      setPlatforms(
        results.every((r) => r === 'error')
          ? 'error'
          : results.filter((r): r is 'Lazada' | 'AURELLE' => r !== null && r !== 'error'),
      )
    })
    return () => {
      cancelled = true
    }
  }, [])

  const summary =
    platforms === null
      ? vi ? 'Đang kiểm tra…' : 'Checking…'
      : platforms === 'error'
        ? vi ? 'Chưa đọc được kết nối' : 'Could not load connections'
        : platforms.length > 0
          ? platforms.join(' · ')
          : vi ? 'Chưa kết nối sàn nào' : 'No platform connected'

  return (
    <Link
      to="/app/profile?tab=marketplaces"
      onClick={onNavigate}
      className={cn('block rounded-md border border-sidebar-line px-3 py-2 text-xs hover:bg-sidebar-hover', focusRing)}
    >
      <p className="truncate font-medium text-sidebar-ink">{vi ? 'Kết nối sàn' : 'Connected platforms'}</p>
      <p className="truncate text-sidebar-muted">{summary}</p>
    </Link>
  )
}

/** Số đếm cạnh mục menu. Khi menu thu gọn thì đè lên góc icon. */
function NavCount({ count, collapsed }: { count: number; collapsed: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex min-w-5 items-center justify-center rounded-full bg-sidebar-accent px-1.5 text-xs font-semibold text-sidebar tabular-nums',
        collapsed ? 'absolute -top-0.5 right-0.5' : 'ml-auto shrink-0',
      )}
    >
      {count > 99 ? '99+' : count}
    </span>
  )
}

function SidebarPanel({
  collapsed,
  closeButton,
  shortageCount,
  previewRole,
}: {
  collapsed: boolean
  closeButton: ReactNode
  shortageCount: number | null
  previewRole?: UserRole
}) {
  const { toggleSidebar, locale, setMobileNavOpen } = usePortal()
  const { session, features } = useAuth()
  const { navRef, onNavLinkMouseDown, rememberScroll } = usePreserveNavScroll()
  const vi = locale === 'vi'
  const role = previewRole ?? session?.role ?? UserRole.STORE_OWNER
  const groups = buildNav(role, features)
  const closeMobile = () => setMobileNavOpen(false)

  const link = (item: NavItem) => {
    const label = vi ? item.labelVi : item.labelEn
    const stage = stageOfPath(item.to)
    const Icon = item.icon
    const count = item.to === SHORTAGE_PATH && shortageCount ? shortageCount : 0
    const countText = count > 0 ? (vi ? `${count} nhóm cần xử lý` : `${count} groups to handle`) : null
    const hint = countText ? `${label}, ${countText}` : label
    const anchor = (
      <NavLink
        to={item.to}
        end={item.end}
        aria-label={collapsed || countText ? hint : undefined}
        onMouseDown={onNavLinkMouseDown}
        onClick={() => {
          rememberScroll()
          closeMobile()
        }}
        className={({ isActive }) =>
          cn(
            'relative flex min-h-9 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors',
            focusRing,
            collapsed && 'justify-center',
            isActive
              ? 'bg-sidebar-selected font-medium text-sidebar-ink shadow-[inset_3px_0_0_var(--ui-sidebar-accent)]'
              : 'text-sidebar-item hover:bg-sidebar-hover hover:text-sidebar-ink',
          )
        }
      >
        <Icon aria-hidden className={cn('size-5 shrink-0', stage && STAGE_ICON[stage])} strokeWidth={1.75} />
        {collapsed ? null : <span className="min-w-0">{label}</span>}
        {count > 0 ? <NavCount count={count} collapsed={collapsed} /> : null}
      </NavLink>
    )
    if (!collapsed) return anchor
    return (
      <Tooltip content={hint} side="right" className="flex w-full">
        {anchor}
      </Tooltip>
    )
  }

  return (
    <>
      <div
        className={cn(
          'flex shrink-0 border-b border-sidebar-line',
          collapsed ? 'flex-col items-center gap-1.5 py-2.5' : 'h-14 items-center justify-between gap-2 px-3',
        )}
      >
        <Link to="/" className={cn('flex min-w-0 items-center gap-2 rounded-md', focusRing)} aria-label="OptiPackAI — về trang chủ">
          <BrandMark className="size-8 shrink-0" />
          {collapsed ? null : <span className="truncate text-sm font-semibold text-sidebar-ink">OptiPackAI</span>}
        </Link>
        {closeButton ?? (
          <Button
            variant="ghost"
            onClick={toggleSidebar}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Mở rộng sidebar' : 'Thu gọn sidebar'}
            className={cn('h-auto', iconButton)}
          >
            {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </Button>
        )}
      </div>

      {collapsed ? null : (
        <div className="shrink-0 border-b border-sidebar-line p-3">
          {role === UserRole.STORE_OWNER ? (
            <ConnectedPlatforms vi={vi} onNavigate={closeMobile} />
          ) : (
            <p className="rounded-md border border-sidebar-line px-3 py-2 text-xs font-medium text-sidebar-accent-ink">
              {role === UserRole.ADMIN
                ? vi ? 'Bảng điều khiển Admin' : 'Admin console'
                : vi ? USER_ROLE_LABELS[role].vi : USER_ROLE_LABELS[role].en}
            </p>
          )}
        </div>
      )}

      <nav
        ref={navRef}
        aria-label={vi ? 'Menu chính' : 'Main menu'}
        // Cuộn được nhưng ẩn thanh cuộn; không để trình duyệt tự kéo mục đang chọn lên đầu.
        className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2 [overflow-anchor:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {groups.map((group) => (
          <div key={group.id} className="flex flex-col gap-1">
            {group.label && !collapsed ? (
              <p className="mt-2 px-2.5 text-xs font-medium text-sidebar-muted">{vi ? group.label.vi : group.label.en}</p>
            ) : null}
            {group.items.map((item) => (
              <div key={item.to}>{link(item)}</div>
            ))}
          </div>
        ))}
      </nav>
    </>
  )
}

/** `previewRole`: chỉ dùng ở trang mẫu /ui — hiện menu của vai trò đó, không gọi API đếm. */
export function Sidebar({ previewRole }: { previewRole?: UserRole } = {}) {
  const { sidebarCollapsed, mobileNavOpen, setMobileNavOpen } = usePortal()
  const { session, features } = useAuth()
  // Gọi ở đây để menu cố định và ngăn trượt dùng chung một lần lấy số.
  const shortageCount = useShortageCount(
    previewRole === undefined &&
      session !== null &&
      buildNav(session.role, features).some((g) => g.items.some((i) => i.to === SHORTAGE_PATH)),
  )

  // Kéo rộng cửa sổ khi ngăn đang mở: phải đóng hẳn. Chỉ ẩn bằng CSS thì trang vẫn bị khoá chuột.
  useEffect(() => {
    if (!mobileNavOpen) return
    const wide = window.matchMedia(DESKTOP_QUERY)
    const closeIfWide = () => {
      if (wide.matches) setMobileNavOpen(false)
    }
    closeIfWide()
    wide.addEventListener('change', closeIfWide)
    return () => wide.removeEventListener('change', closeIfWide)
  }, [mobileNavOpen, setMobileNavOpen])

  return (
    <>
      <aside
        className={cn(
          'hidden shrink-0 flex-col overflow-hidden bg-sidebar transition-[width] lg:flex',
          sidebarCollapsed ? 'w-[72px]' : 'w-60',
        )}
      >
        <SidebarPanel
          collapsed={sidebarCollapsed}
          closeButton={null}
          shortageCount={shortageCount}
          previewRole={previewRole}
        />
      </aside>

      {/* Điện thoại / màn hẹp: ngăn trượt; Radix lo Esc, giữ focus và khoá cuộn nền. */}
      <DialogPrimitive.Root open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <DialogPrimitive.Portal>
          {/* eslint-disable-next-line no-restricted-syntax -- lớp phủ của ngăn menu, dựng bằng Radix */}
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-overlay lg:hidden" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 left-0 z-50 flex w-60 flex-col bg-sidebar shadow-lg lg:hidden"
          >
            <DialogPrimitive.Title className="sr-only">Menu</DialogPrimitive.Title>
            <SidebarPanel
              collapsed={false}
              shortageCount={shortageCount}
              previewRole={previewRole}
              closeButton={
                <DialogPrimitive.Close className={iconButton} aria-label="Đóng menu">
                  <X className="size-4" />
                </DialogPrimitive.Close>
              }
            />
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  )
}
