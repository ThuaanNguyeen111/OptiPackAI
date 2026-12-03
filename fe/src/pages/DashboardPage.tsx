import { LoadingSkeleton } from '../components/ui/Spinner'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Boxes,
  Inbox,
  PackageCheck,
  Send,
  CheckCircle2,
  ClipboardList,
  Clock,
  Truck,
  Undo2,
  Warehouse,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import {
  getDashboardSummary,
  type DashboardActionQueue,
  type DashboardPlatform,
  type DashboardSummary,
} from '../api/dashboard.api'
import { getPackingReport } from '../api/packing-plan.api'
import { PackingReportTab } from '../components/dashboard/PackingReportTab'
import { OrderChart } from '../components/dashboard/OrderChart'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { PageHeader } from '../components/ui/PageHeader'
import { useAuth } from '../context/use-auth'
import { usePortal } from '../context/use-portal'
import { formatApiError } from '../lib/api'
import { canAccessPath } from '../lib/rbac'
import { STAGE_COLOR, type FulfillmentStage } from '../lib/stage-colors'
import type { PackingReport } from '../types/packing-plan'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/Tabs'
import { Button } from '../components/ui/Button'
import { Select } from '../components/ui/Select'
import { Input } from '../components/ui/Input'
import { UserRole } from '../types/auth'

type Preset = 'today' | '7' | '30' | 'custom'
type AlertTone = 'danger' | 'warning'

const VN_OFFSET_MS = 7 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

type QueueItem = {
  key: keyof DashboardActionQueue
  vi: string
  en: string
  to: string
}

const ALERT_ITEMS: (QueueItem & { tone: AlertTone; icon: LucideIcon })[] = [
  { key: 'expressOverdue', vi: 'Hỏa tốc quá hạn', en: 'Express overdue', to: '/app/order-groups?express=1', tone: 'danger', icon: Zap },
  { key: 'deliveryFailed', vi: 'Giao thất bại', en: 'Delivery failed', to: '/app/shipping', tone: 'danger', icon: Truck },
  { key: 'carrierBookingErrors', vi: 'Lỗi đặt vận đơn', en: 'Booking errors', to: '/app/shipping', tone: 'danger', icon: AlertTriangle },
  { key: 'marketplaceWritebackFailed', vi: 'Ghi ngược sàn lỗi', en: 'Write-back failed', to: '/app/orders', tone: 'danger', icon: AlertTriangle },
  { key: 'expressDueSoon', vi: 'Hỏa tốc sắp hạn', en: 'Express due soon', to: '/app/order-groups?express=1', tone: 'warning', icon: Clock },
  { key: 'partialNeedsReview', vi: 'Thiếu hàng cần duyệt', en: 'Partial review', to: '/app/order-groups?status=partial_needs_review', tone: 'warning', icon: AlertTriangle },
  { key: 'plansWithHeldParcels', vi: 'Kiện lệch cân', en: 'Held parcels', to: '/app/packing', tone: 'warning', icon: Boxes },
  { key: 'stockShortageGroups', vi: 'Nhóm thiếu tồn', en: 'Stock shortage', to: '/app/order-groups?shortage=1', tone: 'warning', icon: Warehouse },
]

const STAGE_GROUPS: {
  stage: FulfillmentStage
  vi: string
  en: string
  icon: LucideIcon
  items: QueueItem[]
}[] = [
  {
    stage: 'pick',
    vi: 'Lấy hàng',
    en: 'Picking',
    icon: ClipboardList,
    items: [
      { key: 'awaitingPick', vi: 'Chờ lấy hàng', en: 'Awaiting pick', to: '/app/order-groups?status=awaiting_packaging' },
      { key: 'picking', vi: 'Đang lấy hàng', en: 'In progress', to: '/app/order-groups?status=picking' },
    ],
  },
  {
    stage: 'pack',
    vi: 'Đóng gói',
    en: 'Packing',
    icon: Boxes,
    items: [
      { key: 'plansAwaitingApproval', vi: 'Kế hoạch chờ duyệt', en: 'Plans to approve', to: '/app/packing' },
      { key: 'plansAwaitingPacking', vi: 'Chờ đóng gói', en: 'Awaiting pack', to: '/app/packing' },
    ],
  },
  {
    stage: 'ship',
    vi: 'Giao hàng',
    en: 'Shipping',
    icon: Truck,
    items: [
      { key: 'readyToShip', vi: 'Chờ giao', en: 'Ready to ship', to: '/app/shipping' },
      { key: 'shipmentsInFlight', vi: 'Đang giao', en: 'In transit', to: '/app/shipping' },
    ],
  },
  {
    stage: 'return',
    vi: 'Hoàn và hủy',
    en: 'Returns and cancels',
    icon: Undo2,
    items: [
      { key: 'returningToWarehouse', vi: 'Đang hoàn kho', en: 'Returning', to: '/app/shipping' },
      { key: 'ordersAwaitingCancelConfirm', vi: 'Chờ xác nhận hủy', en: 'Cancel confirm', to: '/app/orders' },
      { key: 'returnsToReview', vi: 'Phiếu trả chờ duyệt', en: 'Returns to review', to: '/app/returns' },
      { key: 'returnsToReceive', vi: 'Phiếu chờ nhận', en: 'Returns to receive', to: '/app/returns' },
      { key: 'returnsToInspect', vi: 'Phiếu chờ kiểm', en: 'Returns to inspect', to: '/app/returns' },
    ],
  },
]

const RETURN_TYPE_LABELS: Record<string, { vi: string; en: string }> = {
  return_refund: { vi: 'Trả hàng hoàn tiền', en: 'Return & refund' },
  refund_only: { vi: 'Chỉ hoàn tiền', en: 'Refund only' },
  exchange: { vi: 'Đổi hàng', en: 'Exchange' },
}

function vnTodayKey(now = new Date()): string {
  return new Date(now.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10)
}

function addCalendarDays(dateKey: string, days: number): string {
  return new Date(Date.parse(`${dateKey}T00:00:00.000Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10)
}

function rangeFor(
  preset: Preset,
  customFrom: string,
  customTo: string,
  now = new Date(),
): { from: string; to: string } | null {
  if (preset === 'today') {
    const key = vnTodayKey(now)
    return {
      from: new Date(`${key}T00:00:00.000+07:00`).toISOString(),
      to: now.toISOString(),
    }
  }
  if (preset === '7' || preset === '30') {
    const days = preset === '7' ? 7 : 30
    return {
      from: new Date(now.getTime() - days * DAY_MS).toISOString(),
      to: now.toISOString(),
    }
  }
  if (!customFrom || !customTo || customFrom > customTo) return null
  const from = new Date(`${customFrom}T00:00:00.000+07:00`)
  const to = new Date(`${addCalendarDays(customTo, 1)}T00:00:00.000+07:00`)
  if (to.getTime() - from.getTime() > 366 * DAY_MS) return null
  return { from: from.toISOString(), to: to.toISOString() }
}

function formatPct(rate: number | null): string {
  if (rate === null) return '—'
  return `${(rate * 100).toFixed(1)}%`
}

function formatDate(iso: string, vi: boolean): string {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return '—'
  return new Intl.DateTimeFormat(vi ? 'vi-VN' : 'en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
  }).format(at)
}

function formatTime(iso: string, vi: boolean): string {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return '—'
  return new Intl.DateTimeFormat(vi ? 'vi-VN' : 'en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
  }).format(at)
}

function platformLabel(platform: string): string {
  if (platform === 'lazada') return 'Lazada'
  if (platform === 'aurelle') return 'AURELLE'
  if (platform === 'chophien') return 'Chợ Phiên'
  return platform
}

function Metric({
  label,
  value,
  hint,
  change,
  icon: Icon,
  tone,
  hero = false,
}: {
  label: string
  value: string
  hint?: ReactNode
  change?: number | null
  icon: LucideIcon
  tone?: string
  hero?: boolean
}) {
  const up = change !== undefined && change !== null && change >= 0
  return (
    <div
      className={`dash-metric ${hero ? 'dash-metric-hero' : ''}`}
      style={tone ? ({ '--tone': tone } as React.CSSProperties) : undefined}
    >
      <div className="dash-metric-top">
        <span>{label}</span>
        <span className="dash-metric-icon">
          <Icon className="h-4 w-4" strokeWidth={2} aria-hidden />
        </span>
      </div>
      <p className="dash-metric-value">{value}</p>
      {change !== undefined && change !== null ? (
        <p className="dash-metric-change" data-up={up}>
          {up ? <ArrowUp className="h-3 w-3" aria-hidden /> : <ArrowDown className="h-3 w-3" aria-hidden />}
          {(change * 100).toFixed(1)}%
        </p>
      ) : null}
      {hint ? <p className="dash-metric-hint">{hint}</p> : null}
    </div>
  )
}

/**
 * Tổng quan và Báo cáo đóng gói chung một trang (`?tab=report`), dùng chung khoảng ngày.
 * `reportOnly`: tài khoản được cấp Báo cáo nhưng không được cấp Tổng quan.
 */
export function DashboardPage({ reportOnly = false }: { reportOnly?: boolean } = {}) {
  const navigate = useNavigate()
  const { locale } = usePortal()
  const vi = locale === 'vi'
  const { session, features } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const canReport = canAccessPath(session?.role ?? UserRole.STORE_OWNER, '/app/analytics', features)
  const onReport = reportOnly || (canReport && searchParams.get('tab') === 'report')
  const today = vnTodayKey()

  const [preset, setPreset] = useState<Preset>('30')
  const [customFrom, setCustomFrom] = useState(addCalendarDays(today, -29))
  const [customTo, setCustomTo] = useState(today)
  const [platform, setPlatform] = useState<DashboardPlatform | ''>('')
  const [summary, setSummary] = useState<DashboardSummary | null>(null)
  const [packReport, setPackReport] = useState<PackingReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const range = useMemo(
    () => rangeFor(preset, customFrom, customTo),
    [preset, customFrom, customTo],
  )
  const rangeError =
    preset === 'custom' && range === null
      ? vi
        ? 'Chọn ngày bắt đầu trước ngày kết thúc, trong vòng 366 ngày.'
        : 'Start must be before end, within 366 days.'
      : null

  useEffect(() => {
    if (!range) return
    const timer = window.setTimeout(() => {
      setLoading(true)
      setError(null)
      const request = onReport
        ? getPackingReport({ from: range.from, to: range.to }).then(setPackReport)
        : Promise.all([
            getDashboardSummary({ from: range.from, to: range.to, platform }),
            getPackingReport({ from: range.from, to: range.to }),
          ]).then(([nextSummary, report]) => {
            setSummary(nextSummary)
            setPackReport(report)
          })
      void request
        .catch((err: unknown) => setError(formatApiError(err)))
        .finally(() => setLoading(false))
    }, 0)
    return () => window.clearTimeout(timer)
  }, [range, platform, onReport])

  const sales = summary?.sales
  const openAlerts = summary
    ? ALERT_ITEMS.map((item) => ({ item, count: summary.actionQueue[item.key] })).filter(
        (row) => row.count > 0,
      )
    : []
  const maxPlatformOrders = Math.max(1, ...(sales?.byPlatform.map((row) => row.ordersReceived) ?? [1]))
  const deliveredBefore = sales?.previous.ordersDelivered ?? 0
  const deliveredChange =
    sales && deliveredBefore > 0 ? (sales.current.ordersDelivered - deliveredBefore) / deliveredBefore : null
  // Báo cáo đóng gói không lọc theo sàn: khi đang lọc sàn thì không ghép số của nó vào.
  const packing = platform === '' ? packReport : null
  const issueTotal = packing ? packing.issues.damaged + packing.issues.missing + packing.issues.wrongItem : null

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-transparent">
      <PortalTopBar
        breadcrumbs={[
          { label: 'OptiPackAI', to: '/app' },
          { label: reportOnly ? (vi ? 'Báo cáo' : 'Reports') : vi ? 'Tổng quan' : 'Dashboard Overview' },
        ]}
      />

      <main className="flex-1 overflow-y-auto portal-gutter py-6">
        <div className="mx-auto max-w-7xl space-y-6">
          <section>
            <PageHeader
              className="items-end"
              eyebrow={new Intl.DateTimeFormat(vi ? 'vi-VN' : 'en-GB', {
                    timeZone: 'Asia/Ho_Chi_Minh',
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                  }).format(new Date())}
              title={reportOnly ? (vi ? 'Báo cáo đóng gói' : 'Packing report') : vi ? 'Tổng quan cửa hàng' : 'Store overview'}
              actions={
              <div className="dash-controls">
                <div className="dash-segment" role="group" aria-label={vi ? 'Khoảng thời gian' : 'Date range'}>
                  {(
                    [
                      ['today', vi ? 'Hôm nay' : 'Today'],
                      ['7', vi ? '7 ngày' : '7 days'],
                      ['30', vi ? '30 ngày' : '30 days'],
                      ['custom', vi ? 'Tuỳ chọn' : 'Custom'],
                    ] as const
                  ).map(([id, label]) => (
                    <Button variant="ghost" key={id} aria-pressed={preset === id} onClick={() => setPreset(id)} className={preset === id ? 'is-active' : ''}>
                      {label}
                    </Button>
                  ))}
                </div>
                {preset === 'custom' ? (
                  // Một cụm "từ – đến" gọn trên cùng hàng; ô ngày phải có bề rộng cố định, nếu không sẽ chiếm cả dòng.
                  <div role="group" aria-label={vi ? 'Khoảng ngày tuỳ chọn' : 'Custom range'} className="flex items-center gap-1.5">
                    <Input
                      type="date"
                      aria-label={vi ? 'Từ ngày' : 'From'}
                      value={customFrom}
                      max={customTo || today}
                      onChange={(event) => setCustomFrom(event.target.value)}
                      className="dash-field w-40"
                    />
                    <span aria-hidden className="text-sm text-ink-muted">–</span>
                    <Input
                      type="date"
                      aria-label={vi ? 'Đến ngày' : 'To'}
                      value={customTo}
                      min={customFrom || undefined}
                      max={today}
                      onChange={(event) => setCustomTo(event.target.value)}
                      className="dash-field w-40"
                    />
                  </div>
                ) : null}
                {onReport ? null : <Select
                  value={String(platform)}
                  onChange={(next) => setPlatform(next as DashboardPlatform | '')}
                  aria-label={vi ? 'Sàn' : 'Platform'}
                  wrapperClassName="w-auto"
                  className="dash-field w-auto min-w-40"
                  options={[
                    { value: '', label: vi ? 'Tất cả sàn' : 'All platforms' },
                    { value: 'lazada', label: 'Lazada' },
                    { value: 'aurelle', label: 'AURELLE' },
                    { value: 'chophien', label: 'Chợ Phiên' },
                  ]}
                />}
              </div>
              }
            />
            {canReport && !reportOnly ? (
              <Tabs
                className="mt-4"
                value={onReport ? 'report' : 'overview'}
                onValueChange={(value) => setSearchParams(value === 'report' ? { tab: 'report' } : {}, { replace: true })}
              >
                <TabsList aria-label={vi ? 'Nội dung trang' : 'Page sections'}>
                  <TabsTrigger value="overview">{vi ? 'Tổng quan' : 'Overview'}</TabsTrigger>
                  <TabsTrigger value="report">{vi ? 'Báo cáo đóng gói' : 'Packing report'}</TabsTrigger>
                </TabsList>
              </Tabs>
            ) : null}
            {summary && !onReport ? (
              <p className="dash-note mt-2">
                {vi ? 'So với ' : 'Compared to '}
                {formatDate(summary.range.previousFrom, vi)} – {formatDate(summary.range.previousTo, vi)}
                {vi ? ' · Cập nhật lúc ' : ' · Updated at '}
                {formatTime(summary.range.generatedAt, vi)}
              </p>
            ) : null}
          </section>

          {rangeError ? <p className="text-xs text-danger">{rangeError}</p> : null}
          {error ? <p className="text-xs text-danger">{error}</p> : null}
          {loading && !(onReport ? packReport : summary) ? (
            <LoadingSkeleton label={vi ? 'Đang tải số liệu…' : 'Loading…'} rows={6} />
          ) : null}

          {onReport && range ? <PackingReportTab vi={vi} from={range.from} to={range.to} report={packReport} /> : null}

          {summary && !onReport ? (
            <>
              <section>
                <h2 className="dash-section-title">
                  {vi ? 'Cần xử lý ngay' : 'Needs attention'}
                  <small>{vi ? 'Số hiện tại, không theo khoảng ngày' : 'Live count, ignores the date range'}</small>
                </h2>
                {openAlerts.length === 0 ? (
                  <p className="dash-clear">
                    <CheckCircle2 className="h-4 w-4" aria-hidden />
                    {vi ? 'Không có việc gấp.' : 'Nothing urgent.'}
                  </p>
                ) : (
                  <div className="dash-alerts">
                    {openAlerts.map(({ item, count }) => {
                      const Icon = item.icon
                      return (
                        <Button
                          variant="ghost"
                          key={item.key}
                          data-tone={item.tone}
                          onClick={() => navigate(item.to)}
                          className="h-auto dash-alert"
                        >
                          <Icon className="dash-alert-icon h-5 w-5" strokeWidth={2} aria-hidden />
                          <span className="dash-alert-label">{vi ? item.vi : item.en}</span>
                          <span className="dash-alert-count">{count}</span>
                        </Button>
                      )
                    })}
                  </div>
                )}
              </section>

              <section>
                <h2 className="dash-section-title">{vi ? 'Việc theo bước' : 'Work by stage'}</h2>
                <div className="dash-stages">
                  {STAGE_GROUPS.map((group) => {
                    const Icon = group.icon
                    const rows = group.items
                      .map((item) => ({ item, count: summary.actionQueue[item.key] }))
                      .filter((row) => row.count > 0)
                    const total = rows.reduce((sum, row) => sum + row.count, 0)
                    return (
                      <div key={group.stage} className="dash-stage" data-stage={group.stage}>
                        <div className="dash-stage-head">
                          <span className="dash-stage-icon">
                            <Icon className="h-5 w-5" strokeWidth={2} aria-hidden />
                          </span>
                          <span className="dash-stage-name">{vi ? group.vi : group.en}</span>
                          <span className="dash-stage-total">{total}</span>
                        </div>
                        {rows.length === 0 ? (
                          <p className="dash-stage-idle">{vi ? 'Không có việc.' : 'Nothing waiting.'}</p>
                        ) : (
                          <ul className="dash-stage-rows">
                            {rows.map(({ item, count }) => (
                              <li key={item.key}>
                                <Button variant="ghost" onClick={() => navigate(item.to)}>
                                  <span>{vi ? item.vi : item.en}</span>
                                  <b>{count}</b>
                                </Button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )
                  })}
                </div>
              </section>

              <section>
                <h2 className="dash-section-title">
                  {vi ? 'Hàng hóa trong kỳ' : 'Goods in range'}
                  <small>{vi ? 'Đếm theo đơn, theo khoảng ngày đã chọn' : 'Counted in orders, for the selected range'}</small>
                </h2>
                <div className="dash-metrics">
                  <Metric
                    icon={Inbox}
                    tone={STAGE_COLOR.pick}
                    label={vi ? 'Đơn nhận' : 'Orders received'}
                    value={String(sales?.current.ordersReceived ?? 0)}
                    change={sales?.change.ordersReceived}
                    hint={
                      vi
                        ? `${sales?.current.ordersCanceled ?? 0} đơn hủy (${formatPct(sales?.current.cancelRate ?? null)})`
                        : `${sales?.current.ordersCanceled ?? 0} canceled (${formatPct(sales?.current.cancelRate ?? null)})`
                    }
                  />
                  <Metric
                    hero
                    icon={PackageCheck}
                    label={vi ? 'Đơn đã đóng gói' : 'Orders packed'}
                    value={String(summary.costs.ordersPacked)}
                    hint={
                      packing
                        ? vi
                          ? `${packing.parcels} kiện · ${packing.groups} nhóm đơn`
                          : `${packing.parcels} parcels · ${packing.groups} groups`
                        : vi
                          ? 'Số kiện chỉ xem được khi chọn tất cả sàn'
                          : 'Parcel count needs all platforms'
                    }
                  />
                  <Metric
                    icon={Send}
                    tone={STAGE_COLOR.ship}
                    label={vi ? 'Đơn đã gửi đi' : 'Orders shipped'}
                    value={String(summary.costs.ordersShipped)}
                    hint={`${summary.delivery.shipmentsCreated} ${vi ? 'vận đơn' : 'shipments'}`}
                  />
                  <Metric
                    icon={CheckCircle2}
                    tone="var(--status-good)"
                    label={vi ? 'Đơn đã giao' : 'Orders delivered'}
                    value={String(sales?.current.ordersDelivered ?? 0)}
                    change={deliveredChange}
                    hint={`${summary.delivery.shipmentsDelivered} ${vi ? 'vận đơn giao thành công' : 'shipments delivered'}`}
                  />
                </div>
              </section>

              <section className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                <div className="dash-card lg:col-span-2">
                  <h3 className="dash-card-title">{vi ? 'Đơn theo ngày' : 'Orders by day'}</h3>
                  <OrderChart days={sales?.daily ?? []} vi={vi} />
                </div>
                <div className="dash-card">
                  <h3 className="dash-card-title">{vi ? 'Đơn theo sàn' : 'Orders by platform'}</h3>
                  {sales && sales.byPlatform.length === 0 ? (
                    <p className="dash-empty mt-3">{vi ? 'Chưa có đơn trong kỳ.' : 'No orders in range.'}</p>
                  ) : (
                    <div className="mt-4">
                      {sales?.byPlatform.map((row) => (
                        <div key={row.platform} className="dash-platform">
                          <div className="dash-platform-row">
                            <span>{platformLabel(row.platform)}</span>
                            <b>
                              {row.ordersReceived} {vi ? 'đơn' : 'orders'}
                            </b>
                          </div>
                          <div className="dash-platform-track">
                            <span style={{ width: `${(row.ordersReceived / maxPlatformOrders) * 100}%` }} />
                          </div>
                          <p className="dash-metric-hint">
                            {vi ? 'Đã giao' : 'Delivered'} {row.ordersDelivered} · {vi ? 'hủy' : 'canceled'} {row.ordersCanceled}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>

              <section className="dash-metrics">
                <Metric
                  icon={Zap}
                  tone="var(--status-warning)"
                  label={vi ? 'Hỏa tốc đúng hẹn' : 'Express on time'}
                  value={formatPct(summary.express.onTimeRate)}
                  hint={
                    summary.express.total === 0
                      ? vi
                        ? 'Chưa có đơn hỏa tốc trong kỳ'
                        : 'No express orders in range'
                      : vi
                        ? `${summary.express.onTime} đúng · ${summary.express.late} trễ · ${summary.express.pending} chưa tới hạn`
                        : `${summary.express.onTime} on time · ${summary.express.late} late · ${summary.express.pending} pending`
                  }
                />
                <Metric
                  icon={Truck}
                  tone={STAGE_COLOR.ship}
                  label={vi ? 'Giao lần đầu thành công' : 'First attempt'}
                  value={formatPct(summary.delivery.firstAttemptSuccessRate)}
                  hint={
                    summary.delivery.avgDeliveryHours === null
                      ? `${summary.delivery.shipmentsDelivered}/${summary.delivery.shipmentsCreated}`
                      : vi
                        ? `Giao trung bình ${summary.delivery.avgDeliveryHours} giờ`
                        : `Avg ${summary.delivery.avgDeliveryHours}h to deliver`
                  }
                />
                <Metric
                  icon={Undo2}
                  tone={STAGE_COLOR.return}
                  label={vi ? 'Vận đơn hoàn về kho' : 'Returned to warehouse'}
                  value={String(summary.delivery.returnedToWarehouse)}
                />
                <Metric
                  icon={AlertTriangle}
                  tone="var(--status-warning)"
                  label={vi ? 'Sự cố hàng khi đóng gói' : 'Packing issues'}
                  value={issueTotal === null ? '—' : String(issueTotal)}
                  hint={
                    packing
                      ? vi
                        ? `${packing.issues.damaged} hỏng · ${packing.issues.missing} thiếu · ${packing.issues.wrongItem} sai hàng`
                        : `${packing.issues.damaged} damaged · ${packing.issues.missing} missing · ${packing.issues.wrongItem} wrong`
                      : vi
                        ? 'Chỉ xem được khi chọn tất cả sàn'
                        : 'Needs all platforms'
                  }
                />
              </section>

              <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <div className="dash-card">
                  <h3 className="dash-card-title">
                    <Undo2 className="h-4 w-4" style={{ color: STAGE_COLOR.return }} aria-hidden />
                    {vi ? 'Trả hàng' : 'Returns'}
                    <Button variant="ghost" onClick={() => navigate('/app/returns')} className="h-auto dash-link">
                      {vi ? 'Mở phiếu →' : 'Open →'}
                    </Button>
                  </h3>
                  <p className="dash-metric-value">{summary.returns.customerRequests}</p>
                  <p className="dash-metric-hint">
                    {vi ? 'Tỷ lệ trả ' : 'Return rate '}
                    {formatPct(summary.returns.returnRate)}
                  </p>
                  <ul className="mt-3 space-y-1 text-sm">
                    {summary.returns.byType.length === 0 ? (
                      <li className="dash-empty">{vi ? 'Không có phiếu trong kỳ.' : 'No requests in range.'}</li>
                    ) : (
                      summary.returns.byType.map((row) => (
                        <li key={row.type} className="dash-platform-row">
                          <span>{RETURN_TYPE_LABELS[row.type]?.[vi ? 'vi' : 'en'] ?? row.type}</span>
                          <b>{row.count}</b>
                        </li>
                      ))
                    )}
                  </ul>
                </div>
                <div className="dash-card">
                  <h3 className="dash-card-title">
                    <Warehouse className="h-4 w-4" style={{ color: STAGE_COLOR.pick }} aria-hidden />
                    {vi ? 'Kho và vật tư' : 'Stock and materials'}
                    <Button variant="ghost" onClick={() => navigate('/app/inventory')} className="h-auto dash-link">
                      {vi ? 'Tồn kho →' : 'Inventory →'}
                    </Button>
                  </h3>
                  <p className="dash-metric-hint">
                    {vi
                      ? `${summary.warehouse.shortageSkuCount} SKU thiếu · ${summary.warehouse.outOfStockSkuCount} SKU hết hàng`
                      : `${summary.warehouse.shortageSkuCount} short · ${summary.warehouse.outOfStockSkuCount} out of stock`}
                  </p>
                  <ul className="mt-3 space-y-1 text-sm">
                    {summary.warehouse.shortageSkus.slice(0, 5).map((row) => (
                      <li key={row.sku} className="dash-platform-row">
                        <span className="font-mono text-xs">{row.sku}</span>
                        <b>
                          {vi ? `thiếu ${row.shortage} · ${row.groups} nhóm` : `short ${row.shortage} · ${row.groups} groups`}
                        </b>
                      </li>
                    ))}
                  </ul>
                  {summary.warehouse.materialsBelowReorder.length > 0 ? (
                    <Button
                      variant="ghost"
                      onClick={() => navigate('/app/packaging-materials')}
                      className="h-auto dash-alert mt-3"
                    >
                      <AlertTriangle className="dash-alert-icon h-4 w-4" aria-hidden />
                      <span className="dash-alert-label">
                        {vi ? 'Vật tư dưới mức đặt lại: ' : 'Below reorder: '}
                        {summary.warehouse.materialsBelowReorder.map((item) => item.code).join(', ')}
                      </span>
                    </Button>
                  ) : (
                    <p className="dash-empty mt-3">
                      {vi ? 'Không có vật tư dưới mức đặt lại.' : 'No materials below reorder.'}
                    </p>
                  )}
                </div>
              </section>

            </>
          ) : null}
        </div>
      </main>
    </div>
  )
}
