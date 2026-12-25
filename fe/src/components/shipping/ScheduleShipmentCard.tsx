import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  columnTotals,
  parcelKey,
  parcelNote,
  shiftLabel,
  type ScheduleParcel,
  type ScheduleRow,
  type ShiftSlot,
} from '../../lib/pickup-schedule'
import { platformName } from '../../lib/platforms'
import { formatGAsKg } from '../../utils/units'
import { Badge } from '../ui/Badge'
import { Checkbox } from '../ui/Choice'
import { Select } from '../ui/Select'
import { StatusBadge } from '../ui/StatusBadge'

const parcelLabel = (parcel: ScheduleParcel, vi: boolean): string =>
  `${vi ? 'Kiện' : 'Parcel'} ${String(parcel.parcelNo)} · ${parcel.weightG === null ? '—' : formatGAsKg(parcel.weightG)}`

const noteClass = (parcel: ScheduleParcel): string =>
  parcel.missingReason && !parcel.handedOverAt ? 'font-medium text-danger' : 'text-ink-subtle'

type Props = {
  row: ScheduleRow
  vi: boolean
  canEdit: boolean
  selected: ReadonlySet<string>
  onToggle: (key: string) => void
  /** Ca có thể chuyển sang; rỗng = không đổi ca được. */
  moveTargets: ShiftSlot[]
  onMove: (row: ScheduleRow, shift: ShiftSlot) => void
}

type Tone = 'warning' | 'success' | 'danger' | 'neutral'

/** Nhãn tình trạng của vận đơn đang chờ hãng lấy, gộp từ các kiện. */
function waitingBadge(row: ScheduleRow, vi: boolean): { tone: Tone; label: string } {
  if (row.parcels.some((p) => p.missingReason && !p.handedOverAt)) return { tone: 'danger', label: vi ? 'Thiếu kiện' : 'Missing parcel' }
  if (row.parcels.some((p) => p.waiting)) return { tone: 'warning', label: vi ? 'Chờ bàn giao' : 'Waiting' }
  if (row.parcels.some((p) => !p.carrierOrderCode)) return { tone: 'neutral', label: vi ? 'Chưa có mã hãng' : 'No carrier code' }
  if (row.parcels.every((p) => p.handedOverAt)) return { tone: 'success', label: vi ? 'Đã bàn giao' : 'Handed over' }
  return { tone: 'success', label: vi ? 'Hãng đã lấy' : 'Picked up' }
}

function CodeRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-ink-subtle">{label}</dt>
      <dd className="min-w-0 truncate text-right font-mono text-ink">{children}</dd>
    </div>
  )
}

/**
 * Một vận đơn trên lịch, đọc từ trên xuống: ai nhận + tình trạng, sàn + số kiện + cân, các mã, đổi ca.
 * Kéo cả thẻ sang cột ca khác, hoặc chọn ca bằng danh sách ở cuối thẻ.
 */
export function ScheduleShipmentCard({ row, vi, canEdit, selected, onToggle, moveTargets, onMove }: Props) {
  const movable = canEdit && moveTargets.length > 0
  const total = columnTotals([row])
  const names = row.recipientNames?.length ? row.recipientNames.join(', ') : vi ? 'Chưa có tên người nhận' : 'No recipient name'
  const platforms = (row.platforms ?? []).map(platformName).join(' + ')
  const only = row.parcels.length === 1 ? row.parcels[0] : undefined
  const badge = waitingBadge(row, vi)
  const pick = (parcel: ScheduleParcel, text: ReactNode) => {
    const key = parcelKey(row.shipmentId, parcel.parcelNo)
    if (!canEdit || !parcel.waiting) return <span className="min-w-0">{text}</span>
    return (
      <Checkbox
        checked={selected.has(key)}
        onChange={() => onToggle(key)}
        label={text}
        aria-label={`${row.shipmentCode} ${parcelLabel(parcel, vi)}`}
      />
    )
  }
  const nameText = <span className="text-sm font-semibold text-ink">{names}</span>
  return (
    <article
      draggable={movable}
      onDragStart={(event) => event.dataTransfer.setData('text/plain', row.shipmentId)}
      className={`space-y-2.5 rounded-lg border border-line bg-surface p-3 ${movable ? 'cursor-grab' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        {only ? pick(only, nameText) : nameText}
        <span className="shrink-0">
          {row.status !== 'awaiting_pickup' ? (
            <StatusBadge domain="shipment" status={row.status} locale={vi ? 'vi' : 'en'} />
          ) : (
            <Badge tone={badge.tone}>{badge.label}</Badge>
          )}
        </span>
      </div>
      <p className="flex items-baseline justify-between gap-3 text-xs text-ink-muted">
        <span className="min-w-0">{platforms}</span>
        <span className="shrink-0 tabular-nums">
          {String(total.parcels)} {vi ? 'kiện' : 'parcels'} · {formatGAsKg(total.weightG)}
        </span>
      </p>
      {row.parcels.length > 1 ? (
        <ul className="space-y-1.5 border-t border-line pt-2.5 text-xs text-ink">
          {row.parcels.map((parcel) => (
            <li key={parcel.parcelNo} className="space-y-0.5">
              <div className="flex items-center justify-between gap-2">
                {pick(parcel, parcelLabel(parcel, vi))}
                <span className={`shrink-0 text-right ${noteClass(parcel)}`}>{parcelNote(parcel, vi)}</span>
              </div>
              {parcel.carrierOrderCode ? <p className="truncate font-mono text-ink-subtle">{parcel.carrierOrderCode}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <dl className="space-y-1 border-t border-line pt-2.5 text-xs">
        <CodeRow label={vi ? 'Vận đơn' : 'Shipment'}>
          {canEdit ? (
            <Link to={`/app/shipping?groupId=${row.orderGroupId}`} className="font-semibold underline-offset-2 hover:underline">
              {row.shipmentCode}
            </Link>
          ) : (
            <span className="font-semibold">{row.shipmentCode}</span>
          )}
        </CodeRow>
        <CodeRow label={vi ? 'Nhóm đơn' : 'Group'}>{row.groupCode}</CodeRow>
        {only?.carrierOrderCode ? <CodeRow label={vi ? 'Mã hãng' : 'Carrier code'}>{only.carrierOrderCode}</CodeRow> : null}
      </dl>
      {only && (only.handedOverAt || only.missingReason) ? <p className={`text-xs ${noteClass(only)}`}>{parcelNote(only, vi)}</p> : null}
      {movable ? (
        <Select
          value=""
          controlSize="sm"
          className="w-full text-xs"
          placeholder={row.pickupShift ? (vi ? 'Đổi ca lấy hàng' : 'Change shift') : vi ? 'Chọn ca lấy hàng' : 'Choose a shift'}
          aria-label={`${vi ? 'Đổi ca' : 'Change shift'} ${row.shipmentCode}`}
          options={moveTargets.map((shift) => ({ value: shift.from, label: shiftLabel(shift) }))}
          onChange={(value) => {
            const shift = moveTargets.find((s) => s.from === value)
            if (shift) onMove(row, shift)
          }}
        />
      ) : null}
    </article>
  )
}
