import type { ReactElement } from 'react'
import type { PackingPlanParcel } from '../../types/packing-plan'
import { estimatedPrefill } from '../../lib/parcel-weight'
import { formatWeightRange, isOutsideRange } from '../../lib/weight-tolerance'
import { parseDecimal } from '../../utils/units'

/** Khoảng được cho qua; số đang nhập nằm ngoài thì báo trước là kiện sẽ bị giữ. */
export function AllowedWeightLine({
  parcel,
  value,
  vi,
  suffix = '',
}: {
  parcel: PackingPlanParcel
  value: string
  vi: boolean
  /** Nối sau khoảng cho qua khi số nhập còn nằm trong khoảng. */
  suffix?: string
}): ReactElement | null {
  const range = parcel.allowedWeightG
  if (!range) return null
  const typed = parseDecimal(value)
  const text = formatWeightRange(range)
  const outside = typed !== null && isOutsideRange(typed, range)
  return (
    <span role="status" className={`block ${outside ? 'font-medium text-warning' : 'text-ink-muted'}`}>
      {outside
        ? vi
          ? `Ngoài khoảng cho qua ${text}: kiện sẽ bị giữ chờ người khác xem lại.`
          : `Outside the accepted ${text}: the parcel will be held for review.`
        : `${vi ? 'Cho qua' : 'Accepted'}: ${text}${suffix}`}
    </span>
  )
}

/** Dưới ô cân: khoảng cho qua; thêm một cụm khi số trong ô là ước tính hoặc kiện phải cân lại. */
export function ParcelWeightNote({
  parcel,
  value,
  vi,
}: {
  parcel: PackingPlanParcel
  value: string
  vi: boolean
}): ReactElement | null {
  const reweighing = (parcel.weighings?.length ?? 0) > 0 && !(parcel.actualWeightKg ?? 0)
  if (!reweighing && !parcel.allowedWeightG) return null
  const prefilled = value !== '' && value === estimatedPrefill(parcel)
  return (
    <p className="w-full text-xs">
      {reweighing ? (
        <span className="block text-warning">
          {vi ? 'Kiện đã cân trước đó, cân lại rồi nhập.' : 'Weighed before: weigh it again.'}
        </span>
      ) : null}
      <AllowedWeightLine
        parcel={parcel}
        value={value}
        vi={vi}
        suffix={prefilled ? (vi ? ' · đang điền số ước tính' : ' · pre-filled estimate') : ''}
      />
    </p>
  )
}
