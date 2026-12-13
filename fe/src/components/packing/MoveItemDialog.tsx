import { useState } from 'react'
import { ADJUSTMENT_REASONS, PACKING_REASON_LABELS, type AdjustmentReason, type PackingPlan } from '../../types/packing-plan'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { Select } from '../ui/Select'
import { moveTargets, skuChoices } from './move-item'

const NEW_PARCEL = 'new'

export type MoveItemInput = {
  parcelNo: number
  itemKey: string
  /** null = tách ra kiện mới. */
  toParcelNo: number | null
  reason: AdjustmentReason
  note?: string
}

/** Chuyển một món sang kiện khác hoặc tách ra kiện mới; BE tự xếp lại và chọn thùng. */
export function MoveItemDialog({
  vi,
  plan,
  initialParcelNo,
  busy,
  onClose,
  onSubmit,
}: {
  vi: boolean
  plan: PackingPlan
  initialParcelNo: number | null
  busy: boolean
  onClose: () => void
  onSubmit: (input: MoveItemInput) => void
}) {
  const [parcelNo, setParcelNo] = useState(initialParcelNo ?? plan.parcels[0]?.parcelNo ?? 1)
  const [itemKey, setItemKey] = useState('')
  const [target, setTarget] = useState('')
  const [reason, setReason] = useState<AdjustmentReason | ''>('')
  const [note, setNote] = useState('')

  const source = plan.parcels.find((p) => p.parcelNo === parcelNo)
  const items = source?.placements ?? []
  const targets = source && itemKey ? moveTargets(plan, source, itemKey) : []
  // Kiện chỉ có một món thì tách ra kiện mới cũng như cũ.
  const canSplit = items.length > 1
  const noteMissing = reason === 'OTHER' && note.trim().length < 3
  const ready = Boolean(source && itemKey && target && reason) && !noteMissing

  return (
    <Modal
      open
      onClose={onClose}
      busy={busy}
      title={vi ? 'Chuyển món giữa các kiện' : 'Move an item between parcels'}
      closeLabel={vi ? 'Đóng' : 'Close'}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            {vi ? 'Đóng' : 'Close'}
          </Button>
          <Button
            loading={busy}
            disabled={!ready}
            onClick={() =>
              reason &&
              onSubmit({
                parcelNo,
                itemKey,
                toParcelNo: target === NEW_PARCEL ? null : Number(target),
                reason,
                ...(note.trim() ? { note: note.trim() } : {}),
              })
            }
          >
            {vi ? 'Chuyển món' : 'Move item'}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Select
          label={vi ? 'Từ kiện' : 'From parcel'}
          value={String(parcelNo)}
          onChange={(next) => {
            setParcelNo(Number(next))
            setItemKey('')
            setTarget('')
          }}
          options={plan.parcels.map((p) => ({ value: String(p.parcelNo), label: `#${p.parcelNo} ${p.box.code}` }))}
        />
        <Select searchable
          label={vi ? 'Món cần chuyển' : 'Item'}
          placeholder={vi ? 'Chọn món' : 'Choose an item'}
          value={itemKey}
          onChange={(next) => {
            setItemKey(next)
            setTarget('')
          }}
          options={skuChoices(items).map((c) => ({
            value: c.itemKey,
            label: c.sku,
            hint: vi ? `${String(c.count)} cái trong kiện` : `${String(c.count)} in parcel`,
          }))}
        />
        <Select
          label={vi ? 'Chuyển tới' : 'To'}
          placeholder={vi ? 'Chọn kiện đích' : 'Choose destination'}
          value={target}
          disabled={!itemKey}
          onChange={setTarget}
          options={[
            ...targets.map((p) => ({ value: String(p.parcelNo), label: `#${p.parcelNo} ${p.box.code}` })),
            ...(canSplit ? [{ value: NEW_PARCEL, label: vi ? 'Kiện mới (hệ thống chọn thùng)' : 'New parcel' }] : []),
          ]}
        />
        {itemKey && targets.length === 0 && !canSplit ? (
          <p className="text-xs text-ink-muted">
            {vi ? 'Không có kiện nào của cùng đơn để chuyển tới.' : 'No other parcel of this order.'}
          </p>
        ) : null}
        <Select
          label={vi ? 'Lý do' : 'Reason'}
          placeholder={vi ? 'Chọn lý do' : 'Choose a reason'}
          value={reason}
          onChange={(next) => setReason(next as AdjustmentReason)}
          options={ADJUSTMENT_REASONS.map((key) => ({
            value: key,
            label: vi ? PACKING_REASON_LABELS[key].vi : PACKING_REASON_LABELS[key].en,
          }))}
        />
        <Input
          label={reason === 'OTHER' ? (vi ? 'Ghi chú (bắt buộc)' : 'Note (required)') : vi ? 'Ghi chú' : 'Note'}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
    </Modal>
  )
}
