/** B1–B2 — một menu bên dùng chung cho mọi vai trò. Danh mục ở `lib/nav-config.ts`. */
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { ChevronRight, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { listAllMarketplaceShops } from '../../api/marketplace.api'
import { useAuth } from '../../context/use-auth'
import { usePortal } from '../../context/use-portal'
import { usePreserveNavScroll } from '../../hooks/usePreserveNavScroll'
import { isOwnGroupsRole } from '../../lib/rbac'
import { useIncidentCount, useReturnWorkCount, useShortageCount } from '../../hooks/useShortageCount'
import { cn } from '../../lib/cn'
import {
  ADMIN_RETURNS_PATH,
  buildNav,
  INCIDENTS_PATH,
  ORDER_GROUPS_PATH,
  RETURNS_PATH,
  type NavGroup,
  type NavItem,
} from '../../lib/nav-config'
import { stageOfPath, type FulfillmentStage } from '../../lib/stage-colors'
import { USER_ROLE_LABELS, UserRole } from '../../types/auth'
import { BrandMark } from '../brand/BrandMark'
import { HandlingMarks } from '../landing/editorial/PackedCartonIllustration'
import { Tooltip } from '../ui/Tooltip'
import { Button } from '../ui/Button'
import { platformName } from '../../lib/platforms'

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
    void listAllMarketplaceShops()
      .then((shops) => {
        if (cancelled) return
        setPlatforms([...new Set(shops.filter((shop) => shop.isActive).map((shop) => platformName(shop.platform)))])
      })
      .catch(() => {
        if (!cancelled) setPlatforms('error')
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
/** Số đếm gắn vào một mục menu: số + câu đọc cho trình đọc màn hình. */
type NavBadge = { count: number; vi: string; en: string }
type NavBadges = Record<string, NavBadge>

function NavCount({ count, collapsed }: { count: number; collapsed: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex min-w-5 items-center justify-center rounded-full bg-danger px-1.5 text-xs font-semibold text-on-danger tabular-nums',
        collapsed ? 'absolute top-0 right-0' : 'ml-auto shrink-0',
      )}
    >
      {count > 99 ? '99+' : count}
    </span>
  )
}

const OPEN_GROUPS_KEY = 'optipack-nav-groups'

function containsPath(group: NavGroup, pathname: string): boolean {
  return group.items.some((item) => pathname === item.to || (!item.end && pathname.startsWith(`${item.to}/`)))
}

function readOpenGroups(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(OPEN_GROUPS_KEY) ?? '{}') as Record<string, boolean>
  } catch {
    return {}
  }
}

/** Đóng/mở từng nhóm: nhớ lựa chọn của người dùng, và tự mở khi chuyển tới một trang trong nhóm. */
function useOpenGroups(groups: NavGroup[]): { isOpen: (group: NavGroup) => boolean; toggle: (group: NavGroup) => void } {
  const { pathname } = useLocation()
  const openInside = (choices: Record<string, boolean>) => {
    const active = groups.find((group) => group.label && containsPath(group, pathname))
    return active ? { ...choices, [active.id]: true } : choices
  }
  const [state, setState] = useState(() => ({ pathname, choices: openInside(readOpenGroups()) }))
  if (state.pathname !== pathname) setState({ pathname, choices: openInside(state.choices) })

  const isOpen = (group: NavGroup) => state.choices[group.id] ?? !group.defaultClosed
  const toggle = (group: NavGroup) => {
    const choices = { ...state.choices, [group.id]: !isOpen(group) }
    localStorage.setItem(OPEN_GROUPS_KEY, JSON.stringify({ ...readOpenGroups(), [group.id]: choices[group.id] }))
    setState({ pathname, choices })
  }
  return { isOpen, toggle }
}

/** Thanh cuộn của menu bị ẩn, nên cần dấu hiệu khác khi bên dưới còn mục. */
function useMoreBelow(ref: RefObject<HTMLElement | null>): { moreBelow: boolean; measure: () => void } {
  const [moreBelow, setMoreBelow] = useState(false)
  const measure = useCallback(() => {
    const el = ref.current
    if (el) setMoreBelow(el.scrollHeight - el.clientHeight - el.scrollTop > 4)
  }, [ref])
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    // Theo dõi cả khung lẫn từng nhóm: đổi chiều cao cửa sổ hay mở nhóm đều đo lại.
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    for (const child of el.children) observer.observe(child)
    return () => observer.disconnect()
  })
  return { moreBelow, measure }
}

function SidebarPanel({
  collapsed,
  closeButton,
  badges,
  previewRole,
}: {
  collapsed: boolean
  closeButton: ReactNode
  badges: NavBadges
  previewRole?: UserRole
}) {
  const { toggleSidebar, locale, setMobileNavOpen } = usePortal()
  const { session, features } = useAuth()
  const { navRef, onNavLinkMouseDown, rememberScroll } = usePreserveNavScroll()
  const vi = locale === 'vi'
  const role = previewRole ?? session?.role ?? UserRole.STORE_OWNER
  const groups = buildNav(role, features)
  const closeMobile = () => setMobileNavOpen(false)
  const { pathname } = useLocation()
  const openGroups = useOpenGroups(groups)
  const scrollRef = useRef<HTMLElement | null>(null)
  const { moreBelow, measure } = useMoreBelow(scrollRef)
  const setNav = useCallback(
    (el: HTMLElement | null) => {
      scrollRef.current = el
      navRef.current = el
    },
    [navRef],
  )

  // Mở trang từ link hoặc tải lại: mục đang chọn phải nằm trong tầm nhìn.
  useEffect(() => {
    scrollRef.current
      ?.querySelector<HTMLElement>('[aria-current="page"]')
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [pathname, collapsed])

  const link = (item: NavItem) => {
    const label = vi ? item.labelVi : item.labelEn
    const stage = stageOfPath(item.to)
    const Icon = item.icon
    const badge = badges[item.to]
    const count = badge?.count ?? 0
    const countText = badge && count > 0 ? `${count} ${vi ? badge.vi : badge.en}` : null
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
              ? 'bg-sidebar-selected font-semibold text-sidebar-selected-ink'
              : 'text-sidebar-item hover:bg-sidebar-hover hover:text-sidebar-ink',
          )
        }
      >
        {({ isActive }) => (
          <>
            {/* Mục đang chọn nền sáng: icon theo màu chữ, màu bước sẽ chìm. */}
            <Icon aria-hidden className={cn('size-5 shrink-0', !isActive && stage && STAGE_ICON[stage])} strokeWidth={1.75} />
            {collapsed ? null : <span className="min-w-0">{label}</span>}
            {count > 0 ? <NavCount count={count} collapsed={collapsed} /> : null}
          </>
        )}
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
          'flex shrink-0',
          // Mở rộng: tên hệ thống nằm trên một tờ nhãn.
          collapsed
            ? 'flex-col items-center gap-1.5 border-b border-sidebar-line py-2.5'
            : 'm-2 mb-1 h-14 items-center justify-between gap-2 rounded-xs border-[1.5px] border-frame bg-surface pr-1.5 pl-2.5',
        )}
      >
        <Link to="/" className={cn('flex min-w-0 items-center gap-2 rounded-md', focusRing)} aria-label="OptiPackAI — về trang chủ">
          <BrandMark className="size-8 shrink-0" />
          {collapsed ? null : (
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-base font-bold text-ink">OptiPackAI</span>
              <span className="block truncate text-xs text-ink-muted">
                {vi ? USER_ROLE_LABELS[role].vi : USER_ROLE_LABELS[role].en}
              </span>
            </span>
          )}
        </Link>
        {closeButton ?? (
          <Button
            variant="ghost"
            onClick={toggleSidebar}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Mở rộng sidebar' : 'Thu gọn sidebar'}
            className={cn('h-auto', iconButton, !collapsed && 'text-ink-muted hover:bg-surface-alt hover:text-ink')}
          >
            {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </Button>
        )}
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col">
        <nav
          ref={setNav}
          onScroll={measure}
          aria-label={vi ? 'Menu chính' : 'Main menu'}
          // Cuộn được nhưng ẩn thanh cuộn; không để trình duyệt tự kéo mục đang chọn lên đầu.
          className="flex min-h-0 flex-1 flex-col overflow-y-auto p-2 [overflow-anchor:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {groups.map((group, index) => {
            const text = group.label ? (vi ? group.label.vi : group.label.en) : null
            // Menu thu gọn chỉ còn icon: luôn hiện đủ, ngăn nhóm bằng một đường kẻ.
            const toggles = text !== null && !collapsed
            const open = openGroups.isOpen(group)
            const shown = !toggles || open
            const hidesActive = toggles && !open && containsPath(group, pathname)
            // Nhóm đóng vẫn phải cho thấy số việc cần xử lý nằm bên trong.
            const hiddenCount = shown ? 0 : group.items.reduce((sum, item) => sum + (badges[item.to]?.count ?? 0), 0)
            const GroupIcon = group.icon
            return (
              <div
                key={group.id}
                className={cn(
                  'flex shrink-0 flex-col gap-0.5',
                  index > 0 && (collapsed ? 'mt-1.5 border-t border-sidebar-line pt-1.5' : 'mt-0.5'),
                )}
              >
                {toggles ? (
                  <Button
                    variant="ghost"
                    onClick={(event) => {
                      const section = event.currentTarget.parentElement
                      openGroups.toggle(group)
                      // Nhóm ở cuối menu: cuộn tới để thấy các mục vừa mở.
                      if (!open) requestAnimationFrame(() => section?.scrollIntoView?.({ block: 'nearest' }))
                    }}
                    aria-expanded={open}
                    className={cn(
                      'h-auto min-h-9 w-full justify-start gap-2.5 px-2.5 py-1.5 text-sm font-medium text-sidebar-item hover:bg-sidebar-hover hover:text-sidebar-ink',
                      hidesActive && 'bg-sidebar-selected text-sidebar-selected-ink',
                      focusRing,
                    )}
                  >
                    {GroupIcon ? <GroupIcon aria-hidden className="size-5 shrink-0" strokeWidth={1.75} /> : null}
                    <span className="min-w-0 flex-1 truncate text-left">{text}</span>
                    {hiddenCount > 0 ? <NavCount count={hiddenCount} collapsed={false} /> : null}
                    <ChevronRight aria-hidden className={cn('size-4 shrink-0 transition-transform', open && 'rotate-90')} />
                  </Button>
                ) : null}
                {shown ? (
                  // Mục con thụt vào theo một đường dẫn.
                  <div className={cn('flex flex-col gap-0.5', toggles && 'ml-5 border-l border-sidebar-line pl-2')}>
                    {group.items.map((item) => (
                      <div key={item.to}>{link(item)}</div>
                    ))}
                  </div>
                ) : null}
              </div>
            )
          })}
          {/* Ký hiệu in trên thùng hàng; màn thấp thì nhường chỗ cho menu. */}
          {collapsed ? null : (
            <svg viewBox="-2 -2 158 50" aria-hidden className="mx-auto mt-auto hidden w-32 shrink-0 pt-6 pb-2 opacity-50 [@media(min-height:900px)]:block [&_g]:stroke-sidebar-muted">
              <HandlingMarks />
            </svg>
          )}
        </nav>
        {moreBelow ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 flex h-10 items-end justify-center bg-linear-to-t from-sidebar from-45% to-transparent text-sidebar-muted"
          >
            <ChevronRight className="size-4 rotate-90" />
          </div>
        ) : null}
      </div>

      {role === UserRole.STORE_OWNER && !collapsed ? (
        <div className="shrink-0 border-t border-sidebar-line p-2">
          <ConnectedPlatforms vi={vi} onNavigate={closeMobile} />
        </div>
      ) : null}
    </>
  )
}

/** `previewRole`: chỉ dùng ở trang mẫu /ui — hiện menu của vai trò đó, không gọi API đếm. */
export function Sidebar({ previewRole }: { previewRole?: UserRole } = {}) {
  const { sidebarCollapsed, mobileNavOpen, setMobileNavOpen } = usePortal()
  const { session, features } = useAuth()
  // Gọi ở đây để menu cố định và ngăn trượt dùng chung một lần lấy số.
  const hasItem = (path: string) =>
    previewRole === undefined && session !== null && buildNav(session.role, features).some((g) => g.items.some((i) => i.to === path))
  const shortageCount = useShortageCount(hasItem(ORDER_GROUPS_PATH) && !isOwnGroupsRole(session?.role))
  const incidentCount = useIncidentCount(hasItem(INCIDENTS_PATH))
  // Chỉ Admin và Chủ cửa hàng duyệt phiếu trả; kho / giao hàng thấy mục này nhưng không cần số.
  const returnsPath = session?.role === UserRole.ADMIN ? ADMIN_RETURNS_PATH : RETURNS_PATH
  const canApproveReturns = session?.role === UserRole.ADMIN || session?.role === UserRole.STORE_OWNER
  const returnWorkCount = useReturnWorkCount(canApproveReturns && hasItem(returnsPath))
  const badges: NavBadges = {}
  if (shortageCount) badges[ORDER_GROUPS_PATH] = { count: shortageCount, vi: 'nhóm thiếu hàng', en: 'groups short of stock' }
  if (incidentCount) badges[INCIDENTS_PATH] = { count: incidentCount, vi: 'sự cố chờ xử lý', en: 'open incidents' }
  if (returnWorkCount) badges[returnsPath] = { count: returnWorkCount, vi: 'việc hoàn hàng cần theo dõi', en: 'returns to follow up' }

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
          'carton-edge-right relative hidden bg-sidebar shrink-0 flex-col overflow-hidden pr-2 transition-[width] lg:flex',
          sidebarCollapsed ? 'w-[72px]' : 'w-60',
        )}
      >
        <SidebarPanel
          collapsed={sidebarCollapsed}
          closeButton={null}
          badges={badges}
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
            className="fixed inset-y-0 left-0 z-50 carton-edge-right flex w-60 bg-sidebar flex-col pr-2 shadow-lg lg:hidden"
          >
            <DialogPrimitive.Title className="sr-only">Menu</DialogPrimitive.Title>
            <SidebarPanel
              collapsed={false}
              badges={badges}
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
