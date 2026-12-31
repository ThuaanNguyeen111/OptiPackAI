import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { RefreshCw, Search } from 'lucide-react'
import { RETURN_STATUS_LABELS, type RedeliverInput, type ReturnRequest, type ReturnTab } from '@optipack/ops-core/returns'
import {
  approveReturn,
  cancelReturn,
  createReplacementReturn,
  declineReturnOrder,
  getReturn,
  listReturnReasons,
  listReturns,
  redeliverReturn,
  rejectReturn,
  renewReturnOrder,
  restockReturn,
  setReturnShippingFee,
} from '../api/returns.api'
import { listFailureReasonCodes, listShipments } from '../api/shipments.api'
import { LoadBlock } from '../components/dashboard/LoadBlock'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { CarrierReturningPanel } from '../components/returns/CarrierReturningPanel'
import { LostParcelsTab } from '../components/returns/LostParcelsTab'
import { ReturnDrawer, type ReturnDecision } from '../components/returns/ReturnDrawer'
import { ReturnsTable, ReturnsTotals } from '../components/returns/ReturnsTable'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { Input } from '../components/ui/Input'
import { PageHeader } from '../components/ui/PageHeader'
import { Pagination } from '../components/ui/Pagination'
import { Select } from '../components/ui/Select'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/Tabs'
import { useToast } from '../components/ui/toast-context'
import type { NoticeTone } from '../components/ui/tone-styles'
import { useAuth } from '../context/use-auth'
import { usePortal } from '../context/use-portal'
import { useLoad } from '../hooks/useLoad'
import { formatApiError } from '../lib/api'
import { cn } from '../lib/cn'
import { printReturnSlip } from '../lib/print-return-slip'
import { canAccessPath } from '../lib/rbac'
import { returnsEmptyCopy } from '../lib/returns-empty-copy'
import {
  createdRangeInvalid,
  readReturnsView,
  RETURNS_TABS,
  returnsQuery,
  SLIP_STATUSES,
  tabForStatus,
  type CreatedPreset,
  type ReturnsTab,
  type ReturnsView,
  type StatusChoice,
} from '../lib/returns-view'
import { UserRole } from '../types/auth'

const PAGE_SIZES = [10, 20, 50]
const SEARCH_DELAY_MS = 350
const NO_FILTER = {}

const TAB_LABELS: Record<ReturnsTab, { vi: string; en: string }> = {
  all: { vi: 'Tất cả', en: 'All' },
  need_action: { vi: 'Cần xử lý', en: 'Needs action' },
  warehouse: { vi: 'Kho đang xử lý', en: 'At the warehouse' },
  done: { vi: 'Đã xong', en: 'Done' },
  lost: { vi: 'Kiện mất, hỏng', en: 'Lost parcels' },
}

const EMPTY_TABS: Record<ReturnTab, { vi: string; en: string }> = {
  need_action: { vi: 'Không có phiếu nào cần xử lý', en: 'Nothing needs action' },
  warehouse: { vi: 'Kho không có phiếu nào đang xử lý', en: 'Nothing at the warehouse' },
  done: { vi: 'Chưa có phiếu nào xong', en: 'No finished slips yet' },
}

const loadSlip = ({ id }: { id: string }): Promise<ReturnRequest> => getReturn(id)

async function loadCarrierReturns() {
  const [shipments, reasons] = await Promise.all([
    listShipments({ status: 'returning_to_warehouse', limit: 100 }),
    listFailureReasonCodes().catch(() => []),
  ])
  return {
    shipments: shipments.items,
    reasonLabels: Object.fromEntries(reasons.map((reason) => [reason.code, reason.label])),
  }
}

/** Ghi vào địa chỉ; chuỗi rỗng, null là bỏ khỏi địa chỉ. */
type Patch = Partial<Record<keyof ReturnsView | 'groupId', string | null>>

export function ReturnsPage({
  shell = 'portal',
}: {
  shell?: 'portal' | 'admin'
} = {}) {
  const { locale } = usePortal()
  const { session, features } = useAuth()
  const navigate = useNavigate()
  const vi = locale === 'vi'
  const lang = vi ? 'vi' : 'en'
  // AOFP-336 — duyệt / từ chối / hủy phiếu: chỉ Admin + chủ shop (BE trả 403 cho vai trò khác).
  const canDecide =
    session?.role === UserRole.ADMIN || session?.role === UserRole.STORE_OWNER
  // Tiền lỗ và kiện mất, hỏng: BE cũng chỉ gửi cho hai vai trò này.
  const seesMoney = canDecide
  // Nhận và kiểm hàng làm ở màn kho, không phải ở trang này.
  const canOpenWarehouse = Boolean(session && canAccessPath(session.role, '/app/warehouse', features))

  const [searchParams, setSearchParams] = useSearchParams()
  const view = useMemo(() => readReturnsView(searchParams, seesMoney), [searchParams, seesMoney])
  const patch = useCallback(
    (changes: Patch) => {
      setSearchParams(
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
    },
    [setSearchParams],
  )

  // Ô tìm: chờ ngừng gõ rồi mới ghi vào địa chỉ và gọi API.
  const [draft, setDraft] = useState(view.q)
  const [seenQ, setSeenQ] = useState(view.q)
  if (seenQ !== view.q) {
    setSeenQ(view.q)
    if (draft.trim() !== view.q.trim()) setDraft(view.q)
  }
  useEffect(() => {
    if (draft.trim() === view.q) return
    const timer = window.setTimeout(() => patch({ q: draft.trim(), page: null }), SEARCH_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [draft, view.q, patch])

  const [pageSize, setPageSize] = useState(20)
  const { tab, status, q, reason, created, from, to, sort, page } = view
  const badRange = createdRangeInvalid(view)
  const query = useMemo(
    () =>
      badRange
        ? null
        : returnsQuery({ tab, status, q, reason, created, from, to, sort, page, slip: null }, pageSize, new Date()),
    [badRange, tab, status, q, reason, created, from, to, sort, page, pageSize],
  )
  const list = useLoad(listReturns, query)
  const carrier = useLoad(loadCarrierReturns, NO_FILTER)
  const reasons = useLoad(listReturnReasons, NO_FILTER)
  const [lostReload, setLostReload] = useState(0)

  const slipId = view.slip
  const slipQuery = useMemo(() => (slipId ? { id: slipId } : null), [slipId])
  const detail = useLoad(loadSlip, slipQuery)
  /** Phiếu máy chủ vừa trả về sau thao tác, dùng tới khi bản đầy đủ tải lại xong. */
  const [saved, setSaved] = useState<ReturnRequest | null>(null)
  const [decidedId, setDecidedId] = useState<string | null>(null)
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  const { toast: pushToast } = useToast()
  const showToast = useCallback(
    (message: string, tone: NoticeTone = 'success') => pushToast({ message, tone }),
    [pushToast],
  )

  const data = list.data
  const counts = data?.counts ?? null
  const items = data?.items ?? []
  const carrierMode = status === 'carrier_returning'
  const carrierParcels = (carrier.data?.shipments ?? []).reduce((sum, shipment) => sum + Math.max(1, shipment.carrierParcels?.length ?? 0), 0)
  const totalPages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1

  const full = detail.data?.id === slipId ? detail.data : null
  const slip: ReturnRequest | null = !slipId
    ? null
    : saved?.id === slipId && detail.loading
      ? { ...saved, timeline: full?.timeline ?? [], orderCodes: saved.orderCodes?.length ? saved.orderCodes : full?.orderCodes }
      : (full ?? items.find((row) => row.id === slipId) ?? null)
  const index = items.findIndex((row) => row.id === slipId)

  const refresh = useCallback(() => {
    list.retry()
    carrier.retry()
    detail.retry()
    setLostReload((n) => n + 1)
  }, [list, carrier, detail])

  // Phiếu cuối của trang cuối vừa rời danh sách: lùi về trang còn dữ liệu.
  useEffect(() => {
    if (list.loading || !data || data.total === 0 || page <= totalPages) return
    const timer = window.setTimeout(() => patch({ page: String(totalPages) }), 0)
    return () => window.clearTimeout(timer)
  }, [list.loading, data, page, totalPages, patch])

  // Mở từ trang Nhóm đơn (?groupId=): mở phiếu mới nhất của nhóm, ở đúng tab của phiếu.
  // Nhóm không có phiếu (hàng do hãng hoàn về) → sang trang Vận chuyển, đúng vận đơn của nhóm.
  const urlGroupId = searchParams.get('groupId')
  useEffect(() => {
    if (!urlGroupId) return
    let cancelled = false
    void listReturns({ order_group_id: urlGroupId, limit: 20 })
      .then((res) => {
        if (cancelled) return
        const found = res.items[0]
        if (found) {
          patch({ groupId: null, status: null, q: null, page: null, tab: found.tab ?? null, slip: found.id })
        } else if (session && canAccessPath(session.role, '/app/shipping', features)) {
          navigate(`/app/shipping?groupId=${encodeURIComponent(urlGroupId)}`, { replace: true })
        } else {
          patch({ groupId: null, tab: 'warehouse', status: 'carrier_returning' })
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return
        showToast(formatApiError(err), 'danger')
        patch({ groupId: null })
      })
    return () => {
      cancelled = true
    }
  }, [urlGroupId, session, features, navigate, patch, showToast])

  const opener = useRef<string | null>(null)
  function openSlip(id: string): void {
    opener.current = id
    setDecidedId(null)
    patch({ slip: id })
  }
  function closeSlip(): void {
    const id = slipId ?? opener.current
    setDecidedId(null)
    patch({ slip: null })
    // Trả bàn phím về đúng dòng của phiếu vừa xem, kể cả khi đã bấm sang phiếu khác.
    window.setTimeout(() => {
      document.querySelector<HTMLElement>(`[data-slip="${CSS.escape(id ?? '')}"]`)?.focus()
    }, 0)
  }

  async function decide(decision: ReturnDecision): Promise<void> {
    if (!slip) return
    const note = (notes[slip.id] ?? '').trim()
    const call = { approve: approveReturn, reject: rejectReturn, cancel: cancelReturn }[decision]
    setBusy(true)
    try {
      const updated = await call(slip.id, { expected_version: slip.version, note: note || undefined })
      showToast(
        {
          approve: vi ? 'Đã duyệt phiếu trả hàng.' : 'Return request approved.',
          reject: vi ? 'Đã từ chối phiếu trả hàng.' : 'Return request rejected.',
          cancel: vi ? 'Đã hủy phiếu.' : 'Slip canceled.',
        }[decision],
      )
      setNotes((before) => ({ ...before, [updated.id]: '' }))
      setSaved(updated)
      setDecidedId(updated.id)
      // Phiếu vừa đổi trạng thái: sang tab mới của phiếu và giữ đúng phiếu đó đang mở.
      if (tab !== 'all' || status) patch({ tab: updated.tab ?? null, status: null, page: null })
    } catch (err: unknown) {
      showToast(formatApiError(err), 'danger')
    } finally {
      setBusy(false)
      refresh()
    }
  }

  async function recreate(): Promise<void> {
    if (!slip) return
    setBusy(true)
    try {
      setSaved(await createReplacementReturn(slip.id))
      showToast(
        vi
          ? 'Đã tạo lại đơn thay thế. Nhóm đơn mới đi luồng lấy hàng.'
          : 'Replacement order created. The new group enters picking.',
      )
    } catch (err: unknown) {
      showToast(formatApiError(err), 'danger')
    } finally {
      setBusy(false)
      refresh()
    }
  }

  /** Việc trên kiện giao thất bại: xong thì đóng ngăn, phiếu đã sang tab khác. `run` trả câu báo. */
  async function handleParcel(run: (current: ReturnRequest) => Promise<{ message: string; tone?: NoticeTone }>): Promise<void> {
    if (!slip) return
    setBusy(true)
    try {
      const { message, tone } = await run(slip)
      showToast(message, tone)
      closeSlip()
    } catch (err: unknown) {
      showToast(formatApiError(err), 'danger')
    } finally {
      setBusy(false)
      refresh()
    }
  }

  const redeliver = (input: RedeliverInput) =>
    handleParcel(async (current) => {
      const { bookingError } = await redeliverReturn(current.id, input)
      return bookingError
        ? {
            message: vi
              ? `Đã lưu giao lại nhưng hãng chưa nhận vận đơn: ${bookingError}. Điều phối tạo lại ở trang Giao hàng.`
              : `Saved, but the carrier has not accepted the shipment: ${bookingError}. Create it again on the Shipping page.`,
            tone: 'warning',
          }
        : { message: vi ? 'Đã tạo vận đơn giao lại.' : 'Redelivery shipment created.' }
    })
  const restock = () =>
    handleParcel(async (current) => {
      await restockReturn(current.id, current.version)
      return { message: vi ? 'Đã chuyển kho kiểm hàng.' : 'Sent to the warehouse for inspection.' }
    })
  const createOrder = (total: number) =>
    handleParcel(async (current) => {
      const updated = await renewReturnOrder(current.id, { expected_version: current.version, customer_agreed: true, expected_total: total })
      const code = updated.newOrder?.code
      return { message: vi ? `Đã tạo đơn mới${code ? ` ${code}` : ''}.` : `New order${code ? ` ${code}` : ''} created.` }
    })
  const declineOrder = () =>
    handleParcel(async (current) => {
      await declineReturnOrder(current.id, current.version)
      return { message: vi ? 'Đã hủy phần hàng này.' : 'These items were canceled.' }
    })

  async function saveFee(amount: number | null, note: string): Promise<void> {
    if (!slip) return
    setSaved(await setReturnShippingFee(slip.id, { amount_vnd: amount, note: note || undefined }))
    showToast(
      amount === null
        ? vi ? 'Phí vận chuyển chuyến về đã quay về số ước tính.' : 'Return shipping fee is back to the estimate.'
        : vi ? 'Đã lưu Phí vận chuyển chuyến về.' : 'Return shipping fee saved.',
    )
    refresh()
  }

  async function openNextToDo(): Promise<void> {
    try {
      const next = (await listReturns({ tab: 'need_action', sort: 'newest', limit: 1 })).items[0]
      if (!next) return
      setDecidedId(null)
      patch({ tab: 'need_action', status: null, q: null, reason: null, created: null, from: null, to: null, page: null, slip: next.id })
      setDraft('')
    } catch (err: unknown) {
      showToast(formatApiError(err), 'danger')
    }
  }

  const filtered = Boolean(q || reason || created || (status && !carrierMode))
  const clearFilters = (): void => {
    setDraft('')
    patch({ tab: null, status: null, q: null, reason: null, created: null, from: null, to: null, page: null })
  }

  const tabCount = (id: ReturnsTab): number | string | undefined => {
    if (id === 'lost' || !counts) return undefined
    if (id === 'all') return counts.all
    const slips = counts.byTab[id]
    // Vận đơn hãng đang hoàn chưa phải là phiếu nên ghi riêng, không cộng vào.
    if (id === 'warehouse' && carrierParcels > 0) {
      return vi ? `${slips} phiếu, ${carrierParcels} kiện đang về` : `${slips} slips, ${carrierParcels} on the way`
    }
    return slips
  }

  const emptyCopy = q
    ? returnsEmptyCopy({ statusFilter: 'all', query: q, vi })
    : reason || created
      ? {
          title: vi ? 'Không có phiếu khớp bộ lọc' : 'No slip matches the filters',
          description: vi ? 'Đổi lý do hoặc ngày tạo, hoặc xem lại tất cả phiếu.' : 'Change the reason or date, or view all slips.',
          action: 'show-all' as const,
        }
      : status || tab === 'all' || tab === 'lost'
        ? returnsEmptyCopy({ statusFilter: status || 'all', query: '', vi })
        : {
            title: EMPTY_TABS[tab][lang],
            description: vi ? 'Phiếu ở bước khác nằm ở tab khác.' : 'Slips at other steps are in the other tabs.',
            action: 'show-all' as const,
          }

  const carrierPanel = (
    <CarrierReturningPanel
      shipments={carrier.data?.shipments ?? []}
      loading={carrier.loading && !carrier.data}
      error={carrier.error}
      vi={vi}
      canOpenWarehouse={canOpenWarehouse}
      onOpenWarehouse={() => navigate('/app/warehouse?tab=returns')}
      reasonLabels={carrier.data?.reasonLabels ?? {}}
    />
  )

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
        <div className="mx-auto w-full max-w-7xl">
          <PageHeader
            className="mb-4"
            title={vi ? 'Phiếu trả hàng' : 'Return requests'}
            description={
              vi
                ? 'Duyệt phiếu khách gửi, chọn cách xử lý kiện giao chưa tới khách. Kho nhận và kiểm hàng ở màn Kho.'
                : 'Review customer slips and follow parcels the carrier is returning. Warehouse staff receive and inspect on Warehouse.'
            }
            actions={
              <Button variant="secondary" loading={list.loading && data !== null} icon={<RefreshCw />} onClick={refresh}>
                {vi ? 'Tải lại' : 'Refresh'}
              </Button>
            }
          />

          <Tabs value={tab} onValueChange={(next) => patch({ tab: next === 'all' ? null : next, status: null, page: null, slip: null })}>
            <TabsList aria-label={vi ? 'Nhóm phiếu trả hàng' : 'Return slip groups'}>
              {RETURNS_TABS.filter((id) => id !== 'lost' || seesMoney).map((id) => (
                <TabsTrigger key={id} value={id} count={tabCount(id)} countTone={id === 'need_action' && counts?.byTab.need_action ? 'danger' : 'default'}>
                  {TAB_LABELS[id][lang]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          {tab !== 'lost' ? (
            <div className="ret-filters">
              <Input
                type="search"
                prefix={<Search aria-hidden />}
                value={draft}
                maxLength={100}
                onChange={(event) => setDraft(event.target.value)}
                placeholder={vi ? 'Mã phiếu, mã đơn, SKU, tên hàng' : 'Slip, order, SKU or item name'}
                aria-label={vi ? 'Tìm phiếu trả hàng' : 'Search return slips'}
              />
              <Select
                aria-label={vi ? 'Trạng thái phiếu' : 'Slip status'}
                value={status}
                onChange={(next) => {
                  const choice = next as StatusChoice
                  const nextTab = tabForStatus(tab, choice)
                  patch({ status: choice, tab: nextTab === 'all' ? null : nextTab, page: null })
                }}
                options={[
                  { value: '', label: vi ? 'Mọi trạng thái' : 'Any status' },
                  ...SLIP_STATUSES.map((id) => ({ value: id, label: RETURN_STATUS_LABELS[id]?.[lang] ?? id, hint: counts ? String(counts.byStatus[id] ?? 0) : undefined })),
                  { value: 'carrier_returning', label: vi ? 'Hãng đang hoàn về' : 'Carrier returns', hint: carrier.data ? String(carrier.data.shipments.length) : undefined },
                ]}
              />
              <Select
                aria-label={vi ? 'Lý do trả hàng' : 'Return reason'}
                value={reason}
                onChange={(next) => patch({ reason: next, page: null })}
                options={[{ value: '', label: vi ? 'Mọi lý do' : 'Any reason' }, ...(reasons.data ?? []).map((option) => ({ value: option.code, label: option.label }))]}
              />
              <Select
                aria-label={vi ? 'Ngày tạo phiếu' : 'Created date'}
                value={created}
                onChange={(next) => patch({ created: next as CreatedPreset, from: null, to: null, page: null })}
                options={[
                  { value: '', label: vi ? 'Mọi ngày tạo' : 'Any date' },
                  { value: '7', label: vi ? 'Tạo trong 7 ngày' : 'Last 7 days' },
                  { value: '30', label: vi ? 'Tạo trong 30 ngày' : 'Last 30 days' },
                  { value: 'custom', label: vi ? 'Chọn ngày tạo' : 'Pick dates' },
                ]}
              />
              {seesMoney ? (
                <Select
                  aria-label={vi ? 'Sắp xếp' : 'Sort'}
                  value={sort}
                  onChange={(next) => patch({ sort: next, page: null })}
                  options={[
                    { value: '', label: tab === 'all' ? (vi ? 'Việc cần làm trước' : 'Work first') : vi ? 'Mới nhất trước' : 'Newest first' },
                    { value: 'loss_desc', label: vi ? 'Lỗ nhiều nhất trước' : 'Largest loss first' },
                    { value: 'loss_asc', label: vi ? 'Lỗ ít nhất trước' : 'Smallest loss first' },
                  ]}
                />
              ) : null}
              {created === 'custom' ? (
                <div className="ret-dates">
                  <Input type="date" label={vi ? 'Từ ngày' : 'From'} value={from} max={to || undefined} error={badRange ? (vi ? 'Từ ngày phải trước đến ngày' : 'From must be before to') : undefined} onChange={(event) => patch({ from: event.target.value, page: null })} />
                  <Input type="date" label={vi ? 'Đến ngày' : 'To'} value={to} min={from || undefined} onChange={(event) => patch({ to: event.target.value, page: null })} />
                </div>
              ) : null}
            </div>
          ) : null}

          {slipId && !slip && detail.error ? (
            <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-danger-soft px-4 py-2 text-sm text-danger">
              <span className="min-w-0 flex-1">{detail.error}</span>
              <Button size="sm" variant="secondary" onClick={() => patch({ slip: null })}>{vi ? 'Đóng' : 'Close'}</Button>
            </div>
          ) : null}

          <section className={cn('owner-panel overflow-hidden rounded-lg', tab === 'lost' && 'mt-3')} aria-busy={list.loading}>
            {tab === 'lost' ? (
              <LostParcelsTab vi={vi} reloadKey={lostReload} />
            ) : carrierMode ? (
              carrierPanel
            ) : !data ? (
              badRange ? null : <LoadBlock vi={vi} loading={list.loading} retry={list.retry} title={vi ? 'Chưa tải được phiếu trả hàng' : 'Could not load return slips'} detail={list.error} />
            ) : items.length === 0 ? (
              <EmptyState
                className="border-0 py-16"
                title={emptyCopy.title}
                description={emptyCopy.description}
                action={
                  emptyCopy.action ? (
                    <Button variant="secondary" size="sm" onClick={emptyCopy.action === 'clear-search' ? () => { setDraft(''); patch({ q: null, page: null }) } : clearFilters}>
                      {emptyCopy.action === 'clear-search' ? (vi ? 'Xóa tìm kiếm' : 'Clear search') : vi ? 'Xem tất cả phiếu' : 'View all slips'}
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <>
                <ReturnsTable
                  data={data}
                  vi={vi}
                  seesMoney={seesMoney}
                  grouped={tab === 'all' && !sort}
                  groupCounts={status ? null : (counts?.byTab ?? null)}
                  lossSort={sort || null}
                  onSortLoss={() => patch({ sort: sort === 'loss_desc' ? 'loss_asc' : 'loss_desc', page: null })}
                  openId={slipId}
                  onOpen={openSlip}
                />
                {seesMoney && data.totals ? <ReturnsTotals totals={data.totals} vi={vi} /> : null}
                <Pagination
                  locale={lang}
                  page={page}
                  totalPages={totalPages}
                  total={data.total}
                  rangeStart={(page - 1) * pageSize + 1}
                  rangeEnd={Math.min(page * pageSize, data.total)}
                  busy={list.loading}
                  pageSize={pageSize}
                  pageSizes={PAGE_SIZES}
                  onPageSizeChange={(size) => {
                    setPageSize(size)
                    patch({ page: null })
                  }}
                  onPageChange={(next) => patch({ page: next === 1 ? null : String(next) })}
                />
              </>
            )}
          </section>

          {tab === 'warehouse' && !carrierMode && !filtered && (carrierParcels > 0 || carrier.error) ? (
            <section className="owner-panel mt-5 overflow-hidden rounded-lg">
              <h2 className="px-4 pt-4 text-base font-bold text-ink">
                {vi ? `Hãng đang hoàn về, ${carrierParcels} kiện` : `Carrier returns, ${carrierParcels} parcels`}
              </h2>
              {carrierPanel}
            </section>
          ) : null}
        </div>
      </div>

      {slip ? (
        <ReturnDrawer
          slip={slip}
          vi={vi}
          loading={detail.loading}
          error={detail.error}
          onRetry={detail.retry}
          canDecide={canDecide}
          canOpenWarehouse={canOpenWarehouse}
          busy={busy}
          note={notes[slip.id] ?? ''}
          onNote={(note) => setNotes((before) => ({ ...before, [slip.id]: note }))}
          position={index < 0 ? null : { index, count: items.length }}
          onStep={(offset) => {
            const next = items[index + offset]
            if (next) openSlip(next.id)
          }}
          onClose={closeSlip}
          onDecide={(decision) => void decide(decision)}
          onRecreate={() => void recreate()}
          onRedeliver={(input) => void redeliver(input)}
          onRestock={() => void restock()}
          onNewOrder={(total) => void createOrder(total)}
          onDeclineOrder={() => void declineOrder()}
          onOpenWarehouse={() => navigate('/app/warehouse?tab=returns')}
          onPrint={(kind) => {
            if (!printReturnSlip(slip, kind, vi)) {
              showToast(vi ? 'Không mở được hộp thoại in.' : 'Could not open the print dialog.', 'danger')
            }
          }}
          onSaveFee={saveFee}
          moreToDo={canDecide && decidedId === slip.id && !list.loading ? (counts?.byTab.need_action ?? 0) : 0}
          onNextToDo={() => void openNextToDo()}
        />
      ) : null}
    </div>
  )
}
