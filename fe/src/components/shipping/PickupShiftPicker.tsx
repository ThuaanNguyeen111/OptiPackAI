import { useEffect, useState } from 'react'
import type { PickupShift } from '@optipack/ops-core/shipments'
import { listPickupShifts } from '../../api/shipments.api'
import { Button } from '../ui/Button'
import { Select } from '../ui/Select'
import { Spinner } from '../ui/Spinner'
import { shiftLabel } from '../../lib/pickup-schedule'

/**
 * AOFP-771 — chọn ca hãng tới kho lấy hàng, mặc định ca sớm nhất còn nhận. Hãng không có ca thì không
 * hiện gì. Không lấy được ca vẫn tạo được vận đơn (hãng tự xếp). Đổi hãng: đặt `key` mới ở nơi gọi.
 * `onChange` phải ổn định (hàm set state).
 */
export function PickupShiftPicker({
  carrierCode,
  vi,
  onChange,
}: {
  carrierCode: string
  vi: boolean
  onChange: (shift: PickupShift | null) => void
}) {
  const [shifts, setShifts] = useState<PickupShift[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [picked, setPicked] = useState<number | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    void listPickupShifts(carrierCode)
      .then((list) => {
        if (cancelled) return
        setShifts(list)
        setFailed(false)
        setPicked(list[0]?.id ?? null)
        onChange(list[0] ?? null)
      })
      .catch(() => {
        if (cancelled) return
        setShifts([])
        setFailed(true)
        onChange(null)
      })
    return () => {
      cancelled = true
      onChange(null)
    }
  }, [carrierCode, attempt, onChange])

  if (shifts === null) {
    return (
      <p className="flex items-center gap-2 text-xs text-ink-muted">
        <Spinner label="" />
        {vi ? 'Đang lấy ca lấy hàng…' : 'Loading pickup shifts…'}
      </p>
    )
  }

  if (failed) {
    return (
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-ink-muted">
          {vi
            ? 'Không lấy được ca lấy hàng. Vẫn tạo được vận đơn, hãng tự xếp ca.'
            : 'Could not load pickup shifts. You can still create the shipment; the carrier picks the shift.'}
        </p>
        <Button onClick={() => setAttempt((n) => n + 1)} variant="ghost" size="sm" className="whitespace-nowrap text-xs">
          {vi ? 'Thử lại' : 'Retry'}
        </Button>
      </div>
    )
  }

  if (shifts.length === 0) return null

  return (
    <Select
      label={vi ? 'Ca hãng tới lấy' : 'Carrier pickup shift'}
      value={picked === null ? '' : String(picked)}
      onChange={(next) => {
        const shift = shifts.find((row) => String(row.id) === next) ?? null
        setPicked(shift?.id ?? null)
        onChange(shift)
      }}
      options={shifts.map((shift) => ({ value: String(shift.id), label: shiftLabel(shift) }))}
    />
  )
}
