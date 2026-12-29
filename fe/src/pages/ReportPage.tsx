import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { getDashboardSummary, getOrdersByDay } from '../api/dashboard.api'
import { getOperations } from '../api/operations.api'
import { getPackingReport } from '../api/packing-plan.api'
import { downloadReport } from '../api/report.api'
import { comparedDays } from '../components/dashboard/compare-dates'
import { ExportDialog } from '../components/dashboard/ExportDialog'
import { LoadBlock } from '../components/dashboard/LoadBlock'
import { reportHelp } from '../components/dashboard/report-help'
import { ReportWaiting } from '../components/dashboard/ReportParts'
import { HandlingSection, Highlights, KeyFigures, PackagingSection, ShippingSection, WarehouseSection, type ReportProps } from '../components/dashboard/ReportSections'
import { REPORT_VIEWS, sectionId, type ReportView } from '../components/dashboard/report-views'
import { ScopeBar } from '../components/dashboard/ScopeBar'
import { UpdatedAt } from '../components/dashboard/UpdatedAt'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { Button } from '../components/ui/Button'
import { PageHeader } from '../components/ui/PageHeader'
import { useAuth } from '../context/use-auth'
import { usePortal } from '../context/use-portal'
import { useCachedLoad } from '../hooks/useCachedLoad'
import { SCOPE_PLATFORMS, useScope } from '../hooks/useScope'
import { fullRange, plotDayName } from '../lib/dashboard-dates'
import { plotStep, stepWords } from '../lib/dashboard-group'
import { platformName } from '../lib/platforms'
import { canAccessPath } from '../lib/rbac'
import { reportModel } from '../lib/report-model'
import { backlogPoints, flowBars } from '../lib/report-operations'
import { reportSections } from '../lib/report-sections'
import { UserRole } from '../types/auth'

/** Cuộn tới một mục; máy đặt giảm chuyển động thì nhảy thẳng. */
function scrollToView(view: ReportView): void {
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  document.getElementById(sectionId(view))?.scrollIntoView?.({ behavior: still ? 'auto' : 'smooth', block: 'start' })
}

/** Báo cáo vận hành: một trang, 4 mục nối nhau. Địa chỉ: `?muc=warehouse&range=30`. Doanh thu nằm ở Tổng quan. */
export function ReportPage() {
  const { locale } = usePortal()
  const vi = locale === 'vi'
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const { session, features } = useAuth()
  const canOpen = useCallback((path: string) => canAccessPath(session?.role ?? UserRole.STORE_OWNER, path, features), [session?.role, features])
  const scope = useScope()
  const { params, update, today, preset, platform, range, query, waiting } = scope
  // Link cũ tới mục Kênh bán (`?muc=channels`) mở đầu trang.
  const asked = REPORT_VIEWS.find((view) => view.id === params.get('muc'))?.id ?? null
  const [seen, setSeen] = useState<ReportView | null>(null)
  const [exporting, setExporting] = useState(false)
  const opener = useRef<HTMLButtonElement | null>(null)

  const orders = useCachedLoad('orders-by-day', getOrdersByDay, query)
  const summary = useCachedLoad('summary', getDashboardSummary, query)
  const operations = useCachedLoad('operations', getOperations, query)
  const loads = [orders, summary, operations]
  // Khoảng ngày trước lấy đúng mốc của máy chủ, để mọi số trên trang so với cùng một khoảng. "Tất cả" thì không có gì để so.
  const { previousFrom, previousTo } = orders.data?.range ?? { previousFrom: '', previousTo: '' }
  const beforeQuery = useMemo(
    () => (preset === 'all' || !previousFrom || !previousTo ? null : { from: previousFrom, to: previousTo, platform }),
    [preset, previousFrom, previousTo, platform],
  )
  // Mốc so sánh đổi theo giờ xem: chờ mốc mới rồi mới gọi, trong lúc đó vẫn hiện số so sánh đã nhớ.
  const oldSummary = useCachedLoad('summary', getDashboardSummary, beforeQuery, orders.refreshing)
  const oldOperations = useCachedLoad('operations', getOperations, beforeQuery, orders.refreshing)
  const olds = [oldSummary, oldOperations]
  // Máy chủ cũ chưa tách bao bì theo loại hàng trong /operations thì lấy từ báo cáo đóng gói, vốn không lọc được theo sàn.
  const packing = useCachedLoad('packing-report', getPackingReport, platform || operations.loading || !operations.data || operations.data.byCategory ? null : query)

  const ready = orders.data && summary.data && operations.data ? { orders: orders.data, summary: summary.data, ops: operations.data } : null
  const busy = loads.some((load) => load.loading)
  const canCompare = beforeQuery !== null && !olds.some((load) => load.loading)
  const before = canCompare && oldSummary.data && oldOperations.data ? { summary: oldSummary.data, ops: oldOperations.data } : null
  const store = platform ? platformName(platform) : t('tất cả sàn', 'all platforms')

  const go = (view: ReportView): void => {
    update({ muc: view })
    setSeen(view)
    scrollToView(view)
  }
  // Mở bằng link có sẵn mục: chờ có số rồi cuộn tới đúng một lần.
  const arrived = useRef(false)
  const shown = ready !== null && !waiting && range !== null
  useEffect(() => {
    if (!shown || arrived.current) return
    arrived.current = true
    if (asked && asked !== 'handling') scrollToView(asked)
  }, [shown, asked])

  let props: ReportProps | null = null
  if (ready) {
    const model = reportModel({ ...ready, before }, t('Không ghi hãng', 'No carrier'))
    const { days } = ready.orders
    const step = plotStep(days.length)
    props = {
      vi, model, canOpen, go, ...ready, today, scope: `${range?.from} ${range?.to} ${platform}`,
      backlog: ready.ops.backlog ? backlogPoints(ready.ops.backlog.days, step) : null,
      help: reportHelp(model, ready.ops, ready.summary, vi),
      bars: flowBars(days, ready.ops, step),
      barName: (bar) => plotDayName(bar, step, today, vi),
      step: stepWords(step, vi).one,
      dates: { now: days.length ? fullRange(days[0]!.date, days.at(-1)!.date, vi) : '', before: before ? comparedDays(ready.orders.range, vi) : null },
      category: ready.ops.byCategory ? { rows: ready.ops.byCategory } : { rows: platform ? [] : (packing.data?.byCategory ?? []), load: packing, oneStore: platform !== '' },
    }
  }

  const current = seen ?? asked ?? 'handling'
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-transparent">
      <PortalTopBar breadcrumbs={[{ label: 'OptiPackAI', to: '/app' }, { label: t('Báo cáo vận hành', 'Operations report') }]} />
      <main
        className="flex-1 overflow-y-auto portal-gutter py-5"
        onScroll={() => {
          const at = REPORT_VIEWS.filter((view) => (document.getElementById(sectionId(view.id))?.getBoundingClientRect().top ?? Infinity) < 20.6 * parseFloat(getComputedStyle(document.documentElement).fontSize)).at(-1)?.id ?? 'handling'
          if (at !== seen) setSeen(at)
        }}
      >
        <div className="ov rp mx-auto max-w-7xl">
          <PageHeader
            title={t('Báo cáo vận hành', 'Operations report')}
            description={
              <>
                {t('Đơn chậm ở khâu nào, phí và bao bì thay đổi vì đâu, kho làm được bao nhiêu', 'Where orders slow down, what moves fees and packaging, how much the warehouse gets done')}.{' '}
                <UpdatedAt vi={vi} stamped={[orders, summary]} others={[operations, ...olds]} />
              </>
            }
            actions={<Button className="ov-export-open" icon={<Download />} onClick={(event) => { opener.current = event.currentTarget; setExporting(true) }} disabled={!range}>{t('Xuất báo cáo', 'Export report')}</Button>}
          />
          <ScopeBar
            {...{ vi, preset, range, today, platform }}
            firstOrderDay={scope.firstOrderDay}
            customFrom={scope.customFrom}
            customTo={scope.customTo}
            platforms={SCOPE_PLATFORMS}
            before={beforeQuery && orders.data ? comparedDays(orders.data.range, vi) : null}
            onPreset={scope.pickPreset}
            onCustom={scope.pickCustom}
            onPlatform={scope.setPlatform}
          />
          <nav className="rp-nav" aria-label={t('Các mục của báo cáo', 'Report sections')}>
            {REPORT_VIEWS.map((view) => (
              <Button key={view.id} variant="ghost" aria-current={current === view.id ? 'true' : undefined} disabled={!props} onClick={() => go(view.id)}>
                <span>{vi ? view.vi : view.en}</span>
              </Button>
            ))}
          </nav>

          {waiting ? (
            <section className="ov-card">
              <LoadBlock vi={vi} loading={waiting.loading} retry={waiting.retry} rows={8} detail={waiting.error}
                title={t('Chưa biết ngày của đơn đầu tiên', 'Could not find the first order day')} />
            </section>
          ) : range === null ? (
            <p role="alert" className="text-sm font-semibold text-danger">
              {t('Chọn ngày bắt đầu trước ngày kết thúc, trong vòng 366 ngày', 'Start must be before end, within 366 days')}
            </p>
          ) : props ? (
            <div className="rp-body" aria-busy={busy}>
              {olds.some((load) => load.error) ? (
                <div className="rp-missing" role="status">
                  <p>{t('Chưa tải được số của khoảng ngày trước nên trang chưa so sánh được.', 'Could not load the days before, so nothing is compared yet.')}</p>
                  <Button variant="secondary" size="sm" onClick={() => olds.filter((load) => load.error).forEach((load) => load.retry())}>{t('Thử lại', 'Try again')}</Button>
                </div>
              ) : null}
              <section className="ov-card rp-top" aria-label={t('Tóm tắt', 'Summary')}><KeyFigures {...props} /><Highlights {...props} /></section>
              <HandlingSection {...props} />
              <ShippingSection {...props} />
              <PackagingSection {...props} />
              <WarehouseSection {...props} />
            </div>
          ) : (
            busy ? <ReportWaiting vi={vi} /> : <section className="ov-card">
              <LoadBlock vi={vi} loading={false}
                retry={() => loads.filter((load) => !load.data).forEach((load) => load.retry())}
                detail={loads.find((load) => load.error) ? `${loads.find((load) => load.error)!.error!.replace(/[.\s]+$/, '')}. ${t('Đợi vài giây rồi bấm Thử lại.', 'Wait a few seconds, then try again.')}` : null}
                title={t('Chưa tải được báo cáo', 'Could not load the report')} />
            </section>
          )}
        </div>
      </main>
      {exporting && range ? (
        <ExportDialog
          vi={vi}
          sections={reportSections(vi)}
          scope={`${fullRange(range.firstDay, range.lastDay, vi, true)}, ${store}`}
          fileScope={`${range.firstDay}_${range.lastDay}${platform ? `_${platform}` : ''}`}
          initial={reportSections(vi).map((item) => item.id).filter((id) => id !== 'channels')}
          empty={ready !== null
            && ready.orders.total.ordersReceived + ready.orders.total.ordersDelivered + ready.ops.packing.parcels + ready.summary.delivery.shipmentsCreated === 0}
          onExport={(chosen, format, charts) => downloadReport({ from: range.from, to: range.to, platform, sections: chosen, format, charts })}
          onClose={() => {
            setExporting(false)
            // Hộp gỡ khỏi trang ngay khi đóng nên phải tự trả con trỏ bàn phím về nút đã mở nó.
            setTimeout(() => opener.current?.focus(), 0)
          }}
        />
      ) : null}
    </div>
  )
}
