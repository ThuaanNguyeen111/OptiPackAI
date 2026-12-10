import { useEffect, useState } from 'react'
import { listReserveStock } from '../../api/warehouse.api'
import { usePagedTable } from '../../hooks/useLocalQueuePagination'
import { formatApiError } from '../../lib/api'
import type { ReserveStockRow, ReserveStockStatus } from '../../types/warehouse-admin'
import { Alert } from '../ui/Alert'
import { Badge } from '../ui/Badge'
import { Pagination } from '../ui/Pagination'
import { LoadingSkeleton } from '../ui/Spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'

const EMPTY_ROWS: ReserveStockRow[] = []

const STATUS: Record<ReserveStockStatus, { vi: string; en: string; tone: 'danger' | 'warning' | 'neutral' | 'success' }> = {
  out: { vi: 'Hết', en: 'Out', tone: 'danger' },
  low: { vi: 'Sắp hết', en: 'Low', tone: 'warning' },
  full: { vi: 'Đầy', en: 'Full', tone: 'neutral' },
  ok: { vi: 'Còn hàng', en: 'In stock', tone: 'success' },
}

/** Mỗi mã một ô dự trữ, tối đa 500 cái; phần nhập vượt ô lấy hàng tự vào đây. */
export function ReserveStockPanel({ vi, warehouseId }: { vi: boolean; warehouseId: string }) {
  const [rows, setRows] = useState<ReserveStockRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const t = (a: string, b: string) => (vi ? a : b)

  useEffect(() => {
    let alive = true
    listReserveStock(warehouseId)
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

  const paging = usePagedTable(rows ?? EMPTY_ROWS)

  if (error) return <Alert tone="danger">{error}</Alert>
  if (rows === null) return <LoadingSkeleton label={t('Đang tải…', 'Loading…')} rows={4} />

  return (
    <section className="rounded-md border border-line bg-surface">
      {rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-ink-muted">
          {t(
            'Khu dự trữ chưa có hàng. Phiếu nhập vượt sức chứa ô lấy hàng sẽ tự chuyển phần dư vào đây.',
            'The reserve zone is empty. Receipts over a pick bin capacity move the overflow here.',
          )}
        </p>
      ) : (
        <>
        <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Mã SKU', 'SKU')}</TableHead>
              <TableHead>{t('Ô dự trữ', 'Reserve bin')}</TableHead>
              <TableHead numeric>{t('Tồn', 'On hand')}</TableHead>
              <TableHead numeric>{t('Tối đa', 'Max')}</TableHead>
              <TableHead numeric>{t('Còn chỗ', 'Free')}</TableHead>
              <TableHead>{t('Trạng thái', 'Status')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {paging.pagedItems.map((row) => {
              const status = STATUS[row.status]
              return (
                <TableRow key={row.assignmentId}>
                  <TableCell>
                    <span className="block font-mono text-sm font-medium text-ink">{row.masterSku || row.sellerSku}</span>
                    {row.masterSku && row.masterSku !== row.sellerSku ? (
                      <span className="block text-xs text-ink-muted">{row.sellerSku}</span>
                    ) : null}
                  </TableCell>
                  <TableCell className="font-mono text-sm text-ink">{row.binCode}</TableCell>
                  <TableCell numeric className="tabular-nums">{row.quantityOnHand}</TableCell>
                  <TableCell numeric className="tabular-nums text-ink-muted">{row.maxQuantity}</TableCell>
                  <TableCell numeric className="tabular-nums">{row.freeSpace}</TableCell>
                  <TableCell>
                    <Badge tone={status.tone}>{vi ? status.vi : status.en}</Badge>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
        </div>
        <Pagination
          rangeStart={paging.rangeStart}
          rangeEnd={paging.rangeEnd}
          total={paging.total}
          page={paging.page}
          totalPages={paging.totalPages}
          onPageChange={(page) => paging.setPage(page)}
          pageSize={paging.pageSize}
          onPageSizeChange={paging.setPageSize}
          locale={vi ? 'vi' : 'en'}
        />
        </>
      )}
    </section>
  )
}
