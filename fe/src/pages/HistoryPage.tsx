import { useAbortPrevious } from '../hooks/useAbortPrevious'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Clock, Download, Loader2, RefreshCw } from 'lucide-react'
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
import { Button } from '../components/ui/Button'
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

function ActivityDetails({ item, locale, admin }: { item: HistoryItem; locale: Locale; admin: boolean }) {
  const { fields, technical } = formatActivityDetails(
    { fromStatus: item.fromStatus, toStatus: item.toStatus, quantity: item.quantity, ...item.details },
    locale,
    admin,
  )
  const technicalEntries = Object.entries(technical)
  return (
    <>
      {fields.length > 0 ? (
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-line pt-2 text-xs">
          {fields.map(({ key, label, value }) => (
            <div key={key} className="contents">
              <dt className="font-medium text-ink-muted">{label}</dt>
              <dd className="min-w-0 wrap-break-word text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {technicalEntries.length > 0 ? (
        <details className="mt-2 text-xs text-ink-muted">
          <summary className="cursor-pointer">{locale === 'vi' ? 'Chi tiết kỹ thuật' : 'Technical details'}</summary>
          <pre className="mt-2 overflow-auto rounded-md bg-surface-alt p-3">{JSON.stringify(technical, null, 2)}</pre>
        </details>
      ) : null}
    </>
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
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h1 className="flex items-center gap-2 text-lg font-bold text-ink">
              <Clock className="h-5 w-5 text-primary" />
              {vi ? 'Lịch sử thao tác' : 'Activity history'}
            </h1>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  tab === 'list' ? void load() : void loadTimeline(timelineGroupId)
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 py-2 text-sm"
              >
                <RefreshCw className="h-4 w-4" />
                {vi ? 'Tải lại' : 'Reload'}
              </button>
              {canExport && tab === 'list' ? (
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => void onExport()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 py-2 text-sm disabled:opacity-50"
                >
                  {exporting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  {vi ? 'Xuất CSV' : 'Export CSV'}
                </button>
              ) : null}
            </div>
          </div>

          <div className="mb-4 flex gap-2">
            <button
              type="button"
              onClick={() => setTab('list')}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                tab === 'list'
                  ? 'bg-primary text-white'
                  : 'border border-hairline bg-surface text-ink'
              }`}
            >
              {vi ? 'Danh sách' : 'List'}
            </button>
            <button
              type="button"
              onClick={() => setTab('timeline')}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                tab === 'timeline'
                  ? 'bg-primary text-white'
                  : 'border border-hairline bg-surface text-ink'
              }`}
            >
              {vi ? 'Dòng thời gian' : 'Timeline'}
            </button>
          </div>

          {tab === 'list' ? (
            <>
              <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <select
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                  className="h-9 rounded-lg border border-hairline bg-surface px-2 text-sm"
                >
                  <option value="">{vi ? 'Mọi loại' : 'All categories'}</option>
                  {categories.map((row) => (
                    <option key={row.code} value={row.code}>
                      {row.label}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={from}
                  onChange={(event) => setFrom(event.target.value)}
                  className="h-9 rounded-lg border border-hairline bg-surface px-2 text-sm"
                />
                <input
                  type="date"
                  value={to}
                  onChange={(event) => setTo(event.target.value)}
                  className="h-9 rounded-lg border border-hairline bg-surface px-2 text-sm"
                />
                <input
                  value={sku}
                  onChange={(event) => setSku(event.target.value)}
                  placeholder="SKU"
                  className="h-9 rounded-lg border border-hairline bg-surface px-2 text-sm"
                />
                <input
                  value={orderCode}
                  onChange={(event) => setOrderCode(event.target.value)}
                  placeholder={vi ? 'Mã đơn sàn' : 'Platform order code'}
                  className="h-9 rounded-lg border border-hairline bg-surface px-2 text-sm"
                />
                {canFilterActor ? (
                  <select
                    value={actorId}
                    onChange={(event) => setActorId(event.target.value)}
                    className="h-9 rounded-lg border border-hairline bg-surface px-2 text-sm"
                  >
                    <option value="">
                      {vi ? 'Mọi người thao tác' : 'All actors'}
                    </option>
                    {actors.map((user) => (
                      <option key={user.id} value={user.id}>
                        {user.name} ({user.email})
                      </option>
                    ))}
                  </select>
                ) : null}
                <label className="inline-flex items-center gap-2 text-sm text-ink">
                  <input
                    type="checkbox"
                    checked={mine}
                    onChange={(event) => setMine(event.target.checked)}
                  />
                  {vi ? 'Chỉ việc của tôi' : 'Only my actions'}
                </label>
              </div>
              {error ? (
                <p className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                  {error}
                </p>
              ) : null}
              {loading ? (
                <div className="flex justify-center py-16">
                  <Loader2 className="h-5 w-5 animate-spin text-ink-muted" />
                </div>
              ) : items.length === 0 ? (
                <p className="text-sm text-ink-subtle">
                  {vi ? 'Không có thao tác trong khoảng lọc.' : 'No activity in this filter.'}
                </p>
              ) : (
                <div className="space-y-4">
                  {groupHistoryByDay(items).map((day) => (
                    <section key={day.key}>
                      <h2 className="mb-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">
                        {historyDayHeading(day.headingIso, vi)}
                      </h2>
                      <ul className="space-y-2">
                  {day.items.map((item) => {
                    const expanded = selectedItemId === item.id
                    return (
                    <li
                      key={item.id}
                      className="rounded-lg border border-hairline bg-surface px-3 py-2 text-sm"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedItemId((current) =>
                            current === item.id ? null : item.id,
                          )
                        }
                        aria-expanded={expanded}
                        className="w-full text-left"
                      >
                        <p className="font-medium text-ink">{hideActivityIds(item.summary) || (vi ? 'Thao tác đã ghi nhận' : 'Activity recorded')}</p>
                        <p className="text-xs text-ink-muted">
                          {formatDateTime(item.occurredAt)}
                          {item.categoryLabel ? ` · ${item.categoryLabel}` : ''}
                          {item.actor?.name ? ` · ${hideActivityIds(item.actor.name)}` : ''}
                          {item.skus.length > 0 ? ` · ${hideActivityIds(item.skus.join(', '))}` : ''}
                        </p>
                      </button>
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
                          className="text-xs text-primary"
                        >
                          {vi ? 'Xem cả đơn' : 'View whole order'}
                        </Link>
                      ) : null}
                      {expanded ? <ActivityDetails item={item} locale={locale} admin={admin} /> : null}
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
                  <select
                    value={pageSize}
                    onChange={(event) => setPageSize(Number(event.target.value))}
                    className="h-8 rounded-lg border border-hairline bg-surface px-2 text-sm text-ink"
                  >
                    {PAGE_SIZES.map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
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
              {timelineError ? (
                <p className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                  {timelineError}
                </p>
              ) : null}
              {timelineLoading ? (
                <div className="flex justify-center py-16">
                  <Loader2 className="h-5 w-5 animate-spin text-ink-muted" />
                </div>
              ) : timelineItems.length === 0 ? (
                <p className="text-sm text-ink-subtle">
                  {timelineGroupId
                    ? vi ? 'Chưa có thao tác cho nhóm đơn này.' : 'No activity for this order group.'
                    : vi
                      ? 'Nhập mã nhóm hoặc chọn Xem cả đơn từ danh sách thao tác.'
                      : 'Enter a group code or choose View whole order from the activity list.'}
                </p>
              ) : (
                <ol className="space-y-2">
                  {timelineItems.map((item) => (
                    <li
                      key={item.id}
                      className="rounded-lg border border-hairline bg-surface px-3 py-2 text-sm"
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
