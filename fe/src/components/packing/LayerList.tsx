import { useMemo } from 'react'
import type { PackingItemProfile, PackingPlanParcel } from '../../types/packing-plan'
import { cn } from '../../lib/cn'
import { packStepsForParcel } from '../../utils/packing-layout'
import { packOptionsFor, workMaterials } from '../../utils/packing-materials'
import { formatMmAsCm } from '../../utils/units'
import { Button } from '../ui/Button'

type Props = {
  parcel: PackingPlanParcel
  profiles: PackingItemProfile[] | undefined
  /** Bước 3D đang xem. */
  activeIndex: number
  onSelect: (stepIndex: number) => void
  vi: boolean
}

/** Món trong kiện xếp theo lớp từ đáy lên; bấm một dòng thì khung 3D nhảy tới bước đặt món đó. */
export function LayerList({ parcel, profiles, activeIndex, onSelect, vi }: Props) {
  const { placements, steps } = useMemo(
    () => packStepsForParcel(parcel, profiles, packOptionsFor(workMaterials(parcel))),
    [parcel, profiles],
  )
  const layers = useMemo(() => {
    const grouped = new Map<number, number[]>()
    placements.forEach((p, item) => {
      const layer = p.layer ?? 1
      grouped.set(layer, [...(grouped.get(layer) ?? []), item])
    })
    return [...grouped.entries()].sort(([a], [b]) => a - b)
  }, [placements])
  const activeItem = steps[activeIndex]?.item ?? null

  return (
    <div className="mt-2 space-y-3">
      {layers.map(([layer, items]) => (
        <section key={layer}>
          <h3 className="text-xs font-semibold text-ink">
            {vi ? `Lớp ${String(layer)}` : `Layer ${String(layer)}`}
            {layer === 1 ? (vi ? ' · sát đáy' : ' · bottom') : ''}
          </h3>
          <ul className="mt-1 divide-y divide-line rounded-md border border-line bg-surface">
            {items.map((item) => {
              const p = placements[item]
              if (!p) return null
              const placeAt = steps.findIndex((s) => s.kind === 'place' && s.item === item)
              const folded = p.folded
                ? (p.foldCount ?? 1) > 1
                  ? vi ? 'gập tư' : 'folded in quarters'
                  : vi ? 'gập đôi' : 'folded in half'
                : null
              const active = activeItem === item
              return (
                <li key={p.itemKey}>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-pressed={active}
                    onClick={() => {
                      if (placeAt >= 0) onSelect(placeAt)
                    }}
                    className={cn(
                      'h-auto w-full flex-col items-start gap-0.5 rounded-none px-2.5 py-1.5 text-left',
                      active && 'bg-primary-soft text-primary',
                    )}
                  >
                    <span className="max-w-full truncate font-mono text-xs font-semibold">{p.sku}</span>
                    <span className="text-xs font-normal text-ink-muted">
                      {vi
                        ? `Cách thành trái ${formatMmAsCm(p.x)} · trước ${formatMmAsCm(p.y)}`
                        : `From left ${formatMmAsCm(p.x)} · front ${formatMmAsCm(p.y)}`}
                      {folded ? ` · ${folded}` : ''}
                    </span>
                  </Button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
