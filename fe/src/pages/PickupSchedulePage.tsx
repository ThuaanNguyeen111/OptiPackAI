import { ChevronLeft, ChevronRight, RefreshCw, Search, Settings2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { getPickupSchedule, handOverParcels, setExpressWarnMinutes } from '../api/pickup-schedule.api'
import { changePickupShift, listPickupShifts, simulateCarrierStatus, syncCarrierShipment } from '../api/shipments.api'
import { ScheduleShipmentCard } from '../components/shipping/ScheduleShipmentCard'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { Button } from '../components/ui/Button'
import { Checkbox } from '../components/ui/Choice'
import { EmptyState } from '../components/ui/EmptyState'
import { Modal } from '../components/ui/Modal'
import { CountInput, Input } from '../components/ui/Input'
import { PageHeader } from '../components/ui/PageHeader'
import { Select } from '../components/ui/Select'
import { Spinner } from '../components/ui/Spinner'
import { useToast } from '../components/ui/toast-context'
import { useConfirm } from '../components/ui/use-confirm'
import { useAuth } from '../context/use-auth'
import { usePortal } from '../context/use-portal'
import { formatApiError } from '../lib/api'
import {
  addDays,
  codeMatches,
  columnTotals,
  countdownLabel,
  expressEntries,
  expressTone,
  hasWaiting,
  inExpressLane,
  isLate,
  MISSING_REASON_LABELS,
  parcelKey,
  rowCodes,
  scheduleColumns,
  searchKey,
  shiftHours,
  shiftLabel,
  vnDate,
  type HandoverMissingReason,
  type ParcelRef,
  type PickupSchedule,
  type ScheduleColumn,
  type ScheduleRow,
  type ShiftSlot,
} from '../lib/pickup-schedule'
import { platformName } from '../lib/platforms'
import { UserRole } from '../types/auth'
import { formatGAsKg } from '../utils/units'

const RELOAD_MS = 60_000
const TICK_MS = 30_000

const TONE_CLASS = {
  ok: 'border-line bg-surface',
  warning: 'border-warning/60 bg-warning-soft',
  danger: 'border-danger/60 bg-danger-soft',
}

/** AOFP-771 — lịch bàn giao kiện cho hãng theo ngày. Nhân viên kho chỉ xem. */
export function PickupSchedulePage() {
  const { locale } = usePortal()
  const { session } = useAuth()
  const { toast } = useToast()
  const { confirm, confirmDialog } = useConfirm()
  const vi = locale === 'vi'
  const canEdit = session?.role === UserRole.ADMIN || session?.role === UserRole.SHIPPING_COORDINATOR
  const isAdmin = session?.role === UserRole.ADMIN

  const [nowMs, setNowMs] = useState(() => Date.now())
  const [date, setDate] = useState(() => vnDate(Date.now()))
  const [schedule, setSchedule] = useState<PickupSchedule | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [shifts, setShifts] = useState<ShiftSlot[]>([])
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set())
  const [busy, setBusy] = useState(false)
  const [warnDraft, setWarnDraft] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  // Ngày đang chọn, để phản hồi về trễ của ngày cũ không ghi đè lịch.
  const dateRef = useRef(date)

  const load = useCallback(async () => {
    try {
      const next = await getPickupSchedule(date)
      if (dateRef.current !== date) return
      setSchedule(next)
      setError(null)
      // Ca còn nhận chỉ cần cho người được đổi ca; không lấy được thì lịch vẫn xem được.
      const carriers = [...new Set(next.rows.map((row) => row.carrierCode).filter((c): c is string => Boolean(c)))]
      const lists = canEdit
        ? await Promise.all(
            carriers.map((code) =>
              listPickupShifts(code)
                .then((list) => list.map((shift) => ({ carrierCode: code, ...shift })))
                .catch(() => []),
            ),
          )
        : []
      if (dateRef.current === date) setShifts(lists.flat())
    } catch (err: unknown) {
      if (dateRef.current === date) setError(formatApiError(err))
    }
  }, [date, canEdit])

  useEffect(() => {
    dateRef.current = date
    void Promise.resolve().then(load)
    const reload = window.setInterval(() => void load(), RELOAD_MS)
    const tick = window.setInterval(() => setNowMs(Date.now()), TICK_MS)
    return () => {
      window.clearInterval(reload)
      window.clearInterval(tick)
    }
  }, [date, load])

  const view = schedule?.date === date ? schedule : null
  const rows = useMemo(() => view?.rows ?? [], [view])
  // Tìm trong lịch của ngày đang xem; chỉ ẩn phần không khớp, không bỏ chọn kiện đã tích.
  const findKey = searchKey(query)
  const searching = findKey !== ''
  const matches = (row: ScheduleRow) => codeMatches(findKey, rowCodes(row))
  const late = rows.filter((row) => !inExpressLane(row) && isLate(row, nowMs) && matches(row))
  const express = (view ? expressEntries(view) : []).filter((entry) =>
    entry.row ? matches(entry.row) : codeMatches(findKey, [entry.groupCode]),
  )
  // Dựng cột từ mọi vận đơn rồi mới lọc, để cột ca không mất tên hãng.
  const columns = scheduleColumns(rows, shifts.filter((shift) => vnDate(Date.parse(shift.from)) === date), nowMs)
    .map((column) => ({ ...column, total: columnTotals(column.rows), rows: column.rows.filter(matches) }))
    .filter((column) => !searching || column.rows.length > 0)
  const unbooked = (view?.unbooked ?? []).filter((group) => codeMatches(findKey, [group.groupCode]))
  const found = rows.filter(matches).length + (view?.isToday ? unbooked.length : 0)

  // Chỉ kiện còn chờ và còn hiện trên lịch mới được tính là đang chọn.
  const chosen: ParcelRef[] = rows.flatMap((row) =>
    row.parcels
      .filter((p) => p.waiting && selected.has(parcelKey(row.shipmentId, p.parcelNo)))
      .map((p) => ({ shipmentId: row.shipmentId, parcelNo: p.parcelNo })),
  )

  const hiddenChosen = chosen.filter((ref) => {
    const row = rows.find((r) => r.shipmentId === ref.shipmentId)
    return row !== undefined && !matches(row)
  }).length

  const run = async (work: () => Promise<string>) => {
    setBusy(true)
    try {
      toast({ message: await work(), tone: 'success' })
    } catch (err: unknown) {
      toast({ message: formatApiError(err), tone: 'danger', persistent: true })
    } finally {
      await load()
      setBusy(false)
    }
  }

  const toggle = (key: string) =>
    setSelected((current) => {
      const next = new Set(current)
      if (!next.delete(key)) next.add(key)
      return next
    })

  const handOver = () =>
    run(async () => {
      await handOverParcels(chosen)
      setSelected(new Set())
      return vi ? `Đã bàn giao ${String(chosen.length)} kiện.` : `Handed over ${String(chosen.length)} parcels.`
    })

  const markMissing = (reason: HandoverMissingReason) =>
    run(async () => {
      await handOverParcels([], chosen.map((ref) => ({ ...ref, reason })))
      setSelected(new Set())
      return vi ? `Đã ghi ${String(chosen.length)} kiện thiếu.` : `Recorded ${String(chosen.length)} missing parcels.`
    })

  const targetsFor = (row: ScheduleRow): ShiftSlot[] =>
    canEdit && row.status === 'awaiting_pickup' && hasWaiting(row)
      ? shifts.filter(
          (shift) =>
            shift.carrierCode === row.carrierCode &&
            (row.pickupShift === null || Date.parse(shift.from) !== Date.parse(row.pickupShift.from)),
        )
      : []

  const move = async (row: ScheduleRow, shift: ShiftSlot) => {
    const accepted = await confirm({
      title: vi ? 'Đổi ca lấy hàng' : 'Change pickup shift',
      message: vi
        ? `Chuyển ${row.shipmentCode} sang ca ${shiftLabel(shift)}? Hãng được báo ngay, mã vận đơn giữ nguyên.`
        : `Move ${row.shipmentCode} to ${shiftLabel(shift)}? The carrier is told now; waybill codes stay.`,
      confirmLabel: vi ? 'Đổi ca' : 'Change',
      cancelLabel: vi ? 'Thôi' : 'Cancel',
    })
    if (!accepted) return
    await run(async () => {
      await changePickupShift(row.shipmentId, shift.id)
      return vi ? `Đã chuyển sang ca ${shiftLabel(shift)}.` : `Moved to ${shiftLabel(shift)}.`
    })
  }

  const drop = (column: ScheduleColumn, shipmentId: string) => {
    const row = rows.find((r) => r.shipmentId === shipmentId)
    const shift = column.shift
    if (!row || !shift) return
    const target = targetsFor(row).find((t) => t.carrierCode === shift.carrierCode && Date.parse(t.from) === Date.parse(shift.from))
    if (target) void move(row, target)
  }

  /** Giả lập hãng đã lấy các kiện ĐÃ BÀN GIAO trong cột — kiện còn thiếu không bị kéo theo. */
  const simulatePickedUp = async (column: ScheduleColumn) => {
    const handed = column.rows.flatMap((row) =>
      row.parcels
        .filter((p) => p.handedOverAt && p.atShop && p.carrierOrderCode)
        .map((p) => ({ id: row.shipmentId, code: p.carrierOrderCode ?? '' })),
    )
    const accepted = await confirm({
      title: vi ? 'Giả lập: hãng đã tới lấy' : 'Simulate: carrier picked up',
      message: vi
        ? `Đánh dấu ${String(handed.length)} kiện đã bàn giao là hãng đã lấy. Chỉ đổi trạng thái trong OptiPack.`
        : `Mark ${String(handed.length)} handed-over parcels as picked up. Only OptiPack changes.`,
      confirmLabel: vi ? 'Giả lập' : 'Simulate',
      cancelLabel: vi ? 'Thôi' : 'Cancel',
    })
    if (!accepted) return
    await run(async () => {
      for (const parcel of handed) await simulateCarrierStatus(parcel.id, 'picked', { orderCode: parcel.code })
      return vi ? `Đã giả lập hãng lấy ${String(handed.length)} kiện.` : `Simulated ${String(handed.length)} pickups.`
    })
  }

  const saveWarn = () => {
    const minutes = Number(warnDraft)
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 240) {
      toast({ message: vi ? 'Nhập số phút từ 5 đến 240.' : 'Enter 5–240 minutes.', tone: 'warning' })
      return
    }
    void run(async () => {
      await setExpressWarnMinutes(minutes)
      setWarnDraft(null)
      return vi ? 'Đã lưu ngưỡng cảnh báo.' : 'Warning threshold saved.'
    })
  }

  /** Quá ca: hỏi lại hãng xem đã lấy chưa; không tự dời ca. */
  const resync = (row: ScheduleRow) =>
    run(async () => {
      await syncCarrierShipment(row.shipmentId)
      return vi ? `Đã đồng bộ ${row.shipmentCode} với hãng.` : `Refreshed ${row.shipmentCode} from the carrier.`
    })

  const today = vnDate(nowMs)
  const chosenWeightG = rows
    .flatMap((row) => row.parcels.map((p) => ({ key: parcelKey(row.shipmentId, p.parcelNo), parcel: p })))
    .filter((item) => item.parcel.waiting && selected.has(item.key))
    .reduce((sum, item) => sum + (item.parcel.weightG ?? 0), 0)

  const pickDate = (next: string) => {
    setDate(next)
    setSelected(new Set())
  }

  /** Chọn cả cột khi tài xế tới lấy một lượt; bấm lại thì bỏ chọn. */
  const toggleColumn = (keys: string[], all: boolean) =>
    setSelected((current) => {
      const next = new Set(current)
      for (const key of keys) {
        if (all) next.delete(key)
        else next.add(key)
      }
      return next
    })

  const clearSearch = () => {
    setQuery('')
    searchRef.current?.focus()
  }

  const card = (row: ScheduleRow) => (
    <ScheduleShipmentCard
      key={row.shipmentId}
      row={row}
      vi={vi}
      canEdit={canEdit}
      selected={selected}
      onToggle={toggle}
      moveTargets={busy ? [] : targetsFor(row)}
      onMove={(target, shift) => void move(target, shift)}
    />
  )

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 max-w-full flex-1 flex-col overflow-hidden bg-transparent">
      <PortalTopBar
        breadcrumbs={[
          { label: 'OptiPackAI', to: '/app' },
          { label: vi ? 'Vận chuyển' : 'Shipping', to: canEdit ? '/app/shipping' : undefined },
          { label: vi ? 'Lịch bàn giao' : 'Pickup schedule' },
        ]}
      />
      {confirmDialog}

      <div className="portal-gutter min-h-0 flex-1 overflow-y-auto pt-5 pb-6">
        <div className="mx-auto max-w-7xl space-y-5">
          <PageHeader
            className="items-center"
            title={vi ? 'Lịch bàn giao' : 'Pickup schedule'}
            titleExtra={
              <Button variant="ghost" size="sm" iconOnly aria-label={vi ? 'Tải lại' : 'Refresh'} onClick={() => void load()}>
                <RefreshCw />
              </Button>
            }
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {isAdmin && view ? (
                  <Button variant="ghost" size="sm" icon={<Settings2 aria-hidden />} onClick={() => setWarnDraft(String(view.expressWarnMinutes))}>
                    {vi ? `Cảnh báo hỏa tốc: ${String(view.expressWarnMinutes)} phút` : `Express warning: ${String(view.expressWarnMinutes)} min`}
                  </Button>
                ) : null}
                <div className="flex items-center gap-1">
                  <Button variant="secondary" iconOnly aria-label={vi ? 'Ngày trước' : 'Previous day'} onClick={() => pickDate(addDays(date, -1))}>
                    <ChevronLeft />
                  </Button>
                  <Input
                    type="date"
                    className="w-44"
                    aria-label={vi ? 'Ngày' : 'Date'}
                    value={date}
                    onChange={(event) => {
                      if (event.target.value) pickDate(event.target.value)
                    }}
                  />
                  <Button variant="secondary" iconOnly aria-label={vi ? 'Ngày sau' : 'Next day'} onClick={() => pickDate(addDays(date, 1))}>
                    <ChevronRight />
                  </Button>
                </div>
                {date !== today ? (
                  <Button variant="secondary" onClick={() => pickDate(today)}>
                    {vi ? 'Hôm nay' : 'Today'}
                  </Button>
                ) : null}
              </div>
            }
          />

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="relative w-full max-w-md">
              <Input
                ref={searchRef}
                prefix={<Search aria-hidden />}
                className="pr-10"
                aria-label={vi ? 'Tìm trong lịch' : 'Search the schedule'}
                placeholder={vi ? 'Tìm mã vận đơn, mã nhóm, mã hãng…' : 'Find waybill, group or carrier code…'}
                autoComplete="off"
                spellCheck={false}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  // Máy quét gửi Enter: bôi đen để lần quét sau ghi đè.
                  if (event.key === 'Enter') event.currentTarget.select()
                  if (event.key === 'Escape') setQuery('')
                }}
              />
              {query ? (
                <Button
                  variant="ghost"
                  size="sm"
                  iconOnly
                  className="absolute top-1/2 right-1 -translate-y-1/2"
                  aria-label={vi ? 'Xóa ô tìm' : 'Clear search'}
                  onClick={clearSearch}
                >
                  <X />
                </Button>
              ) : null}
            </div>
            <p aria-live="polite" className="text-sm text-ink-muted">
              {searching && view && found > 0 ? (vi ? `${String(found)} kết quả` : `${String(found)} results`) : ''}
            </p>
          </div>

          {searching && view && found === 0 ? (
            <EmptyState
              title={
                vi
                  ? `Không thấy «${query.trim()}» trong lịch ngày ${date.slice(8)}/${date.slice(5, 7)}`
                  : `No match for “${query.trim()}” on ${date}`
              }
              description={
                canEdit
                  ? vi
                    ? 'Đổi ngày để tìm tiếp, hoặc tìm ở trang Vận chuyển.'
                    : 'Try another day, or search the Shipping page.'
                  : vi
                    ? 'Đổi ngày để tìm tiếp.'
                    : 'Try another day.'
              }
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="secondary" onClick={clearSearch}>
                    {vi ? 'Xóa tìm kiếm' : 'Clear search'}
                  </Button>
                  {canEdit ? (
                    <Link to={`/app/shipping?q=${encodeURIComponent(query.trim())}`} className="self-center text-sm font-semibold text-primary underline">
                      {vi ? 'Tìm ở trang Vận chuyển' : 'Search Shipping'}
                    </Link>
                  ) : null}
                </div>
              }
            />
          ) : null}

          {error ? (
            <p role="alert" className="rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-sm text-danger">
              {error}
            </p>
          ) : null}
          {!view && !error ? <Spinner size="sm" label={vi ? 'Đang tải lịch…' : 'Loading schedule…'} /> : null}

          {late.length > 0 ? (
            <section aria-label={vi ? 'Quá ca chưa bàn giao' : 'Late'} className="space-y-2 rounded-lg border border-danger/60 bg-danger-soft p-3">
              <h2 className="text-sm font-bold text-danger">
                {vi ? `Quá ca chưa bàn giao (${String(late.length)})` : `Past shift, not handed over (${String(late.length)})`}
              </h2>
              <div className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {late.map((row) => (
                  <div key={row.shipmentId} className="space-y-1">
                    {card(row)}
                    {canEdit ? (
                      <Button size="sm" variant="secondary" disabled={busy} onClick={() => void resync(row)}>
                        {vi ? 'Đồng bộ lại' : 'Refresh from carrier'}
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {express.length > 0 ? (
            <section aria-label={vi ? 'Hỏa tốc' : 'Express'} className="space-y-2">
              <h2 className="text-sm font-bold text-ink">{vi ? `Hỏa tốc (${String(express.length)})` : `Express (${String(express.length)})`}</h2>
              <div className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {express.map((entry) => {
                  const tone = expressTone(entry.deadline, entry.etaTo, nowMs, view?.expressWarnMinutes ?? 60)
                  return (
                    <div key={entry.key} className={`space-y-2 rounded-lg border p-2 ${TONE_CLASS[tone]}`}>
                      <p className={`px-1 text-xs font-bold ${tone === 'danger' ? 'text-danger' : 'text-ink'}`}>
                        {entry.row
                          ? vi ? 'Hạn giao 3H: ' : '3H deadline: '
                          : vi ? 'Hạn tạo vận đơn: ' : 'Create shipment by: '}
                        {countdownLabel(entry.deadline, nowMs, vi)}
                        {entry.etaTo && Date.parse(entry.etaTo) > Date.parse(entry.deadline)
                          ? vi ? ' · hãng dự kiến giao trễ hạn' : ' · carrier ETA is late'
                          : ''}
                      </p>
                      {entry.row ? (
                        card(entry.row)
                      ) : (
                        <p className="px-1 text-xs text-ink">
                          <span className="font-mono font-bold">{entry.groupCode}</span>
                          {' · '}
                          {vi ? 'chưa có vận đơn' : 'no shipment yet'}
                          {canEdit ? (
                            <>
                              {' · '}
                              <Link to={`/app/shipping?groupId=${entry.orderGroupId}`} className="font-semibold text-primary underline">
                                {vi ? 'Tạo vận đơn' : 'Create'}
                              </Link>
                            </>
                          ) : null}
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>
          ) : null}

          {view && !searching && !view.isToday && columns.length === 0 && express.length === 0 && late.length === 0 ? (
            <EmptyState title={vi ? 'Không có vận đơn hẹn lấy trong ngày này' : 'Nothing scheduled for this day'} />
          ) : null}

          {view && found + (searching ? 0 : 1) > 0 ? (
            <div
              className={`grid grid-flow-col gap-3 overflow-x-auto pb-2 ${searching ? 'auto-cols-[minmax(17rem,24rem)]' : 'auto-cols-[minmax(17rem,1fr)]'}`}
            >
              {columns.map((column) => {
                const canSimulate = !searching && canEdit && view.canSimulate && column.rows.some((r) => r.parcels.some((p) => p.handedOverAt && p.atShop))
                const shiftName = column.shift ? shiftLabel(column.shift) : vi ? 'Chưa hẹn ca' : 'No shift'
                const title = `${column.carrierName} · ${shiftName}`
                const waiting = column.rows.flatMap((row) =>
                  row.parcels.filter((p) => p.waiting).map((p) => parcelKey(row.shipmentId, p.parcelNo)),
                )
                const allChosen = waiting.length > 0 && waiting.every((key) => selected.has(key))
                return (
                  <section
                    key={column.key}
                    aria-label={title}
                    onDragOver={(event) => {
                      if (canEdit && column.shift) event.preventDefault()
                    }}
                    onDrop={(event) => {
                      event.preventDefault()
                      drop(column, event.dataTransfer.getData('text/plain'))
                    }}
                    className="space-y-2 rounded-lg border border-line bg-surface-alt p-2"
                  >
                    <header className="space-y-1.5 px-1">
                      <div>
                        <h2 className="text-base font-bold tabular-nums text-ink">
                          {column.shift ? (vnDate(Date.parse(column.shift.from)) === date ? shiftHours(column.shift) : shiftName) : shiftName}
                        </h2>
                        <p className="text-xs text-ink-subtle">
                          {column.carrierName} ·{' '}
                          {searching
                            ? vi
                              ? `khớp ${String(columnTotals(column.rows).parcels)}/${String(column.total.parcels)} kiện`
                              : `${String(columnTotals(column.rows).parcels)}/${String(column.total.parcels)} parcels match`
                            : `${String(column.total.parcels)} ${vi ? 'kiện' : 'parcels'} · ${formatGAsKg(column.total.weightG)}`}
                        </p>
                      </div>
                      {canEdit && waiting.length > 1 ? (
                        <Checkbox
                          checked={allChosen}
                          onChange={() => toggleColumn(waiting, allChosen)}
                          label={
                            <span className="text-xs">
                              {searching
                                ? vi
                                  ? `Chọn ${String(waiting.length)} kiện đang hiện`
                                  : `Select ${String(waiting.length)} shown`
                                : vi
                                  ? `Chọn cả cột (${String(waiting.length)} kiện)`
                                  : `Select column (${String(waiting.length)})`}
                            </span>
                          }
                          aria-label={`${vi ? 'Chọn cả cột' : 'Select column'} ${title}`}
                        />
                      ) : null}
                      {canSimulate ? (
                        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void simulatePickedUp(column)}>
                          {vi ? 'Demo: hãng đã tới lấy' : 'Demo: picked up'}
                        </Button>
                      ) : null}
                    </header>
                    {column.rows.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-line-strong px-3 py-8 text-center text-xs text-ink-subtle">
                        {canEdit && column.shift
                          ? vi ? 'Kéo vận đơn từ cột khác vào đây để đổi sang ca này.' : 'Drag a shipment here to move it to this shift.'
                          : vi ? 'Chưa có vận đơn.' : 'No shipments.'}
                      </p>
                    ) : (
                      column.rows.map(card)
                    )}
                  </section>
                )
              })}
              {view.isToday && (!searching || unbooked.length > 0) ? (
                <section
                  aria-label={vi ? 'Đã đóng gói, chưa có vận đơn' : 'Packed, no shipment'}
                  className="space-y-2 rounded-lg border border-dashed border-line-strong p-2"
                >
                  <header className="px-1">
                    <h2 className="text-base font-bold text-ink">{vi ? 'Chưa có vận đơn' : 'No shipment yet'}</h2>
                    <p className="text-xs text-ink-subtle">
                      {vi ? `Đã đóng gói · ${String(unbooked.length)} nhóm đơn` : `Packed · ${String(unbooked.length)} groups`}
                    </p>
                  </header>
                  <ul className="space-y-1.5">
                    {unbooked.map((group) => {
                      const body = (
                        <>
                          <span className="min-w-0 space-y-1">
                            <span className="block text-sm font-semibold text-ink">
                              {group.recipientNames?.length ? group.recipientNames.join(', ') : vi ? 'Chưa có tên người nhận' : 'No recipient name'}
                            </span>
                            <span className="block text-ink-muted">
                              {[
                                (group.platforms ?? []).map(platformName).join(' + '),
                                `${String(group.parcelCount)} ${vi ? 'kiện' : 'parcels'}`,
                                formatGAsKg(group.weightG),
                                group.express ? (vi ? 'hỏa tốc' : 'express') : '',
                              ].filter(Boolean).join(' · ')}
                            </span>
                            <span className="block truncate font-mono text-ink-subtle">{group.groupCode}</span>
                          </span>
                          {canEdit ? <span className="shrink-0 self-center font-semibold text-primary">{vi ? 'Tạo vận đơn' : 'Create'}</span> : null}
                        </>
                      )
                      const box = 'flex items-center justify-between gap-2 rounded-lg border border-line bg-surface p-3 text-xs'
                      return (
                        <li key={group.orderGroupId}>
                          {canEdit ? (
                            <Link to={`/app/shipping?groupId=${group.orderGroupId}`} className={`${box} hover:bg-surface-alt focus-visible:outline-2 focus-visible:outline-focus`}>
                              {body}
                            </Link>
                          ) : (
                            <div className={box}>{body}</div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {canEdit && chosen.length > 0 ? (
        <footer className="portal-gutter flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-line bg-surface py-3">
          <p className="text-sm font-semibold text-ink">
            {vi ? `Đã chọn ${String(chosen.length)} kiện` : `${String(chosen.length)} parcels selected`} · {formatGAsKg(chosenWeightG)}
            {hiddenChosen > 0 ? (
              <span className="font-normal text-ink-muted">
                {' · '}
                {vi ? `${String(hiddenChosen)} kiện đang ẩn do tìm kiếm` : `${String(hiddenChosen)} hidden by search`}
              </span>
            ) : null}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" onClick={() => setSelected(new Set())}>
              {vi ? 'Bỏ chọn' : 'Clear'}
            </Button>
            <Select
              value=""
              className="w-52"
              disabled={busy}
              placeholder={vi ? 'Ghi thiếu, lý do…' : 'Missing, reason…'}
              aria-label={vi ? 'Lý do thiếu kiện' : 'Missing reason'}
              options={Object.entries(MISSING_REASON_LABELS).map(([value, label]) => ({ value, label: label[vi ? 'vi' : 'en'] }))}
              onChange={(value) => void markMissing(value as HandoverMissingReason)}
            />
            <Button disabled={busy} onClick={() => void handOver()}>
              {vi ? `Đã bàn giao (${String(chosen.length)} kiện)` : `Handed over (${String(chosen.length)})`}
            </Button>
          </div>
        </footer>
      ) : null}

      <Modal
        open={warnDraft !== null}
        onClose={() => setWarnDraft(null)}
        title={vi ? 'Cảnh báo hỏa tốc' : 'Express warning'}
        size="sm"
        busy={busy}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setWarnDraft(null)}>
              {vi ? 'Thôi' : 'Cancel'}
            </Button>
            <Button disabled={busy} onClick={saveWarn}>
              {vi ? 'Lưu' : 'Save'}
            </Button>
          </>
        }
      >
        <CountInput
          label={vi ? 'Tô vàng khi còn dưới (phút)' : 'Turn yellow under (minutes)'}
          value={warnDraft ?? ''}
          onChange={(event) => setWarnDraft(event.target.value)}
        />
      </Modal>
    </div>
  )
}
