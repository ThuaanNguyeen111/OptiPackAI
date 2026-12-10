import { cn } from '../../lib/cn'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCheck,
  Clock,
  Menu,
  Package,
  Zap,
} from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { isEmbedMode, sendToApp } from '../../lib/embed-session'
import { useAuth } from '../../context/use-auth'
import { AccountMenu } from '../layout/AccountMenu'
import { usePortal } from '../../context/use-portal'
import { useNotifications } from '../../hooks/useNotifications'
import { resolveNotificationPath } from '../../lib/notification-nav'
import { UserRole } from '../../types/auth'
import {
  formatNotificationTimeAgo,
  NOTIFICATION_TYPE_LABELS,
  type AppNotification,
  type NotificationType,
} from '../../types/notifications'
import { Button } from '../ui/Button'

type PortalTopBarProps = {
  breadcrumbs: Array<{ label: string; to?: string }>
  warehouseControl?: ReactNode
}

type NotifTab = 'all' | 'critical' | 'ops'

/** Chữ OptiPackAI đầu dòng luôn về trang Home, không phụ thuộc từng trang truyền gì. */
function crumbTarget(crumb: { label: string; to?: string }): string | undefined {
  return crumb.label === 'OptiPackAI' ? '/' : crumb.to
}

function typeLabel(type: string, vi: boolean): string {
  const known = NOTIFICATION_TYPE_LABELS[type as NotificationType]
  if (known) return vi ? known.vi : known.en
  return type
}

function isCriticalTab(n: AppNotification): boolean {
  return (
    n.severity === 'critical' ||
    n.type === 'cancel_confirmation_required' ||
    n.type === 'marketplace_confirm_required' ||
    n.type === 'sla_breach' ||
    n.type === 'missing_item'
  )
}

function isOpsTab(n: AppNotification): boolean {
  return (
    n.type === 'sla_warning' ||
    n.type === 'pending_approval' ||
    n.type === 'abnormal_package' ||
    n.type === 'packaging_rejected' ||
    n.type === 'sync_failed' ||
    n.type === 'connection_lost'
  )
}

function NotifIcon({ type }: { type: string }) {
  if (type === 'cancel_confirmation_required') {
    return <AlertTriangle className="h-3.5 w-3.5" />
  }
  if (type === 'sla_warning' || type === 'sla_breach') {
    return <Zap className="h-3.5 w-3.5 fill-warning" />
  }
  if (
    type === 'pending_approval' ||
    type === 'abnormal_package' ||
    type === 'packaging_rejected'
  ) {
    return <Package className="h-3.5 w-3.5" />
  }
  return <Bell className="h-3.5 w-3.5" />
}

export function PortalTopBar({ breadcrumbs, warehouseControl }: PortalTopBarProps) {
  const { setMobileNavOpen, locale } = usePortal()
  const { session } = useAuth()
  const navigate = useNavigate()
  const vi = locale === 'vi'

  // Chuông API cho mọi role đã login (Owner/staff nhận BE mới).
  // Không đụng luồng Admin OAuth / marketplace connect.
  // Trong app: chuông, menu, tài khoản là của app — không tải thông báo lần nữa.
  const embedded = isEmbedMode()
  const notifEnabled = Boolean(session) && !embedded
  const {
    items,
    unreadCount,
    loading,
    error,
    refreshList,
    markRead,
    markAllRead,
  } = useNotifications(notifEnabled)

  const [notifOpen, setNotifOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<NotifTab>('all')
  const notifRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!notifOpen) return
    void refreshList()
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false)
      }
    }
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotifOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [notifOpen, refreshList])

  const filteredNotifs = useMemo(() => {
    if (activeTab === 'critical') return items.filter(isCriticalTab)
    if (activeTab === 'ops') return items.filter(isOpsTab)
    return items
  }, [activeTab, items])

  const criticalCount = items.filter(isCriticalTab).length
  const opsCount = items.filter(isOpsTab).length

  const handleOpenNotification = (notif: AppNotification) => {
    void markRead(notif.id)
    setNotifOpen(false)
    navigate(resolveNotificationPath(notif, session?.role))
  }

  const subtitle =
    session?.role === UserRole.STORE_OWNER
      ? vi
        ? 'Hủy cần xác nhận · đồng bộ sàn · thiếu hàng'
        : 'Cancel confirm · sync · missing stock'
      : vi
        ? 'SLA · duyệt đóng gói · cảnh báo kho'
        : 'SLA · packing approval · warehouse alerts'

  const pageTitle = breadcrumbs[breadcrumbs.length - 1]?.label
  useEffect(() => {
    if (embedded && pageTitle) sendToApp({ type: 'optipack:title', title: pageTitle })
  }, [embedded, pageTitle])

  // Trong app chỉ còn ô chọn kho (nếu trang có); tên trang hiện ở thanh tiêu đề của app.
  if (embedded) {
    return warehouseControl ? (
      <div className="shrink-0 border-b border-frame bg-topbar px-3 py-2">{warehouseControl}</div>
    ) : null
  }

  return (
    <header className="relative flex h-14 shrink-0 items-center gap-3 border-b border-frame bg-topbar portal-gutter">
      <Button
        variant="secondary"
        iconOnly
        onClick={() => setMobileNavOpen(true)}
        aria-label="Mở menu"
        className="shrink-0 text-ink-subtle lg:hidden"
      >
        <Menu className="size-4" />
      </Button>

      <nav className="hidden min-w-0 items-center gap-1.5 text-sm sm:flex">
        {breadcrumbs.map((crumb, i) => (
          <span key={crumb.label} className="flex min-w-0 items-center gap-1.5">
            {i > 0 ? <span className="text-ink-tertiary">/</span> : null}
            {crumbTarget(crumb) ? (
              <Link to={crumbTarget(crumb) ?? '/'} className="truncate text-ink-subtle hover:text-ink">
                {crumb.label}
              </Link>
            ) : (
              <span className="truncate font-medium text-ink">{crumb.label}</span>
            )}
          </span>
        ))}
      </nav>

      <div className="ml-auto flex min-w-0 items-center justify-end gap-2">
        {warehouseControl ? (
          <div className="min-w-0 max-w-72 flex-1 sm:w-64">{warehouseControl}</div>
        ) : null}
        <div className="relative" ref={notifRef}>
          <Button
            variant="ghost"
            onClick={() => setNotifOpen((v) => !v)}
            aria-label="Thông báo"
            aria-expanded={notifOpen}
            title={vi ? 'Thông báo' : 'Notifications'}
            className={cn('h-auto', `relative flex size-9 cursor-pointer items-center justify-center rounded-md border transition-colors focus-visible:outline-2 focus-visible:outline-focus ${
              notifOpen
                ? 'border-primary bg-primary-soft text-primary'
                : 'border-frame bg-surface text-ink hover:bg-surface-alt'
            }`)}
          >
            <Bell className="h-4 w-4" strokeWidth={1.75} />
            {unreadCount > 0 ? (
              <span className="absolute -top-1 -right-1 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-danger px-1 text-xs font-semibold text-on-danger ring-2 ring-surface">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            ) : null}
          </Button>

          {notifOpen ? (
            <div className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-lg border border-line bg-surface shadow-lg sm:w-96">
              <div className="border-b border-line bg-surface-alt p-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="flex size-7 items-center justify-center rounded-md bg-primary-soft text-primary">
                      <Bell className="h-4 w-4" />
                    </span>
                    <div>
                      <h3 className="text-sm font-semibold text-ink">
                        {vi ? 'Thông báo' : 'Notifications'}
                      </h3>
                      <p className="text-xs text-ink-subtle">
                        {subtitle}
                      </p>
                    </div>
                  </div>
                  {unreadCount > 0 ? (
                    <Button
                      variant="link"
                      size="sm"
                      onClick={() => {
                        void markAllRead()
                      }}
                      className="text-xs"
                    >
                      <CheckCheck className="h-3 w-3" />
                      {vi ? 'Đọc tất cả' : 'Mark all'}
                    </Button>
                  ) : null}
                </div>

                <div className="mt-2.5 flex items-center gap-1 rounded-md bg-surface-3 p-1 text-xs font-medium">
                  {(
                    [
                      ['all', vi ? `Tất cả (${items.length})` : `All (${items.length})`],
                      [
                        'critical',
                        vi
                          ? `Khẩn (${criticalCount})`
                          : `Urgent (${criticalCount})`,
                      ],
                      [
                        'ops',
                        vi ? `Vận hành (${opsCount})` : `Ops (${opsCount})`,
                      ],
                    ] as const
                  ).map(([key, label]) => (
                    <Button
                      variant={activeTab === key ? 'primary' : 'ghost'}
                      size="sm"
                      key={key}
                      onClick={() => setActiveTab(key)}
                      className="flex-1 text-xs"
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="max-h-[340px] divide-y divide-line overflow-y-auto">
                {loading && items.length === 0 ? (
                  <div className="p-8 text-center text-sm text-ink-subtle">
                    {vi ? 'Đang tải…' : 'Loading…'}
                  </div>
                ) : error && items.length === 0 ? (
                  <div className="p-8 text-center text-sm text-danger">
                    {error}
                  </div>
                ) : filteredNotifs.length > 0 ? (
                  filteredNotifs.map((n) => {
                    const urgent = isCriticalTab(n)
                    return (
                      <div
                        key={n.id}
                        onClick={() => handleOpenNotification(n)}
                        className={`cursor-pointer p-3 transition-colors hover:bg-surface-alt ${
                          !n.isRead
                            ? urgent
                              ? 'bg-danger-soft/50'
                              : 'bg-warning-soft/50'
                            : ''
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <span
                            className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                              urgent
                                ? 'bg-danger-soft text-danger'
                                : 'bg-warning-soft text-warning'
                            }`}
                          >
                            <NotifIcon type={n.type} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1">
                              <span
                                className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-semibold ${
                                  urgent
                                    ? 'bg-danger-soft text-danger'
                                    : 'bg-warning-soft text-warning'
                                }`}
                              >
                                {typeLabel(n.type, vi).toUpperCase()}
                              </span>
                              <span className="text-xs text-ink-subtle">
                                {formatNotificationTimeAgo(n.createdAt, locale)}
                              </span>
                            </div>
                            <p className="mt-1 line-clamp-2 text-sm font-medium leading-snug text-ink">
                              {n.title || n.message}
                            </p>
                            {n.message && n.title ? (
                              <p className="mt-0.5 line-clamp-2 text-xs text-ink-muted">
                                {n.message}
                              </p>
                            ) : null}
                            <div className="mt-1.5 flex items-center justify-between text-xs">
                              <span className="flex items-center gap-1 font-medium text-ink-subtle">
                                <Clock className="h-3 w-3" />
                                {n.severity}
                              </span>
                              <span className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline">
                                {vi ? 'Xem' : 'Open'}
                                <ArrowRight className="h-2.5 w-2.5" />
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )
                  })
                ) : (
                  <div className="p-8 text-center text-sm text-ink-subtle">
                    {vi
                      ? 'Không có thông báo nào trong mục này.'
                      : 'No notifications in this tab.'}
                  </div>
                )}
              </div>

              <div className="border-t border-line bg-surface-alt p-2 text-center text-xs text-ink-subtle">
                {vi
                  ? 'Tự làm mới mỗi 45 giây · đánh dấu đã đọc khi mở.'
                  : 'Refreshes every 45s · marks read on open.'}
              </div>
            </div>
          ) : null}
        </div>
        <AccountMenu />
      </div>
    </header>
  )
}
