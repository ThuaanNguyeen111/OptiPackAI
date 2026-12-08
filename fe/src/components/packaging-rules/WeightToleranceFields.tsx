import type { ReactElement } from 'react'
import { Lock } from 'lucide-react'
import { checkTolerance, formatWeightRange, previewWeightRangeG } from '../../lib/weight-tolerance'
import { formatKg } from '../../utils/units'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'
import { Input } from '../ui/Input'
import { FieldLabel } from './settings-ui'

/** Kiện mẫu để Admin thấy ngay tác dụng của 3 con số: túi nhẹ, thùng nhỏ, thùng vừa, thùng nặng. */
const SAMPLE_PARCELS_KG = [0.2, 1, 3, 10]

export function WeightToleranceFields({
  vi,
  canEdit,
  lockedNote,
  ratio,
  minKg,
  maxKg,
  onChange,
}: {
  vi: boolean
  canEdit: boolean
  /** Hiện khi người này sửa được quy tắc khác nhưng không sửa được sai số. */
  lockedNote: boolean
  ratio: number
  minKg: string
  maxKg: string
  onChange: (next: { abnormalWeightThreshold?: number; toleranceMinKg?: string; toleranceMaxKg?: string }) => void
}): ReactElement {
  const check = checkTolerance(minKg, maxKg, vi)
  const previewReady = !check.minError && !check.maxError && ratio >= 0.01 && ratio <= 0.5
  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 text-sm font-medium text-ink">
        {vi ? 'Sai số cân cho phép' : 'Accepted weight difference'}
      </legend>
      {lockedNote ? (
        <p className="flex items-center gap-1.5 text-xs text-ink-muted">
          <Lock className="size-3.5 shrink-0" aria-hidden />
          {vi ? 'Chỉ Admin được chỉnh sai số cân.' : 'Only an Admin can change the weight tolerance.'}
        </p>
      ) : null}
      <div className="grid items-start gap-3 sm:grid-cols-3">
        <FieldLabel label={vi ? 'Theo tỷ lệ (%)' : 'By ratio (%)'} htmlFor="weight">
          <Input
            id="weight"
            type="number"
            min={1}
            max={50}
            step={1}
            inputMode="numeric"
            disabled={!canEdit}
            value={Math.round(ratio * 100)}
            aria-invalid={ratio > 0.5 ? true : undefined}
            onChange={(e) => onChange({ abnormalWeightThreshold: Number(e.target.value) / 100 })}
          />
          {ratio > 0.5 ? <p className="text-xs text-danger">{vi ? 'Tối đa 50%.' : 'At most 50%.'}</p> : null}
        </FieldLabel>
        <FieldLabel label={vi ? 'Được lệch ít nhất (kg)' : 'At least (kg)'} htmlFor="tolerance-min">
          <Input
            id="tolerance-min"
            inputMode="decimal"
            placeholder={vi ? 'Không đặt' : 'Not set'}
            disabled={!canEdit}
            value={minKg}
            aria-invalid={check.minError ? true : undefined}
            aria-describedby="tolerance-help"
            onChange={(e) => onChange({ toleranceMinKg: e.target.value })}
          />
          {check.minError ? <p className="text-xs text-danger">{check.minError}</p> : null}
        </FieldLabel>
        <FieldLabel label={vi ? 'Được lệch nhiều nhất (kg)' : 'At most (kg)'} htmlFor="tolerance-max">
          <Input
            id="tolerance-max"
            inputMode="decimal"
            placeholder={vi ? 'Không đặt' : 'Not set'}
            disabled={!canEdit}
            value={maxKg}
            aria-invalid={check.maxError ? true : undefined}
            aria-describedby="tolerance-help"
            onChange={(e) => onChange({ toleranceMaxKg: e.target.value })}
          />
          {check.maxError ? <p className="text-xs text-danger">{check.maxError}</p> : null}
        </FieldLabel>
      </div>
      <p id="tolerance-help" className="text-xs text-ink-subtle">
        {vi
          ? 'Mức ít nhất để kiện nhẹ không bị giữ vì vài chục gam. Mức nhiều nhất để kiện nặng không được lệch quá xa. Bỏ trống thì chỉ tính theo tỷ lệ.'
          : 'The floor spares light parcels; the ceiling keeps heavy parcels tight. Leave empty to use the ratio only.'}
      </p>
      {previewReady ? (
        <Table dense containerClassName="max-w-md overflow-hidden rounded-lg border border-line" className="tabular-nums">
          <TableHeader>
            <TableRow>
              <TableHead scope="col">{vi ? 'Kiện ước tính' : 'Estimated parcel'}</TableHead>
              <TableHead scope="col">{vi ? 'Cân được cho qua' : 'Accepted weight'}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {SAMPLE_PARCELS_KG.map((kg) => (
              <TableRow key={kg}>
                <TableHead scope="row" className="bg-transparent font-normal">
                  {formatKg(kg)}
                </TableHead>
                <TableCell>
                  {formatWeightRange(previewWeightRangeG(kg * 1000, ratio, check.minG, check.maxG))}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
    </fieldset>
  )
}
