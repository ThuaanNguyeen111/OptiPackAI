import { Link } from 'react-router-dom'
import type { ScheduleParcel, ScheduleRow } from '../../api/pickup-schedule.api'
import { MISSING_REASON_LABELS, parcelKey, type ShiftSlot } from '../../lib/pickup-schedule'
import { formatGAsKg } from '../../utils/units'
import { Checkbox } from '../ui/Choice'
import { Select } from '../ui/Select'
import { StatusBadge } from '../ui/StatusBadge'
import { shiftLabel } from './shift-label'

function parcelNote(parcel: ScheduleParcel, vi: boolean): string {
  if (parcel.handedOverAt) {
    const at = new Date(parcel.handedOverAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
    const by = parcel.handedOverByName ? ` · ${parcel.handedOverByName}` : ''
    return `${vi ? 'Đã bàn giao' : 'Handed over'} ${at}${by}`
  }
  if (!parcel.carrierOrderCode) return vi ? 'Chưa có mã hãng' : 'No carrier code'
  if (!parcel.atShop) return vi ? 'Hãng đã lấy' : 'Picked up'
  if (parcel.missingReason) return `${vi ? 'Thiếu' : 'Missing'}: ${MISSING_REASON_LABELS[parcel.missingReason][vi ? 'vi' : 'en']}`
  return vi ? 'Chờ bàn giao' : 'Waiting'
}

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

/** Một vận đơn trên lịch: kéo cả thẻ sang cột ca khác, hoặc chọn ca bằng danh sách. */
export function ScheduleShipmentCard({ row, vi, canEdit, selected, onToggle, moveTargets, onMove }: Props) {
  const movable = canEdit && moveTargets.length > 0
  return (
    <article
      draggable={movable}
      onDragStart={(event) => event.dataTransfer.setData('text/plain', row.shipmentId)}
      className={`space-y-2 rounded-lg border border-line bg-surface p-3 ${movable ? 'cursor-grab' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          {canEdit ? (
            <Link to={`/app/shipping?groupId=${row.orderGroupId}`} className="block font-mono text-sm font-bold text-ink underline-offset-2 hover:underline">
              {row.shipmentCode}
            </Link>
          ) : (
            <span className="block font-mono text-sm font-bold text-ink">{row.shipmentCode}</span>
          )}
          <span className="block truncate font-mono text-xs text-ink-subtle">{row.groupCode}</span>
        </div>
        {row.status !== 'awaiting_pickup' ? <StatusBadge domain="shipment" status={row.status} locale={vi ? 'vi' : 'en'} /> : null}
        {movable ? (
          <Select
            value=""
            controlSize="sm"
            className="w-28 shrink-0 text-xs"
            placeholder={vi ? 'Đổi ca' : 'Move'}
            aria-label={`${vi ? 'Đổi ca' : 'Change shift'} ${row.shipmentCode}`}
            options={moveTargets.map((shift) => ({ value: shift.from, label: shiftLabel(shift) }))}
            onChange={(value) => {
              const shift = moveTargets.find((s) => s.from === value)
              if (shift) onMove(row, shift)
            }}
          />
        ) : null}
      </div>
      <ul className="space-y-1">
        {row.parcels.map((parcel) => {
          const key = parcelKey(row.shipmentId, parcel.parcelNo)
          const label = `${vi ? 'Kiện' : 'Parcel'} ${String(parcel.parcelNo)} · ${parcel.weightG === null ? '—' : formatGAsKg(parcel.weightG)}`
          return (
            <li key={key} className="flex flex-wrap items-center justify-between gap-x-2 text-xs text-ink">
              <span className="flex items-center gap-2">
              {canEdit && parcel.waiting ? (
                <Checkbox
                  checked={selected.has(key)}
                  onChange={() => onToggle(key)}
                  label={label}
                  aria-label={`${row.shipmentCode} ${label}`}
                />
              ) : (
                <span>{label}</span>
              )}
              {parcel.carrierOrderCode ? <span className="font-mono text-ink-subtle">{parcel.carrierOrderCode}</span> : null}
              </span>
              <span className={parcel.missingReason && !parcel.handedOverAt ? 'font-medium text-danger' : 'text-ink-subtle'}>
                {parcelNote(parcel, vi)}
              </span>
            </li>
          )
        })}
      </ul>
    </article>
  )
}
