import { ArrowRight } from 'lucide-react'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { LoadingSkeleton } from '../ui/Spinner'
import { QueuePaginationBar } from '../ui/QueuePaginationBar'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'
import { useLocalQueuePagination } from '../../hooks/useLocalQueuePagination'
import { displayRef } from '../../utils/displayRef'
import { formatDateTime } from '../../utils/format'
import type { Shipment } from '../../types/shipments'
import { returnsEmptyCopy } from '../../lib/returns-empty-copy'

type Props = {
  shipments: Shipment[]
  loading: boolean
  error: string | null
  vi: boolean
  /** Tài khoản có vào được màn Kho hay không — chỉ khi đó mới có nút chuyển sang nhận hàng. */
  canOpenWarehouse: boolean
  onOpenWarehouse: () => void
  /** code → nhãn lý do giao thất bại (lấy từ BE). */
  reasonLabels: Record<string, string>
}

/**
 * Vận đơn mà hãng đã báo hoàn về kho. Không có bước duyệt: hàng cứ về, kho nhận và kiểm là xong.
 * Trang này chỉ để chủ shop / Admin theo dõi, nên không có nút Duyệt hay Từ chối.
 */
export function CarrierReturningPanel({
  shipments,
  loading,
  error,
  vi,
  canOpenWarehouse,
  onOpenWarehouse,
  reasonLabels,
}: Props) {
  const paging = useLocalQueuePagination(shipments)

  if (loading) return <LoadingSkeleton label={vi ? 'Đang tải…' : 'Loading…'} rows={4} className="p-4" />
  if (error) {
    return (
      <div className="m-4 rounded-lg border border-danger/40 bg-danger-soft px-4 py-3 text-sm text-danger">{error}</div>
    )
  }
  if (shipments.length === 0) {
    const copy = returnsEmptyCopy({ statusFilter: 'carrier_returning', query: '', vi })
    return <EmptyState className="justify-center border-0 py-16" title={copy.title} description={copy.description} />
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <p className="min-w-0 max-w-prose text-sm text-ink-muted">
          {vi
            ? 'Hãng đã báo hoàn nên không cần duyệt. Khi kiện về tới kho, kho bấm Nhận hàng hoàn rồi kiểm hàng.'
            : 'The carrier reported the return, so no approval is needed. When parcels reach the warehouse, staff receive and inspect them.'}
        </p>
        {canOpenWarehouse ? (
          <Button type="button" variant="primary" size="sm" className="shrink-0 gap-1.5" onClick={onOpenWarehouse}>
            {vi ? 'Mở Nhận hàng hoàn' : 'Open return receiving'}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Button>
        ) : null}
      </div>
      <Table className="w-full min-w-[640px] text-left text-sm">
        <TableHeader className="sticky top-0 z-10 border-b border-line bg-surface-alt/95">
          <TableRow className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            <TableHead className="px-4 py-3">{vi ? 'Vận đơn' : 'Shipment'}</TableHead>
            <TableHead className="px-3 py-3">{vi ? 'Nhóm đơn' : 'Group'}</TableHead>
            <TableHead className="px-3 py-3">{vi ? 'Hãng' : 'Carrier'}</TableHead>
            <TableHead className="px-3 py-3">{vi ? 'Hãng báo' : 'Carrier status'}</TableHead>
            <TableHead className="px-4 py-3">{vi ? 'Cập nhật' : 'Updated'}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="divide-y divide-line">
          {paging.pagedItems.map((row) => {
            const parcels = row.carrierParcels?.length ?? 0
            const reason = row.lastFailureReason ? reasonLabels[row.lastFailureReason] ?? row.lastFailureReason : null
            return (
              <TableRow key={row.id}>
                <TableCell className="px-4 py-3">
                  <span className="font-mono text-xs font-semibold">
                    {displayRef(row.trackingCode || row.shipmentCode)}
                  </span>
                  {reason ? <span className="mt-0.5 block text-xs text-ink-muted">{reason}</span> : null}
                </TableCell>
                <TableCell className="px-3 py-3 font-mono text-xs text-ink-muted">
                  {displayRef(row.orderGroupCode)}
                </TableCell>
                <TableCell className="px-3 py-3 text-xs">
                  {row.carrierName ?? '—'}
                  {parcels > 1 ? (
                    <span className="text-ink-muted">{vi ? ` · ${String(parcels)} kiện` : ` · ${String(parcels)} parcels`}</span>
                  ) : null}
                </TableCell>
                <TableCell className="px-3 py-3 text-xs font-medium">
                  {row.carrierStatusLabel ?? (vi ? 'Đang hoàn về kho' : 'Returning to warehouse')}
                </TableCell>
                <TableCell className="px-4 py-3 text-xs text-ink-muted">
                  {row.updatedAt ? formatDateTime(row.updatedAt) : '—'}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
      <QueuePaginationBar
        vi={vi}
        className="border-t border-line px-4 py-2"
        rangeStart={paging.rangeStart}
        rangeEnd={paging.rangeEnd}
        total={paging.total}
        page={paging.page}
        totalPages={paging.totalPages}
        onPrev={() => paging.setPage((p) => Math.max(1, p - 1))}
        onNext={() => paging.setPage((p) => Math.min(paging.totalPages, p + 1))}
      />
    </>
  )
}
