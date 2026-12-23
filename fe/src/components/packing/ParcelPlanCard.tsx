import type { ReactNode } from 'react'
import { Mail, Package, Scissors, Truck } from 'lucide-react'
import type { PackagingUsageLine, PackingPlanParcel } from '../../types/packing-plan'
import { formatCurrency } from '../../utils/format'
import { formatCm, formatGAsKg, mmToCm } from '../../utils/units'
import { MaterialTags } from './MaterialTags'
import { PackagingUsageTable } from './PackagingUsageTable'

const dims = (l: number, w: number, h: number): string => `${formatCm(l)} × ${formatCm(w)} × ${formatCm(h)}`

/**
 * Thẻ một kiện trong tab Kế hoạch: mã thùng là câu trả lời nên đứng đầu và to nhất;
 * lòng / ngoài / cân đọc ngang một dải; cắt hạ là việc người đóng phải làm nên có dải riêng.
 */
export function ParcelPlanCard({
  parcel,
  total,
  caption,
  trackingAction,
  items,
  usage = [],
  accentClass = '',
  vi,
}: {
  parcel: PackingPlanParcel
  total: number
  caption?: string | null
  trackingAction?: ReactNode
  items?: ReactNode
  /** Tồn trước → sau của thùng/túi/vật tư kiện này dùng; rỗng khi chưa tải được. */
  usage?: PackagingUsageLine[]
  accentClass?: string
  vi: boolean
}) {
  const { box } = parcel
  const mailer = box.kind === 'mailer'
  const Glyph = mailer ? Mail : Package
  const cutFrom = box.cutFromInnerHeightMm
  const facts: { label: string; value: string }[] = [
    ...(box.innerMm ? [{ label: vi ? 'Lòng (cm)' : 'Inner (cm)', value: dims(mmToCm(box.innerMm.lengthMm), mmToCm(box.innerMm.widthMm), mmToCm(box.innerMm.heightMm)) }] : []),
    { label: vi ? 'Ngoài (cm)' : 'Outer (cm)', value: dims(mmToCm(box.outerMm.lengthMm), mmToCm(box.outerMm.widthMm), mmToCm(box.outerMm.heightMm)) },
    { label: vi ? 'Cân dự kiến' : 'Est. weight', value: formatGAsKg(parcel.estimatedWeightG) },
  ]

  return (
    <li className={`overflow-hidden rounded-lg border border-line bg-surface ${accentClass}`}>
      <div className="flex items-start gap-3 px-3.5 pt-3 pb-2.5">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary" aria-hidden>
          <Glyph className="size-5" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <p className="truncate font-mono text-lg leading-tight font-semibold tracking-tight text-ink">{box.code}</p>
            <span className="shrink-0 text-xs text-ink-subtle tabular-nums">
              {vi ? 'Kiện' : 'Parcel'} {String(parcel.parcelNo)}/{String(total)}
            </span>
          </div>
          <p className="mt-0.5 text-xs leading-snug text-ink-muted">
            {mailer && !/túi|mailer/i.test(box.name) ? `${vi ? 'Túi niêm phong' : 'Mailer'} · ` : ''}
            {box.name}
          </p>
          {caption ? <p className="mt-0.5 text-xs font-medium text-ink">{caption}</p> : null}
        </div>
      </div>

      <dl className={`grid border-t border-line ${facts.length === 3 ? 'grid-cols-3' : 'grid-cols-2'} divide-x divide-line`}>
        {facts.map((f) => (
          <div key={f.label} className="min-w-0 px-2.5 py-2">
            <dt className="text-xs text-ink-subtle">{f.label}</dt>
            <dd className="truncate text-sm font-medium text-ink tabular-nums" title={f.value}>
              {f.value}
            </dd>
          </div>
        ))}
      </dl>

      <PackagingUsageTable lines={usage} vi={vi} />

      {cutFrom != null && box.innerMm ? (
        <p className="flex items-center gap-2 border-t border-warning/25 bg-warning-soft px-3.5 py-2 text-xs text-ink">
          <Scissors className="size-3.5 shrink-0 text-warning" aria-hidden />
          <span>
            {vi ? 'Cắt hạ thành thùng còn' : 'Cut the walls down to'} <b className="tabular-nums">{formatCm(mmToCm(box.innerMm.heightMm))} cm</b>{' '}
            <span className="text-ink-muted">({vi ? 'gốc' : 'from'} {formatCm(mmToCm(cutFrom))} cm)</span>
          </span>
        </p>
      ) : null}

      {parcel.shippingCostVnd != null || trackingAction ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-line px-3.5 py-2 text-xs">
          <Truck className="size-3.5 shrink-0 text-ink-subtle" aria-hidden />
          {parcel.shippingCostVnd != null ? (
            <>
              <span className="text-ink-subtle">{vi ? 'Phí vận chuyển' : 'Shipping'}</span>
              <span className="ml-auto font-medium text-ink tabular-nums">{formatCurrency(parcel.shippingCostVnd)}</span>
            </>
          ) : null}
          {trackingAction}
        </div>
      ) : null}

      {items || parcel.materials.length > 0 ? (
        <div className="space-y-2 border-t border-line px-3.5 py-2.5">
          {items}
          <MaterialTags materials={parcel.materials} />
        </div>
      ) : null}
    </li>
  )
}
