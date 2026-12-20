import { useAbortPrevious } from '../hooks/useAbortPrevious'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ChevronRight, Download, RefreshCw } from 'lucide-react'
import {
  exportHistoryCsv,
  getOrderGroupTimeline,
  historyShippingLine,
  listHistory,
  listHistoryCategories,
  type HistoryCategoryOption,
  type HistoryItem,
  type HistoryQuery,
} from '../api/history.api'
import { fetchUsers } from '../api/users.api'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { PageHeader } from '../components/ui/PageHeader'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { Input } from '../components/ui/Input'
import { QueuePaginationBar } from '../components/ui/QueuePaginationBar'
import { useAuth } from '../context/use-auth'
import { usePortal } from '../context/use-portal'
import type { Locale } from '../context/portal-context-value'
import { formatApiError, isRequestCanceled } from '../lib/api'
import type { AdminUser } from '../types/admin'
import { UserRole } from '../types/auth'
import { formatDateTime } from '../utils/format'
import { activityStatusLabel, formatActivityDetails, hideActivityIds } from '../utils/activity-details'
import { PhotoThumbs } from '../components/ui/PhotoThumbs'
import { Select } from '../components/ui/Select'
import { Checkbox } from '../components/ui/Choice'
import { Spinner } from '../components/ui/Spinner'

function historyDayKey(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'unknown'
  return date.toLocaleDateString('en-CA')
}

function historyDayHeading(iso: string, vi: boolean): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return vi ? 'Không rõ ngày' : 'Unknown date'
  const label = new Intl.DateTimeFormat(vi ? 'vi-VN' : 'en-GB', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date)
  return label.charAt(0).toLocaleUpperCase(vi ? 'vi-VN' : 'en-GB') + label.slice(1)
}

function groupHistoryByDay(
  rows: HistoryItem[],
): { key: string; headingIso: string; items: HistoryItem[] }[] {
  const groups: { key: string; headingIso: string; items: HistoryItem[] }[] = []
  for (const item of rows) {
    const key = historyDayKey(item.occurredAt)
    const last = groups[groups.length - 1]
    if (last && last.key === key) {
      last.items.push(item)
    } else {
      groups.push({ key, headingIso: item.occurredAt, items: [item] })
    }
  }
  return groups
}

function ActivityDetails({ item, locale }: { item: HistoryItem; locale: Locale }) {
  const { fields } = formatActivityDetails(
    { fromStatus: item.fromStatus, toStatus: item.toStatus, quantity: item.quantity, ...item.details },
    locale,
    false,
  )
  if (fields.length === 0) return null
  return (
    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-line pt-2 text-xs">
      {fields.map(({ key, label, value }) => (
        <div key={key} className="contents">
          <dt className="font-medium text-ink-muted">{label}</dt>
          <dd className="min-w-0 wrap-break-word text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

const PAGE_SIZES = [20, 50, 100] as const

function dateToIsoStart(value: string): string | undefined {
  if (!value) return undefined
  return `${value}T00:00:00.000Z`
}

function dateToIsoEnd(value: string): string | undefined {
  if (!value) return undefined
  return `${value}T23:59:59.999Z`
}

/** Mã nhóm rút gọn, cùng kiểu với câu "Nhóm đơn …e49405bfe9" trong lịch sử. */
function shortGroupRef(groupId: string): string {
  const id = groupId.trim()
  return id.length > 10 ? `…${id.slice(-10)}` : id
}

export function HistoryPage({
  shell = 'portal',
}: {
  shell?: 'portal' | 'admin'
} = {}) {
  const { locale } = usePortal()
  const { session } = useAuth()
  const [searchParams] = useSearchParams()
  const vi = locale === 'vi'
  const admin = session?.role === UserRole.ADMIN
  const canExport = admin || session?.role === UserRole.STORE_OWNER
  const canFilterActor = canExport
  const presetGroup = searchParams.get('group') ?? ''

  const [tab, setTab] = useState<'list' | 'timeline'>(
    presetGroup ? 'timeline' : 'list',
  )
  const [categories, setCategories] = useState<HistoryCategoryOption[]>([])
  const [category, setCategory] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [sku, setSku] = useState('')
  const [orderCode, setOrderCode] = useState('')
  const [mine, setMine] = useState(false)
  const [items, setItems] = useState<HistoryItem[]>([])
  const [total, setTotal] = useState(0)
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [timelineGroupId, setTimelineGroupId] = useState(presetGroup)
  const [timelineCode, setTimelineCode] = useState('')
  const [timelineItems, setTimelineItems] = useState<HistoryItem[]>([])
  const [timelineLoading, setTimelineLoading] = useState(false)
  const [timelineError, setTimelineError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [actorId, setActorId] = useState('')
  const [actors, setActors] = useState<AdminUser[]>([])
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null)

  const query = useMemo((): HistoryQuery => {
    return {
      ...(category ? { category } : {}),
      ...(dateToIsoStart(from) ? { from: dateToIsoStart(from) } : {}),
      ...(dateToIsoEnd(to) ? { to: dateToIsoEnd(to) } : {}),
      ...(sku.trim() ? { sku: sku.trim() } : {}),
      ...(orderCode.trim() ? { order_code: orderCode.trim() } : {}),
      ...(mine ? { mine: true } : {}),
      ...(canFilterActor && actorId ? { actor_id: actorId } : {}),
      limit: pageSize,
    }
  }, [category, from, to, sku, orderCode, mine, actorId, canFilterActor, pageSize])

  // Đổi bộ lọc hoặc số dòng/trang → về trang 1 (trang gắn với đúng bộ lọc đã chọn nó).
  const filterKey = JSON.stringify(query)
  const [paging, setPaging] = useState({ key: filterKey, page: 1 })
  const page = paging.key === filterKey ? paging.page : 1
  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  const nextSignal = useAbortPrevious()

  const load = useCallback(async () => {
    const signal = nextSignal()
    setLoading(true)
    setError(null)
    try {
      const res = await listHistory({ ...query, page }, { signal })
      setItems(res.items)
      setTotal(res.total)
      if (res.categories.length > 0) setCategories(res.categories)
    } catch (err: unknown) {
      if (isRequestCanceled(err)) return
      setError(formatApiError(err))
      setItems([])
      setTotal(0)
    } finally {
      if (!signal.aborted) setLoading(false)
    }
  }, [query, page, nextSignal])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void listHistoryCategories()
        .then(setCategories)
        .catch(() => undefined)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!canFilterActor) return
    const timer = window.setTimeout(() => {
      void fetchUsers({ limit: 100 })
        .then((res) => setActors(res.users))
        .catch(() => setActors([]))
    }, 0)
    return () => window.clearTimeout(timer)
  }, [canFilterActor])

  useEffect(() => {
    if (tab !== 'list') return
    const timer = window.setTimeout(() => {
      void load()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [load, tab])

  const loadTimeline = useCallback(async (groupId: string) => {
    const id = groupId.trim()
    if (!id) return
    setTimelineLoading(true)
    setTimelineError(null)
    try {
      const res = await getOrderGroupTimeline(id)
      setTimelineItems(res.items)
    } catch (err: unknown) {
      setTimelineError(formatApiError(err))
      setTimelineItems([])
    } finally {
      setTimelineLoading(false)
    }
  }, [])

  useEffect(() => {
    if (tab !== 'timeline' || !timelineGroupId.trim()) return
    const timer = window.setTimeout(() => {
      void loadTimeline(timelineGroupId)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [tab, timelineGroupId, loadTimeline])

  async function onExport(): Promise<void> {
    setExporting(true)
    setError(null)
    try {
      const blob = await exportHistoryCsv(query)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'lich-su-thao-tac.csv'
      a.click()
      URL.revokeObjectURL(url)
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setExporting(false)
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
                { label: vi ? 'Lịch sử' : 'History' },
              ]
            : [
                { label: 'OptiPackAI', to: '/app' },
                { label: vi ? 'Lịch sử' : 'History' },
              ]
        }
      />

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto portal-gutter py-6">
        <div className="mx-auto flex h-full w-full max-w-7xl flex-col">
          <PageHeader
            className="mb-4 items-center"
            title={vi ? 'Lịch sử thao tác' : 'Activity history'}
            actions={
              <>
              <Button
                variant="secondary"
                onClick={() =>
                  tab === 'list' ? void load() : void loadTimeline(timelineGroupId)
                }
              >
                <RefreshCw className="h-4 w-4" />
                {vi ? 'Tải lại' : 'Reload'}
              </Button>
              {canExport && tab === 'list' ? (
                <Button variant="secondary" disabled={exporting} onClick={() => void onExport()}>
                  {exporting ? (
                    <Spinner label="" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  {vi ? 'Xuất CSV' : 'Export CSV'}
                </Button>
              ) : null}
              </>
            }
          />

          <div className="mb-4 flex gap-2">
            <Button variant={tab === 'list' ? 'primary' : 'secondary'} onClick={() => setTab('list')}>
              {vi ? 'Danh sách' : 'List'}
            </Button>
            <Button variant={tab === 'timeline' ? 'primary' : 'secondary'} onClick={() => setTab('timeline')}>
              {vi ? 'Dòng thời gian' : 'Timeline'}
            </Button>
          </div>

          {tab === 'list' ? (
            <>
              <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <Select
                  value={String(category)}
                  onChange={(next) => setCategory(next)}
                  wrapperClassName="w-auto"
                  className="w-auto min-w-40"
                  options={[
                    { value: '', label: vi ? 'Mọi loại' : 'All categories' },
                    ...categories.map((row) => ({ value: String(row.code), label: row.label })),
                  ]}
                />
                <Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
                <Input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
                <Input value={sku} onChange={(event) => setSku(event.target.value)} placeholder="SKU" />
                <Input
                  value={orderCode}
                  onChange={(event) => setOrderCode(event.target.value)}
                  placeholder={vi ? 'Mã đơn sàn' : 'Platform order code'}
                />
                {canFilterActor ? (
                  <Select
                    value={String(actorId)}
                    onChange={(next) => setActorId(next)}
                    wrapperClassName="w-auto"
                    className="w-auto min-w-40"
                    options={[
                      { value: '', label: vi ? 'Mọi người thao tác' : 'All actors' },
                      ...actors.map((user) => ({ value: String(user.id), label: `${user.name} (${user.email})` })),
                    ]}
                  />
                ) : null}
                <label className="inline-flex items-center gap-2 text-sm text-ink">
                  <Checkbox checked={mine} onChange={(event) => setMine(event.target.checked)} />
                  {vi ? 'Chỉ việc của tôi' : 'Only my actions'}
                </label>
              </div>
              {error ? (
                <p className="mb-3 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-sm text-danger">
                  {error}
                </p>
              ) : null}
              {loading ? (
                <div className="flex justify-center py-16">
                  <Spinner size="md" className="text-ink-muted" />
                </div>
              ) : items.length === 0 ? (
                <EmptyState title={vi ? 'Không có thao tác trong khoảng lọc' : 'No activity in this filter'} />
              ) : (
                <div className="space-y-6">
                  {groupHistoryByDay(items).map((day) => (
                    <section key={day.key}>
                      <h2 className="mb-2 text-base font-bold text-ink">
                        {historyDayHeading(day.headingIso, vi)}
                      </h2>
                      <ul className="divide-y divide-line overflow-hidden rounded-lg border-[1.5px] border-frame bg-surface">
                  {day.items.map((item) => {
                    const expanded = selectedItemId === item.id
                    return (
                    <li
                      key={item.id}
                      className="px-4 py-2.5 text-sm"
                    >
                      <Button
                        variant="ghost"
                        onClick={() =>
                          setSelectedItemId((current) =>
                            current === item.id ? null : item.id,
                          )
                        }
                        aria-expanded={expanded}
                        className="-mx-2 block h-auto w-[calc(100%+1rem)] justify-start px-2 py-1 text-left font-normal whitespace-normal"
                      >
                        <p className="font-medium text-ink">{hideActivityIds(item.summary) || (vi ? 'Thao tác đã ghi nhận' : 'Activity recorded')}</p>
                        <p className="text-xs text-ink-muted">
                          {formatDateTime(item.occurredAt)}
                          {item.categoryLabel ? ` · ${item.categoryLabel}` : ''}
                          {item.actor?.name ? ` · ${hideActivityIds(item.actor.name)}` : ''}
                          {item.skus.length > 0 ? ` · ${hideActivityIds(item.skus.join(', '))}` : ''}
                        </p>
                      </Button>
                      {item.photoUrls?.length ? (
                        <div className="mt-1.5">
                          <PhotoThumbs urls={item.photoUrls} alt={vi ? 'Ảnh kiện' : 'Parcel photo'} size="h-14 w-14" />
                        </div>
                      ) : null}
                      {item.orderGroupId ? (
                        <Link
                          to={`${shell === 'admin' ? '/app/admin/history' : '/app/history'}?group=${item.orderGroupId}`}
                          onClick={() => {
                            setTimelineGroupId(item.orderGroupId ?? '')
                            setTimelineCode('')
                            setTab('timeline')
                          }}
                          aria-label={
                            vi
                              ? `Xem dòng thời gian của nhóm ${shortGroupRef(item.orderGroupId)}`
                              : `View timeline of group ${shortGroupRef(item.orderGroupId)}`
                          }
                          className="mt-0.5 inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-xs font-semibold text-primary hover:bg-primary-soft hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                        >
                          {vi ? 'Xem nhóm' : 'View group'}{' '}
                          <span className="font-mono">{shortGroupRef(item.orderGroupId)}</span>
                          <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                        </Link>
                      ) : null}
                      {expanded ? <ActivityDetails item={item} locale={locale} /> : null}
                    </li>
                    )
                  })}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
              <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
                <QueuePaginationBar
                  vi={vi}
                  variant="plain"
                  className="flex-1 border-t-0 px-0 py-0"
                  rangeStart={(page - 1) * pageSize + 1}
                  rangeEnd={(page - 1) * pageSize + items.length}
                  total={total}
                  page={page}
                  totalPages={totalPages}
                  onPrev={() => setPaging({ key: filterKey, page: Math.max(1, page - 1) })}
                  onNext={() => setPaging({ key: filterKey, page: Math.min(totalPages, page + 1) })}
                />
                <label className="inline-flex items-center gap-2 text-xs text-ink-subtle">
                  {vi ? 'Số dòng mỗi trang' : 'Rows per page'}
                  <Select
                    value={String(pageSize)}
                    onChange={(next) => setPageSize(Number(next))}
                    controlSize="sm"
                    wrapperClassName="w-auto"
                    className="w-auto min-w-40"
                    options={[
                      ...PAGE_SIZES.map((size) => ({ value: String(size), label: String(size) })),
                    ]}
                  />
                </label>
              </div>
            </>
          ) : (
            <>
              <form
                className="mb-4 flex max-w-lg items-center gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  const code = timelineCode.trim()
                  if (code === timelineGroupId) void loadTimeline(code)
                  else if (code) setTimelineGroupId(code)
                }}
              >
                <Input
                  aria-label={vi ? 'Mã nhóm đơn' : 'Order group code'}
                  placeholder={vi ? 'Nhập mã nhóm đơn' : 'Enter group code'}
                  value={timelineCode}
                  onChange={(event) => setTimelineCode(event.target.value)}
                />
                <Button type="submit" disabled={!timelineCode.trim() || timelineLoading}>
                  {vi ? 'Xem' : 'View'}
                </Button>
              </form>
              {timelineGroupId.trim() ? (
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border-[1.5px] border-frame bg-surface px-4 py-3">
                  <p className="text-sm text-ink">
                    {vi ? 'Đang xem nhóm' : 'Viewing group'}{' '}
                    <span className="font-mono font-semibold">{shortGroupRef(timelineGroupId)}</span>
                    {!timelineLoading && timelineItems.length > 0 ? (
                      <span className="text-ink-muted">
                        {' · '}
                        {vi ? `${timelineItems.length} thao tác` : `${timelineItems.length} actions`}
                      </span>
                    ) : null}
                  </p>
                  <Button variant="secondary" size="sm" onClick={() => setTab('list')}>
                    <ArrowLeft className="h-4 w-4" />
                    {vi ? `Về danh sách (trang ${page})` : `Back to list (page ${page})`}
                  </Button>
                </div>
              ) : null}
              {timelineError ? (
                <p className="mb-3 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-sm text-danger">
                  {timelineError}
                </p>
              ) : null}
              {timelineLoading ? (
                <div className="flex justify-center py-16">
                  <Spinner size="md" className="text-ink-muted" />
                </div>
              ) : timelineItems.length === 0 ? (
                <p className="text-sm text-ink-subtle">
                  {timelineGroupId
                    ? vi ? 'Chưa có thao tác cho nhóm đơn này.' : 'No activity for this order group.'
                    : vi
                      ? 'Nhập mã nhóm hoặc bấm "Xem nhóm …" ở một dòng trong Danh sách.'
                      : 'Enter a group code or choose "View group …" on a row in the List.'}
                </p>
              ) : (
                <ol className="shrink-0 divide-y divide-line overflow-hidden rounded-lg border-[1.5px] border-frame bg-surface">
                  {timelineItems.map((item) => (
                    <li
                      key={item.id}
                      className="px-4 py-2.5 text-sm"
                    >
                      <p className="font-medium text-ink">{hideActivityIds(item.summary) || (vi ? 'Thao tác đã ghi nhận' : 'Activity recorded')}</p>
                      <p className="text-xs text-ink-muted">
                        {formatDateTime(item.occurredAt)}
                        {item.categoryLabel ? ` · ${item.categoryLabel}` : ''}
                        {item.fromStatus && item.toStatus
                          ? ` · ${activityStatusLabel(item.fromStatus, locale)} → ${activityStatusLabel(item.toStatus, locale)}`
                          : ''}
                      </p>
                      {historyShippingLine(item) ? (
                        <p className="text-xs text-ink-subtle">{hideActivityIds(historyShippingLine(item) ?? '')}</p>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
