import { useCallback, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  getDashboardMoney,
  getDashboardSummary,
  getOrdersByDay,
  type DashboardPlatform,
} from '../api/dashboard.api'
import { getPackingReport } from '../api/packing-plan.api'
import { comparedDays } from '../components/dashboard/compare-dates'
import { LoadBlock } from '../components/dashboard/LoadBlock'
import { ExpectedSection, LossSection } from '../components/dashboard/ProfitCards'
import { MoneySection } from '../components/dashboard/MoneySection'
import { OrdersTab } from '../components/dashboard/OrdersTab'
import {
  CostsSection,
  GoodsSection,
  MarketplaceSection,
  ReturnsSection,
  StockSection,
  TopProductsSection,
  type PackingState,
} from '../components/dashboard/OverviewSections'
import { PackingReportTab } from '../components/dashboard/PackingReportTab'
import { SalesTiles } from '../components/dashboard/SalesTiles'
import { AlertStrip, StageSection } from '../components/dashboard/WorkSections'
import { dayRange, isoDayMonth } from '../components/dashboard/overview-format'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { PageHeader } from '../components/ui/PageHeader'
import { Select } from '../components/ui/Select'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/Tabs'
import { useAuth } from '../context/use-auth'
import { usePortal } from '../context/use-portal'
import { useDashboardRange } from '../hooks/useDashboardRange'
import { useLoad } from '../hooks/useLoad'
import { addDays, RANGE_PRESETS, vnToday, type RangePreset } from '../lib/dashboard-range'
import { MARKETPLACE_PLATFORMS, PLATFORM_OPTIONS } from '../lib/platforms'
import { canAccessPath } from '../lib/rbac'
import { UserRole } from '../types/auth'

type TabId = 'overview' | 'orders' | 'report'

const PRESET_LABELS: Record<RangePreset, { vi: string; en: string }> = {
  today: { vi: 'Hôm nay', en: 'Today' },
  '7': { vi: '7 ngày', en: '7 days' },
  '30': { vi: '30 ngày', en: '30 days' },
  custom: { vi: 'Tuỳ chọn', en: 'Custom' },
}

function formatUpdated(iso: string): string {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return ''
  const time = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' }).format(at)
  return `${isoDayMonth(iso)} ${time}`
}

/**
 * Tổng quan, Đơn hàng và Báo cáo đóng gói chung một trang, dùng chung khoảng ngày và sàn.
 * Tab, ngày, sàn nằm trên địa chỉ: `?tab=orders&range=30&platform=tiki&day=2026-12-22`.
 * `reportOnly`: tài khoản được cấp Báo cáo nhưng không được cấp Tổng quan.
 */
export function DashboardPage({ reportOnly = false }: { reportOnly?: boolean } = {}) {
  const { locale } = usePortal()
  const vi = locale === 'vi'
  const { session, features } = useAuth()
  const [params, setParams] = useSearchParams()
  // Mốc "bây giờ" của lần tải; đổi khoảng ngày thì lấy lại để số luôn mới.
  const [now, setNow] = useState(() => new Date())
  const today = vnToday(now)
  const canOpen = useCallback(
    (path: string): boolean => canAccessPath(session?.role ?? UserRole.STORE_OWNER, path.split('?')[0] ?? path, features),
    [session?.role, features],
  )

  const canReport = canOpen('/app/analytics')
  const wantedTab = params.get('tab')
  const tab: TabId = reportOnly || (canReport && wantedTab === 'report') ? 'report' : wantedTab === 'orders' ? 'orders' : 'overview'
  const preset = RANGE_PRESETS.find((id) => id === params.get('range')) ?? '7'
  const customFrom = params.get('from') ?? addDays(today, -13)
  const customTo = params.get('to') ?? today
  const platform: DashboardPlatform | '' = MARKETPLACE_PLATFORMS.find((id) => id === params.get('platform')) ?? ''
  const day = params.get('day')

  const update = (changes: Record<string, string | null>): void => {
    setParams(
      (before) => {
        const next = new URLSearchParams(before)
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value)
          else next.delete(key)
        }
        return next
      },
      { replace: true },
    )
  }
  const setPlatform = (next: DashboardPlatform | ''): void => update({ platform: next })
  const pickPreset = (next: RangePreset): void => {
    setNow(new Date())
    update({ range: next, day: null, from: next === 'custom' ? customFrom : null, to: next === 'custom' ? customTo : null })
  }

  const { range, singleDay, query, chartQuery, packingQuery } = useDashboardRange(preset, customFrom, customTo, platform, now)

  const onReport = tab === 'report'
  const summary = useLoad(getDashboardSummary, onReport ? null : query)
  const money = useLoad(getDashboardMoney, tab === 'overview' ? query : null)
  const wideOrders = useLoad(getOrdersByDay, onReport ? null : chartQuery)
  const dayOrders = useLoad(getOrdersByDay, tab === 'overview' && singleDay ? query : null)
  const orders = singleDay ? dayOrders : wideOrders
  const packing = useLoad(getPackingReport, packingQuery)
  // Báo cáo đóng gói không lọc theo sàn: khi đang lọc sàn thì không ghép số của nó vào.
  const packingAll: PackingState = platform !== ''
    ? { report: null, reason: 'filtered' }
    : { report: packing.data, reason: packing.data ? null : packing.loading ? 'loading' : 'error' }

  const selectTab = (next: string): void => update({ tab: next === 'overview' ? null : next, ...(next === 'orders' ? {} : { day: null }) })
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const summaryRange = summary.data?.range
  const data = summary.data

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-transparent">
      <PortalTopBar
        breadcrumbs={[
          { label: 'OptiPackAI', to: '/app' },
          { label: reportOnly ? t('Báo cáo', 'Reports') : t('Tổng quan', 'Dashboard Overview') },
        ]}
      />

      <main className="flex-1 overflow-y-auto portal-gutter py-5">
        <div className="ov mx-auto max-w-7xl">
          <PageHeader
            title={reportOnly ? t('Báo cáo đóng gói', 'Packing report') : t('Tổng quan cửa hàng', 'Store overview')}
            description={
              <>
                {new Intl.DateTimeFormat(vi ? 'vi-VN' : 'en-GB', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: 'numeric', month: 'long' }).format(now)}.
                {range ? ` ${t('Đang xem', 'Showing')} ${dayRange(range.firstDay, range.lastDay)}` : ''}
                {!onReport && summaryRange && !summary.loading
                  ? `, ${t('so với', 'compared to')} ${comparedDays(summaryRange, vi)}. ${t('Cập nhật', 'Updated')} ${formatUpdated(summaryRange.generatedAt)}`
                  : ''}
              </>
            }
          />

          <div className="ov-bar">
            {reportOnly ? <span /> : (
              <Tabs value={tab} onValueChange={selectTab} className="ov-tabs">
                <TabsList aria-label={t('Nội dung trang', 'Page sections')}>
                  <TabsTrigger value="overview">{t('Tổng quan', 'Overview')}</TabsTrigger>
                  <TabsTrigger value="orders">{t('Đơn hàng', 'Orders')}</TabsTrigger>
                  {canReport ? <TabsTrigger value="report">{t('Báo cáo đóng gói', 'Packing report')}</TabsTrigger> : null}
                </TabsList>
              </Tabs>
            )}
            <div className="ov-filters">
              <div className="ov-segment" role="group" aria-label={t('Khoảng ngày', 'Date range')}>
                {RANGE_PRESETS.map((id) => (
                  <Button key={id} variant="ghost" size="sm" aria-pressed={preset === id} onClick={() => pickPreset(id)}>
                    {vi ? PRESET_LABELS[id].vi : PRESET_LABELS[id].en}
                  </Button>
                ))}
              </div>
              {onReport ? null : (
                <Select
                  value={String(platform)}
                  onChange={(next) => setPlatform(next as DashboardPlatform | '')}
                  aria-label={t('Sàn', 'Platform')}
                  className="ov-platform-filter"
                  options={[{ value: '', label: t('Tất cả sàn', 'All platforms') }, ...PLATFORM_OPTIONS]}
                />
              )}
              {preset === 'custom' ? (
                <div role="group" aria-label={t('Khoảng ngày tuỳ chọn', 'Custom range')} className="ov-dates">
                  <Input type="date" aria-label={t('Từ ngày', 'From')} value={customFrom} max={customTo || today}
                    onChange={(event) => update({ from: event.target.value, day: null })} />
                  <span aria-hidden>{t('đến', 'to')}</span>
                  <Input type="date" aria-label={t('Đến ngày', 'To')} value={customTo} min={customFrom || undefined} max={today}
                    onChange={(event) => update({ to: event.target.value, day: null })} />
                </div>
              ) : null}
            </div>
          </div>

          {range === null ? (
            <p role="alert" className="text-sm font-semibold text-danger">
              {t('Chọn ngày bắt đầu trước ngày kết thúc, trong vòng 366 ngày', 'Start must be before end, within 366 days')}
            </p>
          ) : null}

          {range && onReport ? (
            <div className="ov-body">
              <PackingReportTab vi={vi} from={range.from} to={range.to} days={dayRange(range.firstDay, range.lastDay)} report={packing} />
            </div>
          ) : null}

          {range && tab === 'orders' ? (
            <div className="ov-body">
              <OrdersTab
                {...{ vi, summary, range, today, platform, day }}
                orders={wideOrders}
                packing={packingAll}
                onPlatform={setPlatform}
                onDay={(next) => update({ day: next })}
              />
            </div>
          ) : null}

          {range && tab === 'overview' ? (
            <div className="ov-body">
              {data ? <AlertStrip vi={vi} queue={data.actionQueue} platform={platform} alertTarget={(to) => (canOpen(to) ? to : '/app/orders')} /> : null}
              <SalesTiles {...{ vi, orders, platform }} />
              <MoneySection
                {...{ vi, range, platform, canOpen }}
                loaded={money}
                refundedVnd={orders.data?.total.refundedVnd ?? 0}
              />
              <div className="ov-outlook">
                <ExpectedSection {...{ vi, money, range }} />
                <LossSection {...{ vi, money, range, platform }} canOpenReturns={canOpen('/app/returns')} />
              </div>
              {data ? (
                <>
                  <GoodsSection
                    {...{ vi, orders, range, today }}
                    summary={data}
                    chart={wideOrders}
                    packing={packingAll}
                    onOpenDay={(next) => update({ tab: 'orders', day: next })}
                    onOpenOrders={() => selectTab('orders')}
                  />
                  <div className="ov-middle">
                    <CostsSection {...{ vi, money }} />
                    <TopProductsSection {...{ vi, orders, range }} />
                    <MarketplaceSection {...{ vi, orders, platform }} />
                  </div>
                  <div className="ov-bottom">
                    <ReturnsSection {...{ vi, orders, money, range }} />
                    <StockSection vi={vi} warehouse={data.warehouse} />
                  </div>
                  <StageSection vi={vi} queue={data.actionQueue} platform={platform} />
                </>
              ) : (
                <section className="ov-card">
                  <LoadBlock vi={vi} loading={summary.loading} retry={summary.retry} rows={10} detail={summary.error}
                    title={t('Chưa tải được số liệu', 'Could not load the figures')} />
                </section>
              )}
            </div>
          ) : null}
        </div>
      </main>
    </div>
  )
}
