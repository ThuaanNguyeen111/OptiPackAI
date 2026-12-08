import type { ReactNode } from 'react'
import type { PackingPlanParcel } from '../../types/packing-plan'
import { Alert } from '../ui/Alert'

/** Nhãn lớp ngoài của kiện. Thùng là mặc định nên không hiện. */
export function MailerBadge({ parcel, vi }: { parcel: PackingPlanParcel; vi: boolean }): ReactNode {
  // Tên vật tư đã nói là túi thì không gắn nhãn lặp lại.
  if (parcel.box.kind !== 'mailer' || /túi|mailer/i.test(parcel.box.name)) return null
  return (
    <span className="ml-1.5 inline-block rounded bg-surface-alt px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-ink">
      {vi ? 'Túi niêm phong' : 'Mailer'}
    </span>
  )
}

/** Báo kiện nào đóng bằng túi. Chỉ để biết, không cần bấm xác nhận. */
export function MailerNotice({ parcels, vi }: { parcels: PackingPlanParcel[]; vi: boolean }): ReactNode {
  const mailers = parcels.filter((p) => p.box.kind === 'mailer' && p.status !== 'voided' && p.status !== 'to_unpack')
  if (mailers.length === 0) return null
  return (
    <Alert tone="info" title={vi ? 'Đóng bằng túi, không dùng thùng' : 'Pack in a mailer, no box'}>
      {mailers
        .map((p) => `${vi ? 'Kiện' : 'Parcel'} ${String(p.parcelNo)}: ${p.box.name} (${p.box.code})`)
        .join(' · ')}
    </Alert>
  )
}
