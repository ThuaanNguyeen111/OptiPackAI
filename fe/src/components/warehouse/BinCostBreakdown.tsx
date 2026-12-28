import { TriangleAlert } from 'lucide-react'
import { cn } from '../../lib/cn'
import { formatVnd } from '../../lib/unit-cost'
import { formatShortDate } from '../../utils/format'
import { Button } from '../ui/Button'
import { Table } from '../ui/Table'
import { MAX_COST_ROWS, oddCosts, type BinSkuCost } from './bin-cost'

/** Giá nhập trong một ô, gộp theo mức giá. Ô có nhiều mã thì mỗi mã một bảng. */
export function BinCostBreakdown({
  skus,
  vi,
  onOpenLots,
}: {
  skus: readonly BinSkuCost[]
  vi: boolean
  /** Mở tab Lô hàng đã lọc theo mã của dòng tồn này. */
  onOpenLots: (assignmentId: string) => void
}) {
  const t = (a: string, b: string) => (vi ? a : b)
  const stocked = skus.filter((sku) => sku.quantity > 0 || sku.cost !== null)
  const total = stocked.reduce((sum, sku) => sum + (sku.cost?.totalValueVnd ?? 0), 0)
  const missing = stocked.reduce((sum, sku) => sum + (sku.cost ? sku.cost.missingCostQuantity : sku.quantity), 0)
  return (
    <div className="max-w-2xl space-y-4 text-sm">
      {stocked.map(({ assignmentId, label, cost }) => {
        const levels = cost?.levels ?? []
        const odd = oddCosts(levels)
        const shown = levels.slice(0, MAX_COST_ROWS)
        const hidden = levels.slice(MAX_COST_ROWS)
        const hiddenOdd = hidden.some((level) => level.unitCostVnd !== null && odd.has(level.unitCostVnd))
        return (
          <section key={assignmentId} aria-label={label}>
            {stocked.length > 1 ? <p className="mb-1 font-medium break-words text-ink">{label}</p> : null}
            {cost === null ? (
              <p className="text-ink-muted">{t('Hàng này chưa được ghi vào lô nào nên chưa có giá.', 'This stock is not in any lot yet, so it has no cost.')}</p>
            ) : (
              <>
                <Table stack={false} className="tabular-nums">
                  <thead>
                    <tr className="border-b! border-line! text-xs text-ink-muted [&_th]:py-1.5 [&_th]:font-medium">
                      <th className="text-left">{t('Giá nhập 1 cái', 'Unit cost')}</th>
                      <th className="text-right">{t('Còn', 'Left')}</th>
                      <th className="text-right">{t('Số lô', 'Lots')}</th>
                      <th className="text-right">{t('Nhập từ', 'Since')}</th>
                      <th className="pl-6 text-left max-sm:hidden">{t('Ghi chú', 'Note')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((level) => {
                      const strange = level.unitCostVnd !== null && odd.has(level.unitCostVnd)
                      const notes = [
                        level.shipsNext ? t('Xuất trước', 'Ships next') : '',
                        level.estimated ? t('Ước tính', 'Estimated') : '',
                      ].filter(Boolean).join(', ')
                      const note = notes || strange ? (
                        <>
                          {notes ? <span className="text-ink">{notes}</span> : null}
                          {notes && strange ? <br /> : null}
                          {strange ? <OddCost vi={vi} /> : null}
                        </>
                      ) : null
                      return (
                        <tr key={level.unitCostVnd ?? 'none'} className="border-b! border-line! align-top [&_td]:py-1.5">
                          <td className="text-left text-ink">
                            <span className={cn('whitespace-nowrap', level.unitCostVnd === null && 'text-ink-muted')}>
                              {level.unitCostVnd === null ? t('Chưa có giá', 'No cost') : formatVnd(level.unitCostVnd)}
                            </span>
                            {/* Điện thoại: ghi chú nằm dưới giá, không có cột riêng. */}
                            {note ? <span className="block text-xs sm:hidden">{note}</span> : null}
                          </td>
                          <td className="text-right whitespace-nowrap">{level.quantity.toLocaleString('vi-VN')} {t('cái', 'pcs')}</td>
                          <td className="text-right">{level.lotCount}</td>
                          <td className="text-right whitespace-nowrap">{level.receivedFrom ? formatShortDate(level.receivedFrom) : '—'}</td>
                          <td className="pl-6 text-left max-sm:hidden">{note}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </Table>
                <div className="flex flex-wrap items-center justify-between gap-x-4 pt-1">
                  <p className="text-ink-muted">
                    {hidden.length > 0 ? t(`và ${hidden.length} mức giá khác`, `and ${hidden.length} more prices`) : null}
                    {hiddenOdd ? <> · <OddCost vi={vi} /></> : null}
                  </p>
                  <Button variant="link" size="sm" className="px-0" onClick={() => onOpenLots(assignmentId)}>
                    {t(`Xem đủ ${cost.lotCount} lô`, `See all ${cost.lotCount} lots`)}
                  </Button>
                </div>
              </>
            )}
          </section>
        )
      })}
      {total > 0 ? (
        <p className="border-t border-line pt-2 text-ink">
          {t('Tổng giá trị trong ô', 'Total value in the bin')}:{' '}
          <strong className="font-semibold whitespace-nowrap tabular-nums">{formatVnd(total)}</strong>
          {missing > 0 ? (
            <span className="block text-xs text-ink-muted">
              {t(`Chưa tính ${missing.toLocaleString('vi-VN')} cái chưa có giá.`, `Excludes ${missing} items without a cost.`)}
            </span>
          ) : null}
        </p>
      ) : null}
    </div>
  )
}

export function OddCost({ vi }: { vi: boolean }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap text-warning">
      <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
      {vi ? 'Giá lạ, kiểm lại' : 'Unusual price, check'}
    </span>
  )
}
