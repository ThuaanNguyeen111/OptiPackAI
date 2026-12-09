import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import { listHistory, type HistoryItem } from '../api/history.api'
import { listOrderGroups } from '../api/order-groups.api'
import type { OrderGroup } from '../types/order-groups'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { PageHeader } from '../components/ui/PageHeader'
import { Button } from '../components/ui/Button'
import { Badge } from '../components/ui/Badge'
import { Alert } from '../components/ui/Alert'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { Spinner } from '../components/ui/Spinner'
import { cn } from '../lib/cn'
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
}

type StateFilter = 'all' | IncidentState
type KindFilter = 'all' | IncidentKind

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
  }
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
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [stateFilter, setStateFilter] = useState<StateFilter>('all')
  const [kindFilter, setKindFilter] = useState<KindFilter>('all')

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
    ])
      .then(([groups, hist]) => {
        if (cancelled) return
        setOpen(groups)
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
    const openIds = new Set(open.map((g) => g.id))
    const rows = [
      ...open.map((g) => fromOpenGroup(g, vi)),
      // Báo thiếu của nhóm vẫn đang chờ đã có dòng "chờ xử lý" ở trên, không lặp lại.
      ...history.filter((h) => !(h.action === MISSING_ACTION && h.orderGroupId && openIds.has(h.orderGroupId))).map(fromHistory),
    ]
    return rows.sort((a, b) => (a.state === b.state ? new Date(b.at).getTime() - new Date(a.at).getTime() : a.state === 'open' ? -1 : 1))
  }, [open, history, vi])

  const byKind = incidents.filter((row) => kindFilter === 'all' || row.kind === kindFilter)
  const counts: Record<StateFilter, number> = {
    all: byKind.length,
    open: byKind.filter((row) => row.state === 'open').length,
    done: byKind.filter((row) => row.state === 'done').length,
  }
  const shown = byKind.filter((row) => stateFilter === 'all' || row.state === stateFilter)

  const stateOptions = [
    { value: 'all', label: vi ? `Tình trạng: Tất cả (${String(counts.all)})` : `State: All (${String(counts.all)})` },
    { value: 'open', label: vi ? `Tình trạng: Chờ xử lý (${String(counts.open)})` : `State: Open (${String(counts.open)})` },
    { value: 'done', label: vi ? `Tình trạng: Đã xử lý (${String(counts.done)})` : `State: Resolved (${String(counts.done)})` },
  ]
  const kindOptions = [
    { value: 'all', label: vi ? 'Loại: Tất cả' : 'Type: All' },
    { value: 'missing', label: vi ? 'Loại: Thiếu hàng' : 'Type: Missing' },
    { value: 'damaged', label: vi ? 'Loại: Hàng hỏng' : 'Type: Damaged' },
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

          <Card className="flex flex-wrap items-center gap-2 rounded-lg p-3">
            <Select
              value={stateFilter}
              onChange={(next) => setStateFilter(next as StateFilter)}
              wrapperClassName="w-auto"
              className="w-auto min-w-56"
              options={stateOptions}
            />
            <Select
              value={kindFilter}
              onChange={(next) => setKindFilter(next as KindFilter)}
              wrapperClassName="w-auto"
              className="w-auto min-w-44"
              options={kindOptions}
            />
          </Card>

          <Card className="overflow-hidden rounded-lg p-0">
            {loading && incidents.length === 0 ? (
              <div className="flex justify-center p-12"><Spinner /></div>
            ) : shown.length === 0 ? (
              <EmptyState
                title={
                  stateFilter === 'open'
                    ? vi ? 'Không có sự cố nào đang chờ xử lý' : 'No open incidents'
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
                    <TableHead>{vi ? 'Tình trạng' : 'State'}</TableHead>
                    <TableHead numeric>{vi ? 'Ghi nhận' : 'Reported'}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((row) => (
                    <TableRow
                      key={row.id}
                      className={cn('border-line/70 last:border-0 hover:bg-surface-alt/60', row.groupId && 'cursor-pointer')}
                      onClick={row.groupId ? () => navigate(`/app/packing/${row.groupId ?? ''}`) : undefined}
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
                          <Badge tone="warning">{vi ? 'Chờ quyết định' : 'Awaiting decision'}</Badge>
                        ) : (
                          <Badge tone="success">
                            {row.kind === 'damaged' ? (vi ? 'Đã ghi nhận' : 'Recorded') : (vi ? 'Đã xử lý' : 'Resolved')}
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
    </div>
  )
}
