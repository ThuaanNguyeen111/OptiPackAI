import { StatusBadge } from '../components/ui/StatusBadge'
import { useAbortPrevious } from '../hooks/useAbortPrevious'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useToast } from '../components/ui/toast-context'
import type { NoticeTone } from '../components/ui/tone-styles'
import {
  AlertTriangle,
  CheckCircle2,
  Printer,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react'
import { CarrierReturningPanel } from '../components/returns/CarrierReturningPanel'
import { listFailureReasonCodes, listShipments } from '../api/shipments.api'
import type { Shipment } from '../types/shipments'
import {
  approveReturn,
  cancelReturn,
  createReplacementReturn,
  listReturns,
  rejectReturn,
} from '../api/returns.api'
import { useAuth } from '../context/use-auth'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { canAccessPath } from '../lib/rbac'
import { UserRole } from '../types/auth'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { PageHeader } from '../components/ui/PageHeader'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/Tabs'
import { usePortal } from '../context/use-portal'
import { formatApiError, isRequestCanceled } from '../lib/api'
import { cn } from '../lib/cn'
import { QUEUE_PAGE_SIZE, useLocalQueuePagination } from '../hooks/useLocalQueuePagination'
import { QueuePaginationBar } from '../components/ui/QueuePaginationBar'
import { RETURN_REFUND_LABELS } from '@optipack/ops-core/returns'
import {
  RETURN_STATUS_LABELS,
  RETURN_TYPE_LABELS,
  slipMatchesQuery,
  type ReturnRequest,
} from '../types/returns'
import { formatCurrency, formatDateTime } from '../utils/format'
import { displayRef } from '../utils/displayRef'
import { Input, Textarea } from '../components/ui/Input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import { Spinner, LoadingSkeleton } from '../components/ui/Spinner'
import { platformName } from '../lib/platforms'
import { RefundSummary } from '../components/returns/RefundSummary'
import {
  returnsEmptyCopy,
  type ReturnsStatusFilter,
} from '../lib/returns-empty-copy'

const STATUS_FILTERS = [
  'all',
  'requested',
  'carrier_returning',
  'awaiting_receipt',
  'received',
  'closed',
  'rejected',
  'canceled',
] as const

type StatusFilter = ReturnsStatusFilter

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function openPrintDocument(title: string, body: string): boolean {
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.position = 'fixed'
  frame.style.right = '0'
  frame.style.bottom = '0'
  frame.style.width = '0'
  frame.style.height = '0'
  frame.style.border = '0'
  document.body.appendChild(frame)
  const doc = frame.contentDocument
  if (!doc) {
    frame.remove()
    return false
  }
  doc.open()
  /* eslint-disable no-restricted-syntax -- bản in chạy trong khung riêng, không có token */
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  body{font-family:system-ui,sans-serif;color:#152d35;padding:24px}
  h1{font-size:20px;margin:0 0 4px}
  p{margin:0 0 8px;font-size:13px}
  table{width:100%;border-collapse:collapse;margin-top:12px}
  th,td{border:1px solid #d5dde0;padding:6px 8px;font-size:12px;text-align:left}
</style></head><body>${body}</body></html>`)
  /* eslint-enable no-restricted-syntax */
  doc.close()
  const win = frame.contentWindow
  if (!win) {
    frame.remove()
    return false
  }
  win.focus()
  win.print()
  window.setTimeout(() => frame.remove(), 1000)
  return true
}

export function ReturnsPage({
  shell = 'portal',
}: {
  shell?: 'portal' | 'admin'
} = {}) {
  const { locale } = usePortal()
  const { session, features } = useAuth()
  const navigate = useNavigate()
  const vi = locale === 'vi'
  // AOFP-336 — duyệt / từ chối / hủy phiếu: chỉ Admin + chủ shop (BE trả 403 cho vai trò khác).
  const canDecide =
    session?.role === UserRole.ADMIN || session?.role === UserRole.STORE_OWNER
  const canCancelSlip = canDecide
  // Nhận và kiểm hàng làm ở màn kho, không phải ở trang này.
  const canOpenWarehouse = Boolean(session && canAccessPath(session.role, '/app/warehouse', features))

  const [items, setItems] = useState<ReturnRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [searchParams] = useSearchParams()
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(() => {
    const wanted = searchParams.get('status')
    return STATUS_FILTERS.find((id) => id === wanted) ?? 'requested'
  })
  const carrierMode = statusFilter === 'carrier_returning'
  const [carrierReturns, setCarrierReturns] = useState<Shipment[]>([])
  const [carrierLoading, setCarrierLoading] = useState(true)
  const [carrierError, setCarrierError] = useState<string | null>(null)
  const [reasonLabels, setReasonLabels] = useState<Record<string, string>>({})
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionNote, setActionNote] = useState('')
  const { toast: pushToast } = useToast()
  const showToast = useCallback(
    (message: string, tone: NoticeTone = 'success') => pushToast({ message, tone }),
    [pushToast],
  )

  const nextSignal = useAbortPrevious()

  const loadCarrierReturns = useCallback(async () => {
    setCarrierLoading(true)
    setCarrierError(null)
    try {
      const [shipments, reasons] = await Promise.all([
        listShipments({ status: 'returning_to_warehouse', limit: 100 }),
        listFailureReasonCodes().catch(() => []),
      ])
      setCarrierReturns(shipments.items)
      setReasonLabels(Object.fromEntries(reasons.map((reason) => [reason.code, reason.label])))
    } catch (err: unknown) {
      setCarrierError(formatApiError(err))
      setCarrierReturns([])
    } finally {
      setCarrierLoading(false)
    }
  }, [])

  const load = useCallback(async () => {
    if (carrierMode) {
      setItems([])
      setSelectedId(null)
      setLoading(false)
      await loadCarrierReturns()
      return
    }
    const signal = nextSignal()
    setLoading(true)
    setError(null)
    try {
      const res = await listReturns({
        status: statusFilter === 'all' ? undefined : statusFilter,
        limit: 100,
      }, { signal })
      setItems(res.items)
      setSelectedId((prev) => {
        if (prev && res.items.some((r) => r.id === prev)) return prev
        return res.items[0]?.id ?? null
      })
    } catch (err: unknown) {
      if (isRequestCanceled(err)) return
      setError(formatApiError(err))
      setItems([])
    } finally {
      if (!signal.aborted) setLoading(false)
    }
  }, [statusFilter, carrierMode, nextSignal, loadCarrierReturns])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [load])

  // Số vận đơn hãng đang hoàn hiện trên tab cả khi đang xem tab khác.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadCarrierReturns()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadCarrierReturns])

  const visibleItems = useMemo(
    () => items.filter((row) => slipMatchesQuery(row, query)),
    [items, query],
  )

  const selected = useMemo(
    () =>
      visibleItems.find((row) => row.id === selectedId) ??
      visibleItems[0] ??
      null,
    [visibleItems, selectedId],
  )

  const queuePaging = useLocalQueuePagination(visibleItems)

  // Mở từ trang Nhóm đơn (?groupId=): chọn phiếu mới nhất của nhóm, ở đúng tab trạng thái phiếu.
  // Nhóm không có phiếu (hàng do hãng hoàn về) → sang trang Vận chuyển, đúng vận đơn của nhóm.
  const urlGroupId = searchParams.get('groupId')
  const [urlGroupHandled, setUrlGroupHandled] = useState<string | null>(null)
  const [pendingSlipId, setPendingSlipId] = useState<string | null>(null)
  useEffect(() => {
    if (!urlGroupId || urlGroupHandled === urlGroupId) return
    let cancelled = false
    void listReturns({ order_group_id: urlGroupId, limit: 20 })
      .then((res) => {
        if (cancelled) return
        setUrlGroupHandled(urlGroupId)
        const slip = res.items[0]
        if (!slip) {
          if (session && canAccessPath(session.role, '/app/shipping', features)) {
            navigate(`/app/shipping?groupId=${encodeURIComponent(urlGroupId)}`, { replace: true })
          } else {
            setStatusFilter('carrier_returning')
          }
          return
        }
        setStatusFilter(STATUS_FILTERS.find((id) => id === slip.status) ?? 'all')
        setQuery('')
        setPendingSlipId(slip.id)
      })
      .catch(() => {
        if (!cancelled) setUrlGroupHandled(urlGroupId)
      })
    return () => {
      cancelled = true
    }
  }, [urlGroupId, urlGroupHandled, session, features, navigate])

  const setReturnsPage = queuePaging.setPage
  useEffect(() => {
    if (!pendingSlipId) return
    const index = visibleItems.findIndex((row) => row.id === pendingSlipId)
    if (index < 0) return
    const id = window.setTimeout(() => {
      setSelectedId(pendingSlipId)
      setReturnsPage(Math.floor(index / QUEUE_PAGE_SIZE) + 1)
      setPendingSlipId(null)
    }, 0)
    return () => window.clearTimeout(id)
  }, [pendingSlipId, visibleItems, setReturnsPage])
  const emptyCopy = returnsEmptyCopy({ statusFilter, query, vi })

  function printCurrentSlip(kind: 'slip' | 'label'): void {
    if (!selected) return
    const typeLabel = RETURN_TYPE_LABELS[selected.type]
    const statusLabel = RETURN_STATUS_LABELS[selected.status]
    const typeText = typeLabel ? (vi ? typeLabel.vi : typeLabel.en) : selected.type
    const statusText = statusLabel
      ? vi
        ? statusLabel.vi
        : statusLabel.en
      : selected.status
    const rows = selected.items
      .map(
        (item) =>
          `<tr><td>${escapeHtml(item.sellerSku)}</td><td>${String(item.quantity)}</td><td>${escapeHtml(item.reasonLabel || item.reasonCode)}</td></tr>`,
      )
      .join('')
    const printed =
      kind === 'slip'
        ? openPrintDocument(
            selected.rmaCode,
            `<h1>${escapeHtml(selected.rmaCode)}</h1>
             <p>${escapeHtml(vi ? 'Phiếu trả hàng' : 'Return slip')}</p>
             <p>${escapeHtml(vi ? 'Trạng thái' : 'Status')}: ${escapeHtml(statusText)}</p>
             <p>${escapeHtml(vi ? 'Loại' : 'Type')}: ${escapeHtml(typeText)}</p>
             <p>${escapeHtml(vi ? 'Nhóm đơn' : 'Group')}: ${escapeHtml(displayRef(selected.orderGroupCode))}</p>
             ${typeof selected.refundAmount === 'number' ? `<p>${escapeHtml(RETURN_REFUND_LABELS[selected.refundState ?? 'none'][vi ? 'vi' : 'en'])}: <strong>${escapeHtml(formatCurrency(selected.refundAmount))}</strong></p>` : ''}
             <table><thead><tr><th>SKU</th><th>${escapeHtml(vi ? 'Số lượng' : 'Qty')}</th><th>${escapeHtml(vi ? 'Lý do' : 'Reason')}</th></tr></thead><tbody>${rows}</tbody></table>`,
          )
        : openPrintDocument(
            selected.rmaCode,
            `<h1>${escapeHtml(selected.rmaCode)}</h1>
             <p>${escapeHtml(vi ? 'Nhãn trả hàng' : 'Return label')}</p>
             <p>${escapeHtml(statusText)} · ${escapeHtml(typeText)}</p>
             <table><thead><tr><th>SKU</th><th>${escapeHtml(vi ? 'Số lượng' : 'Qty')}</th></tr></thead><tbody>${selected.items
               .map(
                 (item) =>
                   `<tr><td>${escapeHtml(item.sellerSku)}</td><td>${String(item.quantity)}</td></tr>`,
               )
               .join('')}</tbody></table>`,
          )
    if (!printed) {
      showToast(vi ? 'Không mở được hộp thoại in.' : 'Could not open the print dialog.', 'danger')
    }
  }

  /** Phiếu vừa đổi trạng thái: nhảy sang tab trạng thái mới và giữ đúng phiếu đó đang chọn. */
  async function followToStatus(updated: ReturnRequest): Promise<void> {
    setSelectedId(updated.id)
    if (statusFilter !== 'all' && statusFilter !== updated.status) {
      setStatusFilter(updated.status as StatusFilter)
      return
    }
    await load()
  }

  async function onApprove(): Promise<void> {
    if (!selected || selected.status !== 'requested') return
    setBusy(true)
    try {
      const updated = await approveReturn(selected.id, {
        expected_version: selected.version,
        note: actionNote.trim() || undefined,
      })
      showToast(vi ? 'Đã duyệt phiếu trả hàng.' : 'Return request approved.')
      setActionNote('')
      await followToStatus(updated)
    } catch (err: unknown) {
      showToast(formatApiError(err), 'danger')
    } finally {
      setBusy(false)
    }
  }

  async function onReject(): Promise<void> {
    if (!selected || selected.status !== 'requested') return
    const note = actionNote.trim()
    if (note.length < 3) {
      showToast(
        vi
          ? 'Từ chối cần ghi lý do (tối thiểu 3 ký tự).'
          : 'Reject requires a note (min 3 characters).', 'warning')
      return
    }
    setBusy(true)
    try {
      const updated = await rejectReturn(selected.id, {
        expected_version: selected.version,
        note,
      })
      showToast(vi ? 'Đã từ chối phiếu trả hàng.' : 'Return request rejected.')
      setActionNote('')
      await followToStatus(updated)
    } catch (err: unknown) {
      showToast(formatApiError(err), 'danger')
    } finally {
      setBusy(false)
    }
  }

  async function onCancelSlip(): Promise<void> {
    if (!selected || selected.status !== 'awaiting_receipt') return
    const note = actionNote.trim()
    if (!note) {
      showToast(vi ? 'Hủy phiếu phải ghi lý do.' : 'Cancel requires a reason.', 'warning')
      return
    }
    setBusy(true)
    try {
      const updated = await cancelReturn(selected.id, {
        expected_version: selected.version,
        note,
      })
      showToast(vi ? 'Đã hủy phiếu.' : 'Slip canceled.')
      setActionNote('')
      await followToStatus(updated)
    } catch (err: unknown) {
      showToast(formatApiError(err), 'danger')
    } finally {
      setBusy(false)
    }
  }

  async function onRecreateReplacement(): Promise<void> {
    if (!selected) return
    setBusy(true)
    try {
      await createReplacementReturn(selected.id)
      showToast(
        vi
          ? 'Đã tạo lại đơn thay thế. Nhóm đơn mới đi luồng lấy hàng.'
          : 'Replacement order created. The new group enters picking.',
      )
      await load()
    } catch (err: unknown) {
      showToast(formatApiError(err), 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-transparent">
      <PortalTopBar
        breadcrumbs={
          shell === 'admin'
            ? [
                { label: 'OptiPackAI', to: '/app/admin' },
                { label: vi ? 'Quản trị' : 'Admin', to: '/app/admin' },
                { label: vi ? 'Trả hàng' : 'Returns' },
              ]
            : [
                { label: 'OptiPackAI', to: '/app' },
                { label: vi ? 'Trả hàng' : 'Returns' },
              ]
        }
      />

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto portal-gutter py-6">
        <div className="mx-auto flex h-full w-full max-w-7xl flex-col">
          <PageHeader
            className="mb-4"
            title={vi ? 'Phiếu trả hàng' : 'Return requests'}
            description={
              vi
                ? 'Duyệt phiếu khách gửi và theo dõi hàng hãng đang hoàn về. Kho nhận và kiểm hàng ở màn Kho.'
                : 'Review customer slips and follow parcels the carrier is returning. Warehouse staff receive and inspect on Warehouse.'
            }
          />

          <div
            className={cn(
              'flex min-h-0 flex-1 flex-col gap-4',
              selected ? 'lg:flex-row lg:items-stretch' : '',
            )}
          >
          <section
            className={cn(
              'owner-panel flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg',
              selected ? 'min-h-[28rem]' : '',
            )}
          >
            <div className="flex flex-col gap-3 border-b border-line px-4 py-3">
              <Tabs
                value={statusFilter}
                onValueChange={(next) => setStatusFilter(next as StatusFilter)}
                className="min-w-0 gap-0"
              >
                <TabsList
                  variant="segmented"
                  aria-label={vi ? 'Lọc trạng thái phiếu' : 'Filter slip status'}
                >
                  {STATUS_FILTERS.map((id) => {
                    const label =
                      id === 'all'
                        ? { vi: 'Tất cả', en: 'All' }
                        : id === 'carrier_returning'
                          ? { vi: 'Hãng đang hoàn về', en: 'Carrier returns' }
                          : RETURN_STATUS_LABELS[id]
                    return (
                      <TabsTrigger
                        key={id}
                        value={id}
                        className="text-xs"
                        count={id === 'carrier_returning' && carrierReturns.length > 0 ? carrierReturns.length : undefined}
                        countTone="warning"
                      >
                        {label ? (vi ? label.vi : label.en) : id}
                      </TabsTrigger>
                    )
                  })}
                </TabsList>
              </Tabs>
              <div className="flex items-center gap-2">
                <div className={cn('relative w-full sm:max-w-xs', carrierMode && 'hidden')}>
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
                  <Input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={vi ? 'Tìm mã RMA / SKU...' : 'Search RMA / SKU...'}
                    aria-label={vi ? 'Tìm mã RMA hoặc SKU' : 'Search RMA or SKU'}
                    className="w-full pr-3 pl-8"
                  />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  className="ml-auto h-9 shrink-0 gap-1.5 px-2.5 text-xs"
                  onClick={() => void load()}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {vi ? 'Tải lại' : 'Refresh'}
                </Button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-auto">
              {carrierMode ? (
                <CarrierReturningPanel
                  shipments={carrierReturns}
                  loading={carrierLoading}
                  error={carrierError}
                  vi={vi}
                  canOpenWarehouse={canOpenWarehouse}
                  onOpenWarehouse={() => navigate('/app/warehouse?tab=returns')}
                  reasonLabels={reasonLabels}
                />
              ) : loading ? (
                <LoadingSkeleton label={vi ? 'Đang tải…' : 'Loading…'} rows={6} className="p-4" />
              ) : error ? (
                <div className="m-4 rounded-lg border border-danger/40 bg-danger-soft px-4 py-3 text-sm text-danger">
                  {error}
                </div>
              ) : visibleItems.length === 0 ? (
                <EmptyState
                  className="justify-center border-0 py-16"
                  title={emptyCopy.title}
                  description={emptyCopy.description}
                  action={
                    emptyCopy.action === 'show-all' ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setStatusFilter('all')}
                      >
                        {vi ? 'Xem tất cả phiếu' : 'View all slips'}
                      </Button>
                    ) : emptyCopy.action === 'clear-search' ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setQuery('')}
                      >
                        {vi ? 'Xóa tìm kiếm' : 'Clear search'}
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <Table className="w-full min-w-[640px] text-left text-sm">
                  <TableHeader className="sticky top-0 z-10 border-b border-line bg-surface-alt/95">
                    <TableRow className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                      <TableHead className="px-4 py-3">RMA</TableHead>
                      <TableHead className="px-3 py-3">{vi ? 'Loại' : 'Type'}</TableHead>
                      <TableHead className="px-3 py-3">{vi ? 'Trạng thái' : 'Status'}</TableHead>
                      <TableHead className="px-3 py-3">{vi ? 'Nhóm đơn' : 'Group'}</TableHead>
                      <TableHead className="px-3 py-3 text-right whitespace-nowrap">{vi ? 'Tiền hoàn' : 'Refund'}</TableHead>
                      <TableHead className="px-4 py-3">{vi ? 'Tạo lúc' : 'Created'}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="divide-y divide-line">
                    {queuePaging.pagedItems.map((row) => {
                      const selectedRow = selected?.id === row.id
                      const typeLabel = RETURN_TYPE_LABELS[row.type]
                      return (
                        <TableRow
                          key={row.id}
                          onClick={() => setSelectedId(row.id)}
                          className={cn(
                            'cursor-pointer transition-colors',
                            selectedRow
                              ? 'bg-primary-soft'
                              : 'hover:bg-surface-alt/80',
                          )}
                        >
                          <TableCell className="px-4 py-3 font-mono text-xs font-semibold">
                            {displayRef(row.rmaCode)}
                          </TableCell>
                          <TableCell className="px-3 py-3 text-xs">
                            {typeLabel
                              ? vi
                                ? typeLabel.vi
                                : typeLabel.en
                              : row.type}
                          </TableCell>
                          <TableCell className="px-3 py-3">
                            <StatusBadge domain="return" status={row.status} locale={vi ? 'vi' : 'en'} />
                          </TableCell>
                          <TableCell className="px-3 py-3 font-mono text-xs text-ink-muted">
                            {displayRef(row.orderGroupCode)}
                          </TableCell>
                          <TableCell className="px-3 py-3 text-right text-xs whitespace-nowrap tabular-nums">
                            {typeof row.refundAmount === 'number' ? (
                              <>
                                <span className="block text-sm font-semibold text-ink">{formatCurrency(row.refundAmount)}</span>
                                <span className={row.refundState === 'refunded' ? 'text-success' : 'text-ink-muted'}>
                                  {RETURN_REFUND_LABELS[row.refundState ?? 'none'][vi ? 'vi' : 'en']}
                                </span>
                              </>
                            ) : (
                              <span className="text-ink-subtle">—</span>
                            )}
                          </TableCell>
                          <TableCell className="px-4 py-3 text-xs text-ink-muted">
                            {row.createdAt
                              ? formatDateTime(row.createdAt)
                              : '—'}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              )}
            </div>
            {!carrierMode && !loading && visibleItems.length > 0 ? (
              <QueuePaginationBar
                vi={vi}
                className="border-t border-line px-4 py-2"
                rangeStart={queuePaging.rangeStart}
                rangeEnd={queuePaging.rangeEnd}
                total={queuePaging.total}
                page={queuePaging.page}
                totalPages={queuePaging.totalPages}
                onPrev={() => queuePaging.setPage((p) => Math.max(1, p - 1))}
                onNext={() =>
                  queuePaging.setPage((p) =>
                    Math.min(queuePaging.totalPages, p + 1),
                  )
                }
              />
            ) : null}
          </section>

          {selected ? (
          <aside className="owner-panel flex min-h-[28rem] w-full shrink-0 flex-col overflow-hidden rounded-lg lg:w-80">
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
                <div className="-mx-4 -mt-4 mb-4 rounded-t-lg border-b border-line bg-surface-alt p-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-primary">
                    {vi ? 'Chi tiết phiếu' : 'Request detail'}
                  </p>
                  <h2 className="mt-1 font-mono text-lg font-bold text-ink">
                    {selected.rmaCode}
                  </h2>
                  {selected.source === 'marketplace' ? (
                    <p className="mt-1 text-xs text-ink-muted">
                      {vi ? 'Khách tự yêu cầu trên ' : 'Requested by the customer on '}
                      {platformName(selected.platform) || 'website'}
                      {selected.externalRef ? ` · #${selected.externalRef}` : ''}
                    </p>
                  ) : null}
                </div>

                <dl className="space-y-2 rounded-lg border border-line bg-surface-sunken/50 p-3 text-sm">
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-subtle">{vi ? 'Trạng thái' : 'Status'}</dt>
                    <dd>
                      <StatusBadge domain="return" status={selected.status} locale={vi ? 'vi' : 'en'} />
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-subtle">{vi ? 'Loại' : 'Type'}</dt>
                    <dd className="text-right text-xs font-medium">
                      {RETURN_TYPE_LABELS[selected.type]
                        ? vi
                          ? RETURN_TYPE_LABELS[selected.type]!.vi
                          : RETURN_TYPE_LABELS[selected.type]!.en
                        : selected.type}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-subtle">{vi ? 'Nhóm đơn' : 'Group'}</dt>
                    <dd className="font-mono text-xs">{displayRef(selected.orderGroupCode)}</dd>
                  </div>
                </dl>

                <RefundSummary slip={selected} vi={vi} />

                {selected.customerNote ? (
                  <p className="rounded-lg border border-line bg-surface-alt/60 px-3 py-2 text-xs text-ink">
                    <span className="font-semibold">
                      {vi ? 'Ghi chú khách: ' : 'Customer note: '}
                    </span>
                    {selected.customerNote}
                  </p>
                ) : null}

                {selected.exchangeItems.length > 0 ? (
                  <div>
                    <p className="mb-1.5 text-xs font-semibold text-ink">
                      {vi ? 'Đổi sang' : 'Exchange for'}
                    </p>
                    <ul className="space-y-1">
                      {selected.exchangeItems.map((item) => (
                        <li key={item.sellerSku} className="text-xs">
                          <span className="font-mono font-semibold">{item.sellerSku}</span>
                          <span className="text-ink-muted"> × {item.quantity}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {selected.replacementStatus ? (
                  <p className="rounded-lg border border-line px-3 py-2 text-xs">
                    <span className="font-semibold">
                      {vi ? 'Đơn thay thế: ' : 'Replacement: '}
                    </span>
                    {selected.replacementStatus}
                    {selected.replacementGroupCode
                      ? ` · ${displayRef(selected.replacementGroupCode)}`
                      : ''}
                    {selected.replacementError
                      ? ` — ${selected.replacementError}`
                      : ''}
                  </p>
                ) : null}

                {selected.type === 'exchange' &&
                selected.status === 'closed' &&
                selected.replacementStatus === 'failed' ? (
                  <Button
                    type="button"
                    className="w-full"
                    disabled={busy}
                    onClick={() => void onRecreateReplacement()}
                  >
                    {busy ? (
                      <Spinner label="" className="size-3.5" />
                    ) : null}
                    {vi ? 'Tạo lại đơn thay thế' : 'Recreate replacement'}
                  </Button>
                ) : null}

                <div>
                  <p className="mb-1.5 text-xs font-semibold text-ink">
                    {vi ? 'Sản phẩm' : 'Items'}
                  </p>
                  <ul className="space-y-1.5">
                    {selected.items.map((item) => (
                      <li
                        key={`${item.sellerSku}-${item.reasonCode}`}
                        className="rounded-lg border border-line px-2.5 py-2 text-xs"
                      >
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="min-w-0 text-sm font-semibold text-ink">
                            {item.name ?? <span className="font-mono">{item.sellerSku}</span>}
                          </span>
                          {typeof item.refundAmount === 'number' ? (
                            <span className="shrink-0 font-semibold tabular-nums text-ink">{formatCurrency(item.refundAmount)}</span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-ink-muted">
                          {item.variation ? `${item.variation} · ` : ''}
                          {typeof item.unitPrice === 'number' ? `${formatCurrency(item.unitPrice)} ` : ''}× {item.quantity}
                        </p>
                        {item.name ? <p className="mt-0.5 font-mono text-ink-subtle">{item.sellerSku}</p> : null}
                        {item.reasonLabel ? (
                          <p className="mt-1 text-ink-muted">
                            {vi ? 'Lý do: ' : 'Reason: '}
                            {item.reasonLabel}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>

                {selected.status === 'awaiting_receipt' || selected.status === 'received' ? (
                  <div className="space-y-2 border-t border-line pt-3">
                    <p className="text-xs font-semibold text-ink">
                      {vi ? 'Bước tiếp theo' : 'Next step'}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {selected.status === 'awaiting_receipt'
                        ? vi
                          ? 'Kho nhận hàng ở tab Hoàn hàng, mục Chờ nhận.'
                          : 'The warehouse receives the goods in Returns, To receive.'
                        : vi
                          ? 'Kho kiểm hàng và thùng ở tab Hoàn hàng, mục Chờ kiểm.'
                          : 'The warehouse inspects goods and packaging in Returns, To inspect.'}
                    </p>
                    {canOpenWarehouse ? (
                      <Button
                        type="button"
                        className="w-full"
                        onClick={() => navigate('/app/warehouse?tab=returns')}
                      >
                        {vi ? 'Xác nhận hoàn hàng' : 'Confirm return'}
                      </Button>
                    ) : null}
                  </div>
                ) : null}

                {canCancelSlip && selected.status === 'awaiting_receipt' ? (
                  <div className="space-y-2 border-t border-line pt-3">
                    <label className="block text-xs font-medium text-ink">
                      {vi ? 'Lý do hủy phiếu' : 'Cancel reason'}
                    </label>
                    <Textarea
                      value={actionNote}
                      onChange={(e) => setActionNote(e.target.value)}
                      rows={3}
                      className="w-full"
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      className="w-full gap-1.5 border-danger/40 text-danger hover:bg-danger-soft"
                      disabled={busy}
                      onClick={() => void onCancelSlip()}
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      {vi ? 'Hủy phiếu' : 'Cancel slip'}
                    </Button>
                  </div>
                ) : null}

                {selected.status === 'requested' && !canDecide ? (
                  <p className="flex items-start gap-1.5 border-t border-line pt-3 text-xs text-ink-muted">
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                    {vi
                      ? 'Chờ chủ shop duyệt. Bạn sẽ nhận hàng khi phiếu chuyển sang Chờ nhận hàng.'
                      : 'Waiting for the store owner to decide. You receive the goods once the slip moves to Awaiting receipt.'}
                  </p>
                ) : selected.status === 'requested' ? (
                  <div className="space-y-2 border-t border-line pt-3">
                    <label className="block text-xs font-medium text-ink">
                      {vi ? 'Ghi chú duyệt / lý do từ chối' : 'Approve note / reject reason'}
                    </label>
                    <Textarea
                      value={actionNote}
                      onChange={(e) => setActionNote(e.target.value)}
                      rows={3}
                      placeholder={
                        vi
                          ? 'Không bắt buộc khi duyệt. Từ chối: phải ghi lý do (tối thiểu 3 ký tự)'
                          : 'Optional when approving. Reject: a reason is required (at least 3 characters)'
                      }
                      className="w-full"
                    />
                    <div className="flex flex-col gap-2">
                      <Button
                        type="button"
                        className="w-full gap-1.5 bg-success text-on-primary hover:bg-success"
                        disabled={busy}
                        onClick={() => void onApprove()}
                      >
                        {busy ? (
                          <Spinner label="" className="size-3.5" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        {vi ? 'Duyệt' : 'Approve'}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        className="w-full gap-1.5 border-danger/40 text-danger hover:bg-danger-soft"
                        disabled={busy}
                        onClick={() => void onReject()}
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        {vi ? 'Từ chối' : 'Reject'}
                      </Button>
                    </div>
                    <p className="flex items-start gap-1.5 text-xs text-ink-subtle">
                      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                      {vi
                        ? 'Người tạo phiếu không tự duyệt được, cần chủ shop khác duyệt.'
                        : 'The slip creator cannot approve it; another store owner must.'}
                    </p>
                  </div>
                ) : selected.decisionNote ? (
                  <p className="rounded-lg border border-line px-3 py-2 text-xs">
                    <span className="font-semibold">
                      {vi ? 'Quyết định: ' : 'Decision: '}
                    </span>
                    {selected.decisionNote}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-col gap-2 border-t border-line p-4">
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full gap-1.5"
                  onClick={() => printCurrentSlip('slip')}
                >
                  <Printer className="h-3.5 w-3.5" />
                  {vi ? 'In phiếu trả hàng' : 'Print RMA slip'}
                </Button>
                <Button variant="primary" onClick={() => printCurrentSlip('label')} className="w-full">
                  <Printer className="h-3.5 w-3.5" />
                  {vi ? 'In nhãn trả hàng' : 'Print return label'}
                </Button>
              </div>
          </aside>
          ) : null}
          </div>
        </div>
      </div>

    </div>
  )
}
