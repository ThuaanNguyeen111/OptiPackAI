import { useEffect, useState } from 'react'
import { ArrowRightLeft } from 'lucide-react'
import { listReplenishmentSuggestions } from '../../api/warehouse.api'
import { formatApiError } from '../../lib/api'
import type { ReplenishmentSuggestion } from '../../types/warehouse-admin'
import { Alert } from '../ui/Alert'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { LoadingSkeleton } from '../ui/Spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'

/** Ô lấy hàng đã xuống mức tối thiểu và hàng ở khu dự trữ chuyển sang được. */
export function ReplenishmentPanel({
  vi,
  warehouseId,
  canMove,
  canConfigure,
  onMove,
}: {
  vi: boolean
  warehouseId: string
  canMove: boolean
  /** Có trang Cấu hình kho để tự đặt mức tối thiểu. */
  canConfigure: boolean
  onMove: (sourceAssignmentId: string, toBinLocationId: string, quantity: number) => void
}) {
  const [rows, setRows] = useState<ReplenishmentSuggestion[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const t = (a: string, b: string) => (vi ? a : b)

  useEffect(() => {
    let alive = true
    listReplenishmentSuggestions(warehouseId)
      .then((next) => {
        if (alive) setRows(next)
      })
      .catch((err: unknown) => {
        if (alive) setError(formatApiError(err))
      })
    return () => {
      alive = false
    }
  }, [warehouseId])

  if (error) return <Alert tone="danger">{error}</Alert>
  if (rows === null) return <LoadingSkeleton label={t('Đang tải…', 'Loading…')} rows={4} />

  return (
    <section className="overflow-x-auto rounded-md border border-line bg-surface">
      {rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-ink-muted">
          {canConfigure
            ? t(
                'Không có ô nào cần bổ sung. Đặt mức tối thiểu cho mã ở Cấu hình kho để được theo dõi.',
                'No bin needs refilling. Set a minimum level in warehouse setup to track one.',
              )
            : t(
                'Không có ô nào cần bổ sung. Mã được theo dõi khi quản trị viên đặt mức tối thiểu.',
                'No bin needs refilling. A SKU is tracked once an Admin sets its minimum level.',
              )}
        </p>
      ) : (
        <Table>
          <TableHeader className="max-md:hidden">
            <TableRow>
              <TableHead>{t('Ô lấy hàng', 'Pick bin')}</TableHead>
              <TableHead numeric>{t('Còn / tối thiểu', 'On hand / min')}</TableHead>
              <TableHead numeric>{t('Bổ sung tới', 'Fill up to')}</TableHead>
              <TableHead>{t('Chuyển từ khu dự trữ', 'Move from reserve')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.assignmentId} className="align-top max-md:flex max-md:flex-col max-md:py-2">
                <TableCell className="max-md:h-auto max-md:py-1">
                  <span className="block font-mono text-xs font-semibold text-ink">{row.binCode}</span>
                  <span className="block text-xs text-ink-muted">{row.sellerSku}</span>
                </TableCell>
                <TableCell numeric className="max-md:h-auto max-md:py-1 max-md:text-left">
                  <span className="text-ink-muted md:hidden">{t('Còn / tối thiểu: ', 'On hand / min: ')}</span>
                  {row.quantityOnHand} / {row.minQuantity}
                </TableCell>
                <TableCell numeric className="max-md:h-auto max-md:py-1 max-md:text-left">
                  <span className="text-ink-muted md:hidden">{t('Bổ sung tới: ', 'Fill up to: ')}</span>
                  {row.targetQuantity}
                </TableCell>
                <TableCell className="max-md:h-auto max-md:py-1">
                  {row.sources.length > 0 ? (
                    <span className="mb-1 block text-xs text-ink-muted md:hidden">{t('Chuyển từ khu dự trữ', 'Move from reserve')}</span>
                  ) : null}
                  {row.sources.length === 0 ? (
                    <Badge tone="warning">{t('Khu dự trữ hết, cần nhập từ NCC', 'Reserve empty, order from supplier')}</Badge>
                  ) : (
                    <ul className="space-y-1.5">
                      {row.sources.map((source) => (
                        <li key={source.assignmentId} className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono text-ink">{source.binCode}</span>
                          <span className="text-ink-muted">
                            {t(`còn ${source.quantityOnHand}, chuyển ${source.quantity}`, `${source.quantityOnHand} there, move ${source.quantity}`)}
                          </span>
                          {canMove ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={<ArrowRightLeft />}
                              aria-label={t(`Chuyển từ ${source.binCode} sang ${row.binCode}`, `Move from ${source.binCode} to ${row.binCode}`)}
                              onClick={() => onMove(source.assignmentId, row.binLocationId, source.quantity)}
                            >
                              {t('Chuyển', 'Move')}
                            </Button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  )
}
