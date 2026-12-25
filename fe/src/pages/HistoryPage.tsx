import { useAbortPrevious } from '../hooks/useAbortPrevious'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, Download, RefreshCw, Search } from 'lucide-react'
import {
  exportHistoryCsv,
  getOrderGroupTimeline,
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
import { formatApiError, isRequestCanceled } from '../lib/api'
import type { AdminUser } from '../types/admin'
import { UserRole } from '../types/auth'
import { HistoryDetail } from '../components/history/HistoryDetail'
import { CategoryTag, HistoryRow, Sentence } from '../components/history/HistoryRow'
import { cn } from '../lib/cn'
import { dayHeading, groupByDay, groupLabel, historyDayRange, historySentence } from '../lib/history-view'
import { Alert } from '../components/ui/Alert'
import { Drawer } from '../components/ui/Modal'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/Tabs'
import { Select } from '../components/ui/Select'
import { Checkbox } from '../components/ui/Choice'
import { Spinner } from '../components/ui/Spinner'

const PAGE_SIZES = [20, 50, 100] as const

const WIDE = '(min-width: 1200px)'
function subscribeWide(onChange: () => void): () => void {
  const media = window.matchMedia(WIDE)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

const SEARCH_DELAY_MS = 350

/** Lên, xuống để đi giữa các dòng, kể cả qua ngày khác. */
function moveFocus(event: KeyboardEvent<HTMLElement>): void {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-his]'))
  const at = rows.indexOf(event.target as HTMLElement)
  const next = rows[at + (event.key === 'ArrowDown' ? 1 : -1)]
  if (at < 0 || !next) return
  event.preventDefault()
  next.focus()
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
  // Một ô tìm thay cho ô SKU và ô Mã đơn sàn; chờ ngừng gõ rồi mới gọi API.
  const [draft, setDraft] = useState('')
  const [q, setQ] = useState('')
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

  const badRange = from !== '' && to !== '' && from > to
  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => false)

  useEffect(() => {
    if (draft.trim() === q) return
    const timer = window.setTimeout(() => setQ(draft.trim()), SEARCH_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [draft, q])

  const query = useMemo((): HistoryQuery => {
    return {
      ...(category ? { category } : {}),
      ...(badRange ? {} : historyDayRange(from, to)),
      ...(q ? { q } : {}),
      ...(mine ? { mine: true } : {}),
      ...(canFilterActor && actorId ? { actor_id: actorId } : {}),
      limit: pageSize,
    }
  }, [category, from, to, badRange, q, mine, actorId, canFilterActor, pageSize])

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

  const rows = tab === 'list' ? items : timelineItems
  const selected = rows.find((item) => item.id === selectedItemId) ?? null
  const filtered = Boolean(category || from || to || q || mine || actorId)
  const historyPath = shell === 'admin' ? '/app/admin/history' : '/app/history'
  // Mã NG-… lấy từ chính các mốc của nhóm; đang tải thì hiện mã đã nhập.
  const timelineLabel = groupLabel(timelineItems.find((item) => item.orderGroupCode)?.orderGroupCode, timelineGroupId)

  function showTab(next: 'list' | 'timeline'): void {
    setSelectedItemId(null)
    setTab(next)
  }

  function clearFilters(): void {
    setCategory('')
    setFrom('')
    setTo('')
    setDraft('')
    setQ('')
    setMine(false)
    setActorId('')
  }

  function closeDetail(): void {
    const id = selectedItemId
    setSelectedItemId(null)
    window.setTimeout(() => {
      document.querySelector<HTMLElement>(`[data-his="${CSS.escape(id ?? '')}"]`)?.focus()
    }, 0)
  }

  const days = (list: HistoryItem[]) =>
    groupByDay(list).map((group) => (
      <section key={group.day} className="his-day">
        <h2>{dayHeading(group.day, vi, new Date())}</h2>
        <ul>
          {group.items.map((item) => (
            <HistoryRow
              key={item.id}
              item={item}
              locale={locale}
              active={item.id === selectedItemId}
              showStatus={tab === 'timeline'}
              onOpen={() => setSelectedItemId(item.id)}
            />
          ))}
        </ul>
      </section>
    ))

  const detail = selected ? (
    <HistoryDetail
      key={selected.id}
      item={selected}
      locale={locale}
      groupHref={tab === 'list' && selected.orderGroupId ? `${historyPath}?group=${selected.orderGroupId}` : null}
      onOpenGroup={() => {
        setTimelineGroupId(selected.orderGroupId ?? '')
        setTimelineCode('')
        showTab('timeline')
      }}
    />
  ) : null

  const aside = wide && rows.length > 0 ? (
    <aside className="his-aside" aria-live="polite">
      {selected ? (
        <>
          <CategoryTag item={selected} />
          <h2><Sentence text={historySentence(selected, vi)} /></h2>
          {detail}
        </>
      ) : (
        <p className="py-8 text-center text-sm text-ink-subtle">{vi ? 'Bấm một thao tác để xem chi tiết' : 'Select an activity to see its details'}</p>
      )}
    </aside>
  ) : null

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
        <div className="mx-auto w-full max-w-7xl">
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

          <Tabs value={tab} onValueChange={(next) => showTab(next === 'timeline' ? 'timeline' : 'list')} className="mb-3">
            <TabsList aria-label={vi ? 'Cách xem' : 'View'}>
              <TabsTrigger value="list">{vi ? 'Danh sách' : 'List'}</TabsTrigger>
              <TabsTrigger value="timeline">{vi ? 'Dòng thời gian' : 'Timeline'}</TabsTrigger>
            </TabsList>
          </Tabs>

          {tab === 'list' ? (
            <>
              <div className="his-filters">
                <Input
                  type="search"
                  prefix={<Search aria-hidden />}
                  value={draft}
                  maxLength={100}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder={vi ? 'Mã đơn, mã nhóm, mã phiếu hoặc SKU' : 'Order, group, slip code or SKU'}
                  aria-label={vi ? 'Mã đơn, mã nhóm, mã phiếu hoặc SKU' : 'Order, group, slip code or SKU'}
                />
                <Select
                  value={String(category)}
                  onChange={(next) => setCategory(next)}
                  aria-label={vi ? 'Loại thao tác' : 'Category'}
                  className="his-pick"
                  options={[
                    { value: '', label: vi ? 'Mọi loại' : 'All categories' },
                    ...categories.map((row) => ({ value: String(row.code), label: row.label })),
                  ]}
                />
                {canFilterActor ? (
                  <Select
                    value={String(actorId)}
                    onChange={(next) => setActorId(next)}
                    aria-label={vi ? 'Người thao tác' : 'Actor'}
                    className="his-pick"
                    options={[
                      { value: '', label: vi ? 'Mọi người' : 'Everyone' },
                      ...actors.map((user) => ({ value: String(user.id), label: `${user.name} (${user.email})` })),
                    ]}
                  />
                ) : null}
                <div className="his-dates">
                  <Input type="date" value={from} max={to || undefined} aria-label={vi ? 'Từ ngày' : 'From'} onChange={(event) => setFrom(event.target.value)} />
                  <span>{vi ? 'đến' : 'to'}</span>
                  <Input type="date" value={to} min={from || undefined} aria-label={vi ? 'Đến ngày' : 'To'} onChange={(event) => setTo(event.target.value)} />
                </div>
                <label className="inline-flex min-h-9 items-center gap-2 text-sm text-ink">
                  <Checkbox checked={mine} onChange={(event) => setMine(event.target.checked)} />
                  {vi ? 'Chỉ việc của tôi' : 'Only my actions'}
                </label>
              </div>
              {badRange ? (
                <p role="alert" className="mt-1 text-sm text-danger">
                  {vi ? 'Từ ngày phải trước đến ngày. Danh sách bên dưới chưa lọc theo ngày.' : 'From must be before to. The list below is not filtered by date.'}
                </p>
              ) : null}
              <div className="his-split">
              <div aria-busy={loading} onKeyDown={moveFocus}>
              {error ? (
                <Alert tone="danger" className="mt-4">
                  <span className="flex flex-wrap items-center justify-between gap-3">
                    <span>{error}</span>
                    <Button size="sm" variant="secondary" onClick={() => void load()}>{vi ? 'Thử lại' : 'Try again'}</Button>
                  </span>
                </Alert>
              ) : null}
              {loading && items.length === 0 ? (
                <div className="flex justify-center py-16">
                  <Spinner size="md" className="text-ink-muted" />
                </div>
              ) : items.length === 0 ? (
                error ? null : (
                  <EmptyState
                    className="mt-4"
                    title={filtered ? (vi ? 'Không có thao tác trong khoảng lọc' : 'No activity in this filter') : vi ? 'Chưa có thao tác nào được ghi' : 'No activity recorded yet'}
                    description={q ? (vi ? 'Ô tìm chỉ khớp khi gõ đủ mã.' : 'Type the full code to match.') : undefined}
                    action={filtered ? <Button variant="secondary" size="sm" onClick={clearFilters}>{vi ? 'Xóa bộ lọc' : 'Clear filters'}</Button> : undefined}
                  />
                )
              ) : (
                <div className={cn(loading && 'opacity-60')}>{days(items)}</div>
              )}
              {items.length > 0 ? (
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
              ) : null}
              </div>
              {aside}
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
                    <span className="font-mono font-semibold">{timelineLabel}</span>
                    {!timelineLoading && timelineItems.length > 0 ? (
                      <span className="text-ink-muted">
                        {', '}
                        {vi ? `${timelineItems.length} thao tác` : `${timelineItems.length} actions`}
                      </span>
                    ) : null}
                  </p>
                  <Button variant="secondary" size="sm" onClick={() => showTab('list')}>
                    <ArrowLeft className="h-4 w-4" />
                    {vi ? `Về danh sách (trang ${page})` : `Back to list (page ${page})`}
                  </Button>
                </div>
              ) : null}
              {timelineError ? (
                <Alert tone="danger" className="mt-4">
                  <span className="flex flex-wrap items-center justify-between gap-3">
                    <span>{timelineError}</span>
                    <Button size="sm" variant="secondary" onClick={() => void loadTimeline(timelineGroupId)}>{vi ? 'Thử lại' : 'Try again'}</Button>
                  </span>
                </Alert>
              ) : null}
              {timelineLoading ? (
                <div className="flex justify-center py-16">
                  <Spinner size="md" className="text-ink-muted" />
                </div>
              ) : timelineError ? null : timelineItems.length === 0 ? (
                <p className="text-sm text-ink-subtle">
                  {timelineGroupId
                    ? vi ? 'Chưa có thao tác cho nhóm đơn này.' : 'No activity for this order group.'
                    : vi
                      ? 'Nhập mã nhóm, hoặc mở một thao tác trong Danh sách rồi bấm "Xem nhóm".'
                      : 'Enter a group code, or open an activity in the List and choose "View group".'}
                </p>
              ) : (
                <div className="his-split">
                  <div className="his-line" onKeyDown={moveFocus}>{days(timelineItems)}</div>
                  {aside}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {!wide && selected ? (
        <Drawer
          open
          onClose={closeDetail}
          className="max-w-md"
          closeLabel={vi ? 'Đóng' : 'Close'}
          title={<Sentence text={historySentence(selected, vi)} />}
          description={<CategoryTag item={selected} />}
        >
          {detail}
        </Drawer>
      ) : null}
    </div>
  )
}
