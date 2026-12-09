import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, Clock, RefreshCw } from 'lucide-react'
import { getOrderGroupTimeline, listHistory, type HistoryItem } from '../api/history.api'
import { getIncidentSummary, listOrderGroups } from '../api/order-groups.api'
import type { OrderGroup } from '../types/order-groups'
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
}

type StateFilter = 'all' | 'open' | StatusKey
type KindFilter = 'all' | IncidentKind

function statusKeyOf(row: Incident): StatusKey {
  if (row.state === 'done') return 'done'
  return row.kind === 'missing' ? 'missing_open' : 'damaged_open'
}

function groupLabel(group: OrderGroup): string {
  return group.groupCode || group.id.slice(-8)
}

function fromOpenGroup(group: OrderGroup, vi: boolean): Incident {
  const report = group.missingReport
  return {
    id: `open:${group.id}`,
    kind: 'missing',
    state: 'open',
    groupId: group.id,
    groupLabel: groupLabel(group),
    detail: report
      ? vi
        ? `Thiếu ${String(report.quantity)}/${String(report.stillNeeded)} ${report.sku}`
        : `Missing ${String(report.quantity)}/${String(report.stillNeeded)} ${report.sku}`
      : vi ? 'Chưa có chi tiết báo thiếu' : 'No report detail',
    note: report?.note ?? null,
    actor: report?.reporterName ?? null,
    at: report?.at ?? new Date(0).toISOString(),
    photoUrls: [],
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
  }
}

type Resolution = { by: string | null; text: string; at: string } | null

/** Ai đã giải quyết sự cố và giải quyết thế nào, suy ra từ dòng thời gian của nhóm sau lúc báo. */
function findResolution(incident: Incident, after: HistoryItem[], vi: boolean): Resolution {
  if (incident.kind === 'missing') {
    const hit = after.find((i) => i.action === 'order_group.partial_approved' || i.action === 'order_group.pick_round_restarted')
    if (!hit) return null
    return {
      by: hit.actor?.name ?? null,
      at: hit.occurredAt,
      text:
        hit.action === 'order_group.partial_approved'
          ? vi ? 'Chọn giao phần có sẵn' : 'Chose to ship what is available'
          : vi ? 'Chọn lấy lại (hủy lượt lấy, nhập lại hàng về kệ)' : 'Chose to pick again',
    }
  }
  const hit = after.find((i) => i.action === 'order_group.status_changed' && i.toStatus === 'picked')
  if (!hit) return null
  return { by: hit.actor?.name ?? null, at: hit.occurredAt, text: vi ? 'Lấy xong món thay, nhóm sang bước kế tiếp' : 'Replacement picked, group moved on' }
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

function IncidentDrawer({ incident, vi, onClose, onOpenGroup }: { incident: Incident; vi: boolean; onClose: () => void; onOpenGroup: () => void }) {
  const [timeline, setTimeline] = useState<HistoryItem[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [showSystem, setShowSystem] = useState(false)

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

  const reportedAt = new Date(incident.at).getTime()
  const after = (timeline ?? [])
    .filter((i) => reportedAt <= 0 || new Date(i.occurredAt).getTime() >= reportedAt)
    .sort((a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime())
  const resolution = incident.state === 'done' || incident.kind === 'damaged' ? findResolution(incident, after, vi) : null
  // Mốc do người làm + các lần đổi trạng thái là chính; bước tự động của hệ thống (tính kế hoạch, trả hàng về kệ...) gập lại.
  const isSystemStep = (i: HistoryItem) => !i.actor && i.action !== 'order_group.status_changed'
  const systemCount = after.filter(isSystemStep).length
  const steps = showSystem ? after : after.filter((i) => !isSystemStep(i))
  const { detail, note } = cleanDetail(incident)

  const owner =
    incident.kind === 'missing'
      ? vi ? 'Nhân viên đóng gói hoặc Admin quyết định: giao phần có sẵn, hoặc lấy lại. Đơn AURELLE giao thiếu còn chờ khách đồng ý trong 24 giờ.' : 'Packaging staff or Admin decides: ship what is available, or pick again.'
      : vi ? 'Nhân viên kho lấy món mới thay trong chính nhóm này. Nếu kệ hết món thay, họ báo thiếu hàng để Admin hoặc nhân viên đóng gói quyết định.' : 'Warehouse staff pick a replacement. If the shelf has none, they report it missing.'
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
          {incident.groupId ? <Button onClick={onOpenGroup}>{vi ? 'Mở nhóm đơn' : 'Open group'}</Button> : null}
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
              incident.photoUrls.length > 0 ? (
                <PhotoThumbs urls={incident.photoUrls} alt={vi ? 'Ảnh hàng hỏng' : 'Damaged item'} size="h-24 w-24" />
              ) : (
                <p className="text-xs text-ink-subtle">{vi ? 'Không kèm ảnh tình trạng.' : 'No photos attached.'}</p>
              )
            ) : null}
          </div>
        </DrawerSection>

        <DrawerSection title={vi ? 'Xử lý' : 'Resolution'}>
          <p className="text-ink-muted">{owner}</p>
          {resolution ? (
            <div className="flex items-start gap-2.5 rounded-lg bg-success-soft px-3 py-2.5">
              <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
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
                      className={`absolute top-1.5 -left-5 size-[11px] rounded-full border-2 border-surface ${last ? 'bg-success' : i.actor ? 'bg-primary' : 'bg-line-strong'}`}
                    />
                    <p className={i.actor ? 'font-medium text-ink' : 'text-ink-muted'}>{cleanStep(i.summary)}</p>
                    <p className="text-xs text-ink-muted">
                      {i.actor?.name ?? (vi ? 'Hệ thống' : 'System')} · {formatDateTime(i.occurredAt)}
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
  const navigate = useNavigate()
  const [open, setOpen] = useState<OrderGroup[]>([])
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [openDamaged, setOpenDamaged] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [stateFilter, setStateFilter] = useState<StateFilter>('all')
  const [kindFilter, setKindFilter] = useState<KindFilter>('all')
  const [selected, setSelected] = useState<Incident | null>(null)

  const reload = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      listOrderGroups({ fulfillment_status: 'partial_needs_review', limit: 100 }),
      listHistory({
        action: `${MISSING_ACTION},${DAMAGE_ACTION}`,
        from: new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString(),
        limit: 100,
      }),
      getIncidentSummary().catch(() => null),
    ])
      .then(([groups, hist, summary]) => {
        if (cancelled) return
        setOpen(groups)
        setHistory(hist.items)
        setOpenDamaged(new Set(summary?.openDamagedGroupIds ?? []))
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
    const openIds = new Set(open.map((g) => g.id))
    // Lần báo hỏng gần nhất của nhóm chưa lấy xong món thay = chưa giải quyết (các lần cũ hơn coi như đã qua).
    const latestDamage = new Map<string, string>()
    for (const h of history) {
      if (h.action === DAMAGE_ACTION && h.orderGroupId && !latestDamage.has(h.orderGroupId)) latestDamage.set(h.orderGroupId, h.id)
    }
    const rows = [
      ...open.map((g) => fromOpenGroup(g, vi)),
      // Báo thiếu của nhóm vẫn đang chờ đã có dòng "chờ xử lý" ở trên, không lặp lại.
      ...history.filter((h) => !(h.action === MISSING_ACTION && h.orderGroupId && openIds.has(h.orderGroupId))).map((h) => {
        const row = fromHistory(h)
        if (h.action === DAMAGE_ACTION && h.orderGroupId && openDamaged.has(h.orderGroupId) && latestDamage.get(h.orderGroupId) === h.id) {
          return { ...row, state: 'open' as const }
        }
        return row
      }),
    ]
    return rows.sort((a, b) => (a.state === b.state ? new Date(b.at).getTime() - new Date(a.at).getTime() : a.state === 'open' ? -1 : 1))
  }, [open, history, openDamaged, vi])

  const byKind = incidents.filter((row) => kindFilter === 'all' || row.kind === kindFilter)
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
                  stateFilter !== 'all' && stateFilter !== 'done'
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
      {selected ? (
        <IncidentDrawer
          incident={selected}
          vi={vi}
          onClose={() => setSelected(null)}
          onOpenGroup={() => navigate(`/app/packing/${selected.groupId ?? ''}`)}
        />
      ) : null}
    </div>
  )
}
