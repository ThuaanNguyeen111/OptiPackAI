import { useEffect, useMemo, useState } from 'react'
import { ArrowUpFromLine, Search } from 'lucide-react'
import { confirmReplenishment, listReplenishmentSuggestions } from '../../api/warehouse.api'
import { usePagedTable } from '../../hooks/useLocalQueuePagination'
import { formatApiError } from '../../lib/api'
import { binDisplayCode } from '../../lib/bin-occupancy'
import type { ReplenishmentResult, ReplenishmentSuggestion } from '../../types/warehouse-admin'
import { Alert } from '../ui/Alert'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Pagination } from '../ui/Pagination'
import { LoadingSkeleton } from '../ui/Spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'

const EMPTY_ROWS: ReplenishmentSuggestion[] = []

function doneMessage(result: ReplenishmentResult, vi: boolean): string {
  const from = result.transfers.map((item) => `${item.fromBinCode} (${item.quantity})`).join(', ')
  return vi
    ? `Đã chuyển ${result.moved} cái từ ${from} lên ${result.binCode}. Ô giờ có ${result.quantityOnHand}.`
    : `Moved ${result.moved} from ${from} to ${result.binCode}. The bin now holds ${result.quantityOnHand}.`
}

/** Ô lấy hàng dưới mức tối thiểu hoặc thiếu cho đơn; bấm Bổ sung là BE chuyển từ khu dự trữ lên. */
export function ReplenishmentPanel({
  vi,
  warehouseId,
  canMove,
  canConfigure,
  onDone,
}: {
  vi: boolean
  warehouseId: string
  canMove: boolean
  /** Có trang Cấu hình kho để tự đặt mức tối thiểu. */
  canConfigure: boolean
  onDone: (message: string) => void
}) {
  const [rows, setRows] = useState<ReplenishmentSuggestion[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState('')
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

  const [search, setSearch] = useState('')
  const shownRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!rows || !q) return rows ?? EMPTY_ROWS
    return rows.filter((row) =>
      [row.binCode, row.sellerSku, row.masterSku ?? '', ...row.sources.map((source) => source.binCode)].some(
        (value) => value.toLowerCase().includes(q),
      ),
    )
  }, [rows, search])

  const paging = usePagedTable(shownRows)

  async function refill(row: ReplenishmentSuggestion) {
    setBusyId(row.assignmentId)
    setError(null)
    try {
      onDone(doneMessage(await confirmReplenishment(warehouseId, row.assignmentId), vi))
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusyId('')
    }
  }

  if (rows === null) {
    return error ? <Alert tone="danger">{error}</Alert> : <LoadingSkeleton label={t('Đang tải…', 'Loading…')} rows={4} />
  }

  return (
    <div className="space-y-3">
      {error ? (
        <Alert tone="danger" onClose={() => setError(null)}>
          {error}
        </Alert>
      ) : null}
      <section className="rounded-md border border-line bg-surface">
        {rows.length > 0 ? (
          <div className="border-b border-line px-4 py-2">
            <Input
              aria-label={t('Tìm ô hoặc SKU cần bổ sung', 'Search bin or SKU to refill')}
              prefix={<Search />}
              wrapperClassName="w-full sm:w-64"
              value={search}
              placeholder={t('Tìm mã ô hoặc SKU…', 'Search bin or SKU…')}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        ) : null}
        {rows.length > 0 && shownRows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-ink-muted">
            {t('Không có ô nào khớp từ khóa.', 'No bin matches the search.')}
          </p>
        ) : rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-ink-muted">
            {canConfigure
              ? t(
                  'Không có ô nào cần bổ sung. Đặt mức tối thiểu cho mã ở Cấu hình kho để được theo dõi.',
                  'No bin needs refilling. Set a minimum level in warehouse setup to track one.',
                )
              : t(
                  'Không có ô nào cần bổ sung. Mã được theo dõi khi quản trị viên đặt mức tối thiểu hoặc khi kệ thiếu hàng cho đơn.',
                  'No bin needs refilling. A SKU is tracked once it has a minimum level or the shelf is short for orders.',
                )}
          </p>
        ) : (
          <>
          <div className="overflow-x-auto">
          <Table>
            <TableHeader className="max-md:hidden">
              <TableRow>
                <TableHead>{t('Ô lấy hàng', 'Pick bin')}</TableHead>
                <TableHead>{t('Lý do', 'Reason')}</TableHead>
                <TableHead numeric>{t('Còn / tối thiểu', 'On hand / min')}</TableHead>
                <TableHead>{t('Lấy từ khu dự trữ', 'From reserve')}</TableHead>
                <TableHead className="w-40" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {paging.pagedItems.map((row) => {
                const empty = row.suggestedQuantity === 0 || row.sources.length === 0
                return (
                  <TableRow key={row.assignmentId} className="align-top max-md:flex max-md:flex-col max-md:py-2">
                    <TableCell className="max-md:h-auto max-md:py-1">
                      <span className="block font-mono text-xs font-semibold text-ink">{row.binCode}</span>
                      <span className="block text-xs text-ink-muted">{row.masterSku || row.sellerSku}</span>
                    </TableCell>
                    <TableCell className="max-md:h-auto max-md:py-1">
                      <div className="flex flex-wrap gap-1">
                        {row.reasons.includes('below_min') ? (
                          <Badge tone="warning">{t('Dưới mức tối thiểu', 'Below minimum')}</Badge>
                        ) : null}
                        {row.reasons.includes('short_for_orders') ? (
                          <Badge tone="danger">
                            {t(
                              `Thiếu cho đơn: kệ ${row.pickOnHand}, đơn giữ ${row.reservedForOrders}`,
                              `Short for orders: shelf ${row.pickOnHand}, held ${row.reservedForOrders}`,
                            )}
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell numeric className="max-md:h-auto max-md:py-1 max-md:text-left tabular-nums">
                      <span className="text-ink-muted md:hidden">{t('Còn / tối thiểu: ', 'On hand / min: ')}</span>
                      {row.quantityOnHand} / {row.minQuantity ?? '—'}
                    </TableCell>
                    <TableCell className="max-md:h-auto max-md:py-1">
                      {empty ? (
                        <Badge tone="warning">{t('Khu dự trữ hết, cần nhập từ NCC', 'Reserve empty, order from supplier')}</Badge>
                      ) : (
                        <ul className="space-y-0.5 text-xs">
                          {row.sources.map((source) => (
                            <li key={source.assignmentId}>
                              <span className="font-mono text-ink">{binDisplayCode(source.binCode)}</span>
                              <span className="text-ink-muted">
                                {t(` · còn ${source.quantityOnHand}, lấy ${source.quantity}`, ` · ${source.quantityOnHand} there, take ${source.quantity}`)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </TableCell>
                    <TableCell className="max-md:h-auto max-md:py-1 md:text-right">
                      {canMove && !empty ? (
                        <Button
                          size="sm"
                          className="whitespace-nowrap"
                          icon={<ArrowUpFromLine />}
                          loading={busyId === row.assignmentId}
                          disabled={busyId !== ''}
                          aria-label={t(`Bổ sung ${row.suggestedQuantity} lên ${row.binCode}`, `Refill ${row.binCode} with ${row.suggestedQuantity}`)}
                          onClick={() => void refill(row)}
                        >
                          {t(`Bổ sung ${row.suggestedQuantity}`, `Refill ${row.suggestedQuantity}`)}
                        </Button>
                      ) : null}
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
    </div>
  )
}
