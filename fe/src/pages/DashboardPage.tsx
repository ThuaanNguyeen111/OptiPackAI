import { useCallback } from 'react'
import { Navigate } from 'react-router-dom'
import { getDashboardMoney, getDashboardSummary, getOrdersByDay } from '../api/dashboard.api'
import { getOperations } from '../api/operations.api'
import { comparedDays } from '../components/dashboard/compare-dates'
import { LoadBlock } from '../components/dashboard/LoadBlock'
import { ExpectedSection, LossSection } from '../components/dashboard/ProfitCards'
import { MoneySection } from '../components/dashboard/MoneySection'
import { MaterialsCard, StaffCard } from '../components/dashboard/OperationBlocks'
import { operationsHelp } from '../components/dashboard/operations-help'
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
import { SalesTiles } from '../components/dashboard/SalesTiles'
import { ScopeBar } from '../components/dashboard/ScopeBar'
import { AlertStrip, StageSection } from '../components/dashboard/WorkSections'
import { isoDayMonth } from '../components/dashboard/overview-format'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { PageHeader } from '../components/ui/PageHeader'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/Tabs'
import { useAuth } from '../context/use-auth'
import { usePortal } from '../context/use-portal'
import { useLoad } from '../hooks/useLoad'
import { SCOPE_PLATFORMS, useScope, withoutBefore } from '../hooks/useScope'
import { canAccessPath } from '../lib/rbac'
import { UserRole } from '../types/auth'

type TabId = 'overview' | 'orders'

function formatUpdated(iso: string): string {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return ''
  const time = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' }).format(at)
  return `${isoDayMonth(iso)} ${time}`
}

/**
 * Tổng quan và Đơn hàng chung một trang, dùng chung khoảng ngày và sàn.
 * Tab, ngày, sàn nằm trên địa chỉ: `?tab=orders&range=30&platform=tiki&day=2026-12-22`.
 * Báo cáo đóng gói đã chuyển sang trang Báo cáo; link cũ `?tab=report` mở sang đó.
 */
export function DashboardPage() {
  const { locale } = usePortal()
  const vi = locale === 'vi'
  const { session, features } = useAuth()
  const scope = useScope()
  const { params, update, now, today, preset, platform, range, singleDay, query, chartQuery, setPlatform } = scope
  const canOpen = useCallback(
    (path: string): boolean => canAccessPath(session?.role ?? UserRole.STORE_OWNER, path.split('?')[0] ?? path, features),
    [session?.role, features],
  )

  const canReport = canOpen('/app/analytics')
  const wantedTab = params.get('tab')
  const tab: TabId = wantedTab === 'orders' ? 'orders' : 'overview'
  const reportPath = `/app/analytics?${new URLSearchParams([...new URLSearchParams(scope.carried), ['muc', 'warehouse']])}`
  const day = params.get('day')

  const loadedSummary = useLoad(getDashboardSummary, query)
  const loadedMoney = useLoad(getDashboardMoney, tab === 'overview' ? query : null)
  const loadedOrders = useLoad(getOrdersByDay, chartQuery)
  const [summary, money, wideOrders] = preset === 'all'
    ? [withoutBefore(loadedSummary), withoutBefore(loadedMoney), withoutBefore(loadedOrders)]
    : [loadedSummary, loadedMoney, loadedOrders]
  const dayOrders = useLoad(getOrdersByDay, tab === 'overview' && singleDay ? query : null)
  const orders = singleDay ? dayOrders : wideOrders
  const operations = useLoad(getOperations, query)
  const ops = operations.data
  const packingAll: PackingState = ops
    ? { report: { parcels: ops.packing.parcels, groups: ops.packing.groups, issues: ops.issues }, reason: null }
    : { report: null, reason: operations.loading ? 'loading' : 'error' }

  const selectTab = (next: string): void => update({ tab: next === 'overview' ? null : next, ...(next === 'orders' ? {} : { day: null }) })
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const summaryRange = summary.data?.range
  const data = summary.data
  const help = operationsHelp({ ops, bucket: orders.data?.total ?? null, summary: data }, vi)
  const { waiting } = scope

  if (wantedTab === 'report' && canReport) return <Navigate to={reportPath} replace />
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-transparent">
      <PortalTopBar
        breadcrumbs={[
          { label: 'OptiPackAI', to: '/app' },
          { label: t('Tổng quan', 'Dashboard Overview') },
        ]}
      />

      <main className="flex-1 overflow-y-auto portal-gutter py-5">
        <div className="ov mx-auto max-w-7xl">
          <PageHeader
            title={t('Tổng quan cửa hàng', 'Store overview')}
            description={
              <>
                {new Intl.DateTimeFormat(vi ? 'vi-VN' : 'en-GB', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: 'numeric', month: 'long' }).format(now)}.
                {summaryRange && !summary.loading ? ` ${t('Cập nhật', 'Updated')} ${formatUpdated(summaryRange.generatedAt)}` : ''}
              </>
            }
          />

          <ScopeBar
            {...{ vi, preset, range, today, platform }}
            firstOrderDay={scope.firstOrderDay}
            customFrom={scope.customFrom}
            customTo={scope.customTo}
            platforms={SCOPE_PLATFORMS}
            before={summaryRange?.previousFrom ? comparedDays(summaryRange, vi) : null}
            onPreset={scope.pickPreset}
            onCustom={scope.pickCustom}
            onPlatform={setPlatform}
          />
          <Tabs value={tab} onValueChange={selectTab} className="ov-tabs ov-tabs-line">
            <TabsList aria-label={t('Nội dung trang', 'Page sections')}>
              <TabsTrigger value="overview">{t('Tổng quan', 'Overview')}</TabsTrigger>
              <TabsTrigger value="orders">{t('Đơn hàng', 'Orders')}</TabsTrigger>
            </TabsList>
          </Tabs>

          {waiting ? (
            <section className="ov-card">
              <LoadBlock vi={vi} loading={waiting.loading} retry={waiting.retry} rows={8} detail={waiting.error}
                title={t('Chưa biết ngày của đơn đầu tiên', 'Could not find the first order day')} />
            </section>
          ) : null}
          {range === null && !waiting ? (
            <p role="alert" className="text-sm font-semibold text-danger">
              {t('Chọn ngày bắt đầu trước ngày kết thúc, trong vòng 366 ngày', 'Start must be before end, within 366 days')}
            </p>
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
                    {...{ vi, orders, range, today, help }}
                    completion={ops ? ops.completion : undefined}
                    summary={data}
                    chart={wideOrders}
                    packing={packingAll}
                    onOpenDay={(next) => update({ tab: 'orders', day: next })}
                    onOpenOrders={() => selectTab('orders')}
                  />
                  <CostsSection {...{ vi, money, platform, help }} summary={data} />
                  <div className="ov-duo">
                    {ops ? (
                      <>
                        <MaterialsCard {...{ vi, help }} materials={ops.materials} link={canOpen('/app/packaging-materials')} />
                        <StaffCard {...{ vi, ops, help }} reportLink={canReport ? reportPath : null} />
                      </>
                    ) : (
                      <section className="ov-card">
                        <LoadBlock vi={vi} loading={operations.loading} retry={operations.retry} rows={6} detail={operations.error}
                          title={t('Chưa tải được vật liệu và năng suất kho', 'Could not load materials and warehouse output')} />
                      </section>
                    )}
                  </div>
                  <div className="ov-products">
                    <TopProductsSection {...{ vi, orders, range, help }} />
                    <div>
                      <MarketplaceSection {...{ vi, orders, platform, help }} />
                      <StockSection vi={vi} warehouse={data.warehouse} />
                    </div>
                  </div>
                  <ReturnsSection {...{ vi, orders, money, range, help }} canOpenReturns={canOpen('/app/returns')} />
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
