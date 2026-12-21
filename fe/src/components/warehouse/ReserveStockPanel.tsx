import { useEffect, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { listReserveStock } from '../../api/warehouse.api'
import { usePagedTable } from '../../hooks/useLocalQueuePagination'
import { formatApiError } from '../../lib/api'
import { binDisplayCode } from '../../lib/bin-occupancy'
import { listenGroupEvents } from '../../lib/group-events'
import { PICK_LIVE_MS } from '../../lib/pick-list-display'
import { setVisibleInterval } from '../../utils/visible-interval'
import type { ReserveStockRow, ReserveStockStatus } from '../../types/warehouse-admin'
import { Alert } from '../ui/Alert'
import { Badge } from '../ui/Badge'
import { Input } from '../ui/Input'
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
    let soon: number | undefined
    // `quiet`: lần tự cập nhật — lỗi mạng thì giữ bảng cũ, không thay bằng thông báo lỗi.
    const load = (quiet: boolean): void => {
      listReserveStock(warehouseId)
        .then((next) => {
          if (!alive) return
          setRows(next)
          setError(null)
        })
        .catch((err: unknown) => {
          if (alive && !quiet) setError(formatApiError(err))
        })
    }
    load(false)
    // Lấy hàng (web hay app) có thể rút từ khu lưu trữ: nhóm đơn vừa đổi thì tải lại, gộp các tin dồn dập.
    const stopEvents = listenGroupEvents(() => {
      window.clearTimeout(soon)
      soon = window.setTimeout(() => load(true), 500)
    })
    // Dự phòng khi mất kênh đẩy tin.
    const stopPoll = setVisibleInterval(() => load(true), PICK_LIVE_MS)
    return () => {
      alive = false
      window.clearTimeout(soon)
      stopEvents()
      stopPoll()
    }
  }, [warehouseId])

  const [search, setSearch] = useState('')
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const filtered = useMemo(() => {
    if (!rows) return EMPTY_ROWS
    if (words.length === 0) return rows
    return rows.filter((row) => {
      const haystack = [row.masterSku, row.sellerSku, binDisplayCode(row.binCode)].join(' ').toLowerCase()
      return words.every((word) => haystack.includes(word))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `words` suy ra từ `search`
  }, [rows, search])
  const paging = usePagedTable(filtered)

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
        <div className="border-b border-line p-3">
          <div className="w-full sm:w-80">
            <Input
              type="search"
              aria-label={t('Tìm trong khu lưu trữ', 'Search the reserve zone')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('Tìm mã SKU…', 'Search SKU…')}
              prefix={<Search aria-hidden />}
            />
          </div>
        </div>
        {filtered.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-ink-muted">
            {t('Không có mã nào khớp từ khóa.', 'No SKU matches your search.')}
          </p>
        ) : (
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
                  <TableCell className="font-mono text-sm text-ink">{binDisplayCode(row.binCode)}</TableCell>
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
        )}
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
