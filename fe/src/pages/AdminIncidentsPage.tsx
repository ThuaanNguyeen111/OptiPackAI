import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Ban, Check, Clock, RefreshCw, Search } from 'lucide-react'
import { getOrderGroupTimeline, listHistory, type HistoryItem } from '../api/history.api'
import { getOrderGroupById, listOpenIncidents, type IncidentReportEntry, type OpenIncident } from '../api/order-groups.api'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { PageHeader } from '../components/ui/PageHeader'
import { Button } from '../components/ui/Button'
import { Badge } from '../components/ui/Badge'
import { Alert } from '../components/ui/Alert'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { Spinner } from '../components/ui/Spinner'
import { Drawer } from '../components/ui/Modal'
import { PhotoThumbs } from '../components/ui/PhotoThumbs'
import { EvidenceButton } from '../components/incidents/IncidentWarning'
import { cleanIncidentDetail } from '../lib/incident-text'
import { Input } from '../components/ui/Input'
import { Select } from '../components/ui/Select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import { usePortal } from '../context/use-portal'
import { formatApiError } from '../lib/api'
import { formatDateTime } from '../utils/format'

const MISSING_ACTION = 'order_group.missing_reported'
const DAMAGE_ACTION = 'order_group.damage_reported'
const HISTORY_DAYS = 30

type IncidentKind = 'missing' | 'damaged'
type IncidentState = 'open' | 'done'
/** Trạng thái chi tiết để lọc: thiếu hàng chờ quyết định / hàng hỏng chờ lấy món thay / đã giải quyết. */
type StatusKey = 'missing_open' | 'damaged_open' | 'done'

type Incident = {
  id: string
  kind: IncidentKind
  state: IncidentState
  groupId: string | null
  groupLabel: string
  detail: string
  note: string | null
  actor: string | null
  at: string
  photoUrls: string[]
  /** Hàng hỏng chưa giải quyết: mọi lần báo gom chung một sự cố. */
  reports: IncidentReportEntry[]
  /** Mốc bắt đầu lịch sử xử lý (lần báo đầu tiên). */
  startedAt: string | null
}

type StateFilter = 'all' | 'open' | StatusKey
type KindFilter = 'all' | IncidentKind

/** Chữ thường, bỏ dấu để gõ "xanh duong" vẫn tìm ra "XANHDUONG" / "Xanh dương". */
function foldText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
}

/** Tìm theo mã nhóm (cả mã đầy đủ), SKU / chi tiết, ghi chú và người báo. */
function matchesSearch(row: Incident, query: string): boolean {
  if (!query) return true
  const haystack = foldText([row.groupLabel, row.groupId ?? '', row.detail, row.note ?? '', row.actor ?? ''].join(' '))
  return query.split(/\s+/).every((word) => haystack.includes(word))
}

function statusKeyOf(row: Incident): StatusKey {
  if (row.state === 'done') return 'done'
  return row.kind === 'missing' ? 'missing_open' : 'damaged_open'
}

function fromOpen(item: OpenIncident): Incident {
  return {
    id: `open:${item.kind}:${item.groupId}`,
    kind: item.kind,
    state: 'open',
    groupId: item.groupId,
    groupLabel: item.groupCode || item.groupId.slice(-8),
    detail: item.detail,
    note: item.note,
    actor: item.reporterName,
    at: item.reportedAt ?? new Date(0).toISOString(),
    photoUrls: item.photoUrls,
    reports: item.reports,
    startedAt: item.startedAt,
  }
}

function fromHistory(item: HistoryItem): Incident {
  return {
    id: item.id,
    kind: item.action === DAMAGE_ACTION ? 'damaged' : 'missing',
    state: 'done',
    groupId: item.orderGroupId,
    groupLabel: item.entity?.code || (item.orderGroupId ? item.orderGroupId.slice(-8) : '—'),
    detail: item.summary,
    note: null,
    actor: item.actor?.name ?? null,
    at: item.occurredAt,
    photoUrls: item.photoUrls ?? [],
    reports: [],
    startedAt: null,
  }
}

type Resolution = { by: string | null; text: string; at: string; canceled?: boolean } | null

/** Ai đã giải quyết sự cố và giải quyết thế nào, suy ra từ dòng thời gian của nhóm sau lúc báo. */
/** Nhóm đơn đang ở trạng thái hủy theo dữ liệu hiện tại — dùng khi lịch sử thiếu mốc hủy (sự cố cũ). */
type GroupCanceled = { at: string } | null

function findResolution(incident: Incident, after: HistoryItem[], vi: boolean, groupCanceled: GroupCanceled = null): Resolution {
  // Nhóm đơn bị hủy sau lúc báo (khách / sàn hủy hết đơn): không còn gì để quyết định hay lấy món thay.
  const canceled = after.find((i) => i.action === 'order_group.status_changed' && i.toStatus === 'canceled')
  if (canceled || groupCanceled) {
    return {
      by: canceled?.actor?.name ?? (vi ? 'Hệ thống' : 'System'),
      at: canceled?.occurredAt ?? groupCanceled?.at ?? incident.at,
      text: vi ? 'Nhóm đơn đã hủy — không cần xử lý nữa' : 'The order group was canceled — nothing left to handle',
      canceled: true,
    }
  }
  if (incident.kind === 'missing') {
    const hit = after.find((i) => i.action === 'order_group.partial_approved' || i.action === 'order_group.pick_round_restarted' || i.action === 'order_group.missing_resumed')
    if (!hit) return null
    return {
      by: hit.actor?.name ?? null,
      at: hit.occurredAt,
      text:
        hit.action === 'order_group.partial_approved'
          ? vi ? 'Chọn giao phần có sẵn' : 'Chose to ship what is available'
          : hit.action === 'order_group.missing_resumed'
            ? vi ? 'Nhân viên lấy hàng đã lấy bổ sung phần thiếu (trừ thêm tồn kho)' : 'Picker picked the missing part (stock deducted again)'
            : vi ? 'Chọn lấy lại (hủy lượt lấy, nhập lại hàng về kệ)' : 'Chose to pick again',
    }
  }
  const hit = after.find((i) => i.action === 'order_group.status_changed' && i.toStatus === 'picked')
  if (!hit) return null
  // Việc đổi trạng thái sang "đã lấy" do hệ thống ghi (không có người); người làm là người quét món thay.
  const picker =
    hit.actor?.name ??
    [...after].reverse().find((i) => i.action === 'stock.pick' && i.actor && new Date(i.occurredAt) <= new Date(hit.occurredAt))?.actor?.name ??
    null
  return { by: picker, at: hit.occurredAt, text: vi ? 'Lấy xong món thay, nhóm sang bước kế tiếp' : 'Replacement picked, group moved on' }
}

/** Bỏ phần lặp trong câu mô tả của sổ hoạt động: " — Tên người" ở cuối và "(ghi chú)" đi kèm. */
function cleanDetail(incident: Incident): { detail: string; note: string | null } {
  let detail = incident.detail
  let note = incident.note
  if (incident.actor) {
    const at = detail.lastIndexOf(` — ${incident.actor}`)
    if (at >= 0) {
      const tail = detail.slice(at + 3 + incident.actor.length).trim()
      detail = detail.slice(0, at).trim()
      const inParens = /^\((.*)\)$/.exec(tail)
      if (inParens?.[1] && !note) note = inParens[1]
    }
  }
  return { detail, note }
}

/** Rút gọn câu của một mốc: bỏ mã nhóm dài ở đầu ("Nhóm đơn …b378b90a: ..."). */
function cleanStep(summary: string): string {
  return summary.replace(/^Nhóm đơn\s+\S+?:\s*/, '')
}

function DrawerSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{title}</h3>
      {children}
    </section>
  )
}

function IncidentDrawer({ incident, vi, onClose }: { incident: Incident; vi: boolean; onClose: () => void }) {
  const [timeline, setTimeline] = useState<HistoryItem[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [showSystem, setShowSystem] = useState(false)
  const [groupCanceled, setGroupCanceled] = useState<GroupCanceled>(null)

  // Trạng thái hiện tại của nhóm: nhóm đã hủy thì sự cố không còn "chờ" gì, dù lịch sử thiếu mốc hủy.
  // Lỗi tải chỉ bỏ qua — vẫn dựa vào lịch sử như trước.
  useEffect(() => {
    const groupId = incident.groupId
    if (!groupId) return
    let cancelled = false
    void getOrderGroupById(groupId)
      .then((group) => {
        if (!cancelled && group.fulfillmentStatus === 'canceled') setGroupCanceled({ at: group.updatedAt })
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [incident.groupId])

  useEffect(() => {
    const groupId = incident.groupId
    if (!groupId) return
    let cancelled = false
    void getOrderGroupTimeline(groupId)
      .then((res) => {
        if (!cancelled) setTimeline(res.items)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [incident.groupId])

  const reportedAt = new Date(incident.startedAt ?? incident.at).getTime()
  const after = (timeline ?? [])
    .filter((i) => reportedAt <= 0 || new Date(i.occurredAt).getTime() >= reportedAt)
    .sort((a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime())
  // Hủy nhóm có thể xảy ra ở cả sự cố thiếu hàng, nên luôn dò; các trường hợp khác giữ như cũ.
  const found = findResolution(incident, after, vi, groupCanceled)
  const resolution: Resolution =
    incident.state === 'done' || incident.kind === 'damaged' || found?.canceled ? found : null
  // Mốc do người làm + các lần đổi trạng thái là chính; bước tự động của hệ thống (tính kế hoạch, trả hàng về kệ...) gập lại.
  const isSystemStep = (i: HistoryItem) => !i.actor && i.action !== 'order_group.status_changed'
  const systemCount = after.filter(isSystemStep).length
  const steps = showSystem ? after : after.filter((i) => !isSystemStep(i))
  const { detail, note } = cleanDetail(incident)

  const owner =
    incident.kind === 'missing'
      ? vi ? 'Nhân viên lấy hàng xử lý ngay trong danh sách lấy hàng khi có hàng để lấy bổ sung; hoặc nhân viên đóng gói quyết định giao phần có sẵn / lấy lại (đơn AURELLE giao thiếu chờ khách đồng ý tối đa 24 giờ). Admin chỉ xem.' : 'The picker handles it from the picking list once stock is available, or packaging staff decide. Admin is view-only.'
      : vi ? 'Nhân viên lấy hàng bấm "Xử lý" ở dòng sản phẩm hỏng trong danh sách lấy hàng rồi quét món thay (trừ thêm tồn kho). Nếu kệ hết món thay, họ báo thiếu hàng. Admin chỉ xem.' : 'The picker handles it from the picking list and scans the replacement (stock deducted again). Admin is view-only.'
  const open = !resolution

  return (
    <Drawer
      open
      onClose={onClose}
      title={incident.kind === 'missing' ? (vi ? 'Sự cố thiếu hàng' : 'Missing items incident') : (vi ? 'Sự cố hàng hỏng' : 'Damaged items incident')}
      description={`${vi ? 'Nhóm đơn' : 'Group'} ${incident.groupLabel}`}
      closeLabel={vi ? 'Đóng' : 'Close'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{vi ? 'Đóng' : 'Close'}</Button>
        </>
      }
    >
      <div className="space-y-6 text-sm">
        <DrawerSection title={vi ? 'Sự cố' : 'Incident'}>
          <div className="space-y-2 rounded-lg border border-line bg-surface-alt/50 p-3">
            <p className="text-base font-semibold text-ink">{detail}</p>
            {note ? <p className="text-ink-muted">{vi ? 'Ghi chú: ' : 'Note: '}{note}</p> : null}
            <p className="text-xs text-ink-muted">
              {vi ? 'Báo bởi ' : 'Reported by '}<span className="font-medium text-ink">{incident.actor ?? '—'}</span>
              {new Date(incident.at).getTime() > 0 ? ` · ${formatDateTime(incident.at)}` : ''}
            </p>
            {incident.kind === 'damaged' ? (
              incident.reports.length > 0 ? (
                <ul className="space-y-3 border-t border-line pt-3">
                  {incident.reports.map((report, index) => {
                    const cleaned = cleanIncidentDetail(report.detail, report.reporterName, null)
                    return (
                      <li key={`${report.at}:${String(index)}`} className="space-y-1.5">
                        <p className="text-ink">
                          <span className="font-medium">{vi ? `Lần ${String(index + 1)}` : `Report ${String(index + 1)}`}</span>
                          {' · '}{cleaned.detail}
                          {cleaned.note ? <span className="text-ink-muted"> ({cleaned.note})</span> : null}
                        </p>
                        <p className="text-xs text-ink-muted">{report.reporterName ?? '—'} · {formatDateTime(report.at)}</p>
                        {report.photoUrls.length > 0 ? (
                          <PhotoThumbs urls={report.photoUrls} alt={vi ? 'Ảnh hàng hỏng' : 'Damaged item'} size="h-20 w-20" />
                        ) : (
                          <p className="text-xs text-ink-subtle">{vi ? 'Lần này không kèm ảnh.' : 'No photos with this report.'}</p>
                        )}
                      </li>
                    )
                  })}
                </ul>
              ) : incident.photoUrls.length > 0 ? (
                <PhotoThumbs urls={incident.photoUrls} alt={vi ? 'Ảnh hàng hỏng' : 'Damaged item'} size="h-24 w-24" />
              ) : (
                <p className="text-xs text-ink-subtle">{vi ? 'Không kèm ảnh tình trạng.' : 'No photos attached.'}</p>
              )
            ) : null}
            {incident.kind === 'damaged' && incident.photoUrls.length > 0 ? (
              <EvidenceButton urls={incident.photoUrls} label={vi ? 'Ảnh bằng chứng hàng hỏng' : 'Damage evidence'} vi={vi} />
            ) : null}
          </div>
        </DrawerSection>

        <DrawerSection title={vi ? 'Xử lý' : 'Resolution'}>
          {resolution?.canceled ? null : <p className="text-ink-muted">{owner}</p>}
          {resolution ? (
            <div className={`flex items-start gap-2.5 rounded-lg px-3 py-2.5 ${resolution.canceled ? 'border border-line bg-surface-alt' : 'bg-success-soft'}`}>
              {resolution.canceled ? (
                <Ban aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-muted" />
              ) : (
                <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
              )}
              <p className="text-ink">
                <span className="font-semibold">{resolution.by ?? (vi ? 'Không rõ người' : 'Unknown')}</span>
                {' — '}{resolution.text}
                <span className="block text-xs text-ink-muted">{formatDateTime(resolution.at)}</span>
              </p>
            </div>
          ) : (
            <div className="flex items-start gap-2.5 rounded-lg bg-warning-soft px-3 py-2.5">
              <Clock aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
              <p className="font-medium text-ink">
                {incident.kind === 'missing' ? (vi ? 'Đang chờ quyết định.' : 'Awaiting a decision.') : (vi ? 'Đang chờ lấy xong món thay.' : 'Waiting for the replacement to be picked.')}
              </p>
            </div>
          )}
        </DrawerSection>

        <DrawerSection title={vi ? 'Lịch sử xử lý' : 'Handling history'}>
          {!incident.groupId ? (
            <p className="text-ink-muted">{vi ? 'Không có nhóm đơn để xem lịch sử.' : 'No group to show history for.'}</p>
          ) : failed ? (
            <p className="text-danger">{vi ? 'Không tải được lịch sử xử lý.' : 'Could not load the history.'}</p>
          ) : timeline === null ? (
            <div className="flex justify-center py-4"><Spinner /></div>
          ) : steps.length === 0 ? (
            <p className="text-ink-muted">{vi ? 'Chưa có thao tác nào sau lần báo.' : 'Nothing has happened since the report.'}</p>
          ) : (
            <ol className="relative space-y-4 pl-5 before:absolute before:top-1.5 before:bottom-1.5 before:left-[5px] before:w-px before:bg-line">
              {steps.map((i, index) => {
                const last = index === steps.length - 1 && open === false
                return (
                  <li key={i.id} className="relative">
                    <span
                      aria-hidden
                      className={`absolute top-1.5 -left-5 size-[11px] rounded-full border-2 border-surface ${last && !resolution?.canceled ? 'bg-success' : 'bg-primary'}`}
                    />
                    <p className="text-ink">{cleanStep(i.summary)}</p>
                    <p className="text-xs text-ink-muted">
                      {i.actor?.name ?? (vi ? 'Hệ thống tự ghi' : 'Recorded automatically')} · {formatDateTime(i.occurredAt)}
                    </p>
                  </li>
                )
              })}
            </ol>
          )}
          {systemCount > 0 ? (
            <Button variant="ghost" size="sm" onClick={() => setShowSystem((v) => !v)}>
              {showSystem
                ? (vi ? 'Ẩn bước tự động của hệ thống' : 'Hide automatic steps')
                : (vi ? `Hiện ${String(systemCount)} bước tự động của hệ thống` : `Show ${String(systemCount)} automatic steps`)}
            </Button>
          ) : null}
        </DrawerSection>
      </div>
    </Drawer>
  )
}

/**
 * Admin — một bảng cho mọi sự cố khi lấy hàng, chia theo loại (thiếu hàng / hàng hỏng)
 * và tình trạng (chờ xử lý / đã xử lý).
 * - Thiếu hàng chờ xử lý: nhóm đang chờ quyết định "giao phần có sẵn" hoặc "lấy lại".
 * - Thiếu hàng đã xử lý: nhóm đã được quyết định.
 * - Hàng hỏng: tự ghi nhận (món đã bỏ khỏi kho, nhóm tự quay lại lấy hàng), chỉ để theo dõi.
 */
export function AdminIncidentsPage() {
  const { locale } = usePortal()
  const vi = locale === 'vi'
  const [open, setOpen] = useState<OpenIncident[]>([])
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [stateFilter, setStateFilter] = useState<StateFilter>('all')
  const [kindFilter, setKindFilter] = useState<KindFilter>('all')
  const [searchText, setSearchText] = useState('')
  const [selected, setSelected] = useState<Incident | null>(null)
  // Từ trang chi tiết đơn: ?group=<id> mở thẳng chi tiết sự cố của nhóm đó (ưu tiên sự cố chưa giải quyết).
  const [searchParams, setSearchParams] = useSearchParams()
  const groupParam = searchParams.get('group')

  const reload = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      listOpenIncidents(),
      listHistory({
        action: `${MISSING_ACTION},${DAMAGE_ACTION}`,
        from: new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString(),
        limit: 100,
      }),
    ])
      .then(([incidentsOpen, hist]) => {
        if (cancelled) return
        setOpen(incidentsOpen)
        setHistory(hist.items)
        setError(null)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(formatApiError(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [version])

  const incidents = useMemo(() => {
    const openMissing = new Set(open.filter((i) => i.kind === 'missing').map((i) => i.groupId))
    const openDamage = new Map(open.filter((i) => i.kind === 'damaged').map((i) => [i.groupId, new Date(i.startedAt ?? 0).getTime()]))
    const rows = [
      ...open.map(fromOpen),
      ...history
        // Báo thiếu của nhóm vẫn đang chờ, và các lần báo hỏng nằm trong sự cố đang mở, đã gom ở dòng "chờ xử lý".
        .filter((h) => {
          if (!h.orderGroupId) return true
          if (h.action === MISSING_ACTION) return !openMissing.has(h.orderGroupId)
          const start = openDamage.get(h.orderGroupId)
          return start === undefined || new Date(h.occurredAt).getTime() < start
        })
        .map(fromHistory),
    ]
    return rows.sort((a, b) => (a.state === b.state ? new Date(b.at).getTime() - new Date(a.at).getTime() : a.state === 'open' ? -1 : 1))
  }, [open, history])

  // Mở từ liên kết ?group=: chọn sự cố chưa giải quyết của nhóm đó, không có thì sự cố gần nhất.
  const paramIncident = groupParam
    ? (incidents.find((row) => row.groupId === groupParam && row.state === 'open') ?? incidents.find((row) => row.groupId === groupParam) ?? null)
    : null
  const drawerIncident = selected ?? paramIncident
  const closeDrawer = () => {
    setSelected(null)
    if (groupParam) setSearchParams({}, { replace: true })
  }

  const query = foldText(searchText.trim())
  const byKind = incidents.filter((row) => (kindFilter === 'all' || row.kind === kindFilter) && matchesSearch(row, query))
  const count = (pred: (row: Incident) => boolean) => byKind.filter(pred).length
  const counts: Record<StateFilter, number> = {
    all: byKind.length,
    open: count((row) => row.state === 'open'),
    missing_open: count((row) => statusKeyOf(row) === 'missing_open'),
    damaged_open: count((row) => statusKeyOf(row) === 'damaged_open'),
    done: count((row) => row.state === 'done'),
  }
  const shown = byKind.filter((row) => stateFilter === 'all' || (stateFilter === 'open' ? row.state === 'open' : statusKeyOf(row) === stateFilter))

  const n = (v: number) => String(v)
  const stateOptions = [
    { value: 'all', label: vi ? 'Tất cả' : 'All', hint: n(counts.all) },
    { value: 'open', label: vi ? 'Chưa giải quyết' : 'Unresolved', hint: n(counts.open) },
    { value: 'missing_open', label: vi ? 'Thiếu hàng chờ quyết định' : 'Missing, awaiting decision', hint: n(counts.missing_open) },
    { value: 'damaged_open', label: vi ? 'Hàng hỏng chờ lấy món thay' : 'Damaged, awaiting replacement', hint: n(counts.damaged_open) },
    { value: 'done', label: vi ? 'Đã giải quyết' : 'Resolved', hint: n(counts.done) },
  ]
  const kindOptions = [
    { value: 'all', label: vi ? 'Tất cả' : 'All' },
    { value: 'missing', label: vi ? 'Thiếu hàng' : 'Missing' },
    { value: 'damaged', label: vi ? 'Hàng hỏng' : 'Damaged' },
  ]

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-transparent">
      <PortalTopBar
        breadcrumbs={[
          { label: 'OptiPackAI', to: '/app/admin' },
          { label: vi ? 'Đơn hàng' : 'Orders', to: '/app/admin/orders' },
          { label: vi ? 'Sự cố' : 'Incidents' },
        ]}
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto portal-gutter py-6">
        <div className="mx-auto w-full max-w-none space-y-4">
          <PageHeader
            title={vi ? 'Sự cố khi lấy hàng' : 'Picking incidents'}
            actions={
              <Button variant="secondary" icon={<RefreshCw />} onClick={reload} loading={loading}>
                {vi ? 'Làm mới' : 'Refresh'}
              </Button>
            }
          />
          {error ? <Alert tone="danger">{error}</Alert> : null}

          <Card className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg p-3">
            <div className="w-full sm:w-80">
              <Input
                type="search"
                aria-label={vi ? 'Tìm sự cố' : 'Search incidents'}
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                placeholder={vi ? 'Tìm mã nhóm, SKU, người báo…' : 'Search group, SKU, reporter…'}
                prefix={<Search aria-hidden />}
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-ink-muted">{vi ? 'Trạng thái' : 'Status'}</span>
              <Select
                aria-label={vi ? 'Lọc theo trạng thái' : 'Filter by status'}
                value={stateFilter}
                onChange={(next) => setStateFilter(next as StateFilter)}
                wrapperClassName="w-auto"
                className="w-auto min-w-64"
                options={stateOptions}
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-ink-muted">{vi ? 'Loại' : 'Type'}</span>
              <Select
                aria-label={vi ? 'Lọc theo loại' : 'Filter by type'}
                value={kindFilter}
                onChange={(next) => setKindFilter(next as KindFilter)}
                wrapperClassName="w-auto"
                className="w-auto min-w-40"
                options={kindOptions}
              />
            </div>
          </Card>

          <Card className="overflow-hidden rounded-lg p-0">
            {loading && incidents.length === 0 ? (
              <div className="flex justify-center p-12"><Spinner /></div>
            ) : shown.length === 0 ? (
              <EmptyState
                title={
                  query
                    ? vi ? 'Không có sự cố nào khớp từ khóa' : 'No incidents match your search'
                    : stateFilter !== 'all' && stateFilter !== 'done'
                      ? vi ? 'Không có sự cố nào chưa giải quyết' : 'No unresolved incidents'
                      : vi ? 'Chưa có sự cố nào' : 'No incidents'
                }
              />
            ) : (
              <Table className="min-w-[860px] text-sm">
                <TableHeader>
                  <TableRow className="border-line hover:bg-transparent">
                    <TableHead>{vi ? 'Nhóm đơn' : 'Group'}</TableHead>
                    <TableHead>{vi ? 'Chi tiết' : 'Details'}</TableHead>
                    <TableHead>{vi ? 'Loại' : 'Type'}</TableHead>
                    <TableHead>{vi ? 'Trạng thái' : 'Status'}</TableHead>
                    <TableHead numeric>{vi ? 'Ghi nhận' : 'Reported'}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((row) => (
                    <TableRow
                      key={row.id}
                      className="cursor-pointer border-line/70 last:border-0 hover:bg-surface-alt/60"
                      onClick={() => setSelected(row)}
                    >
                      <TableCell>
                        <p className="font-semibold text-ink">{row.groupLabel}</p>
                        <p className="text-xs text-ink-muted">{row.actor ?? '—'}</p>
                      </TableCell>
                      <TableCell className="max-w-md">
                        <p className="text-ink">{row.detail}</p>
                        {row.note ? <p className="text-xs text-ink-muted">{row.note}</p> : null}
                        {row.photoUrls.length > 0 ? (
                          <div className="mt-1.5 empty:hidden" onClick={(e) => e.stopPropagation()}>
                            <PhotoThumbs urls={row.photoUrls.slice(0, 3)} alt={vi ? 'Ảnh bằng chứng' : 'Evidence'} size="h-10 w-10" />
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <Badge tone={row.kind === 'missing' ? 'warning' : 'danger'}>
                          {row.kind === 'missing' ? (vi ? 'Thiếu hàng' : 'Missing') : (vi ? 'Hàng hỏng' : 'Damaged')}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {row.state === 'open' ? (
                          <Badge tone="warning">
                            {row.kind === 'missing' ? (vi ? 'Chờ quyết định' : 'Awaiting decision') : (vi ? 'Chờ lấy món thay' : 'Awaiting replacement')}
                          </Badge>
                        ) : (
                          <Badge tone="success">
                            {vi ? 'Đã giải quyết' : 'Resolved'}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell numeric className="text-ink-muted">
                        {new Date(row.at).getTime() > 0 ? formatDateTime(row.at) : '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </div>
      </div>
      {drawerIncident ? (
        <IncidentDrawer
          incident={drawerIncident}
          vi={vi}
          onClose={closeDrawer}
        />
      ) : null}
    </div>
  )
}
