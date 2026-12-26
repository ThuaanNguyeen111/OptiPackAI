import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  getMoneyEntries,
  type DashboardPlatform,
  type MoneyEntriesPage,
  type MoneyEntry,
  type MoneyLine,
} from '../../api/dashboard.api'
import { formatApiError } from '../../lib/api'
import { platformName } from '../../lib/platforms'
import { Button } from '../ui/Button'
import { Drawer } from '../ui/Modal'
import { LoadingSkeleton } from '../ui/Spinner'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../ui/Table'
import { isoDayMonth, money, signed } from './overview-format'

const PAGE_SIZE = 20

const REASONS: Record<string, { vi: string; en: string }> = {
  delivered: { vi: 'Đã giao', en: 'Delivered' },
  merged: { vi: 'Gộp nhiều đơn', en: 'Orders merged' },
  quote_mismatch: { vi: 'Hãng tính khác giá báo lúc đặt', en: 'Carrier fee differs from quote' },
  free_shipping: { vi: 'Đơn cũ được miễn phí vận chuyển', en: 'Older order with free shipping' },
  resend: { vi: 'Gửi lại hàng bị mất', en: 'Lost goods sent again' },
  failed_delivery: { vi: 'Giao thất bại', en: 'Delivery failed' },
  return: { vi: 'Khách trả hàng', en: 'Customer return' },
  exchange: { vi: 'Đổi hàng', en: 'Exchange' },
  lost: { vi: 'Hãng làm mất kiện', en: 'Lost by carrier' },
}

type Column = { head: string; cell: (entry: MoneyEntry) => ReactNode; numeric?: boolean; code?: boolean }

const unique = (values: string[]): string[] => [...new Set(values)]

function columnsFor(line: MoneyLine, vi: boolean, canOpenReturns: boolean): Column[] {
  const reason = (e: MoneyEntry): string => REASONS[e.reason]?.[vi ? 'vi' : 'en'] ?? e.reason
  const platform: Column = { head: vi ? 'Sàn' : 'Platform', cell: (e) => unique(e.orders.map((o) => platformName(o.platform))).join(' + ') }
  const date = (head: string): Column => ({ head, cell: (e) => isoDayMonth(e.date) })
  const day = date(vi ? 'Ngày tính' : 'Counted on')
  const why: Column = { head: vi ? 'Vì sao' : 'Reason', cell: reason }
  const orders: Column = { head: vi ? 'Đơn' : 'Order', code: true, cell: (e) => e.orders.map((o) => <span key={o.id} className="block">{o.code}</span>) }
  const group: Column = { head: vi ? 'Nhóm đơn' : 'Group', code: true, cell: (e) => e.groupCode ?? '—' }
  const slip: Column = {
    head: vi ? 'Phiếu' : 'Slip',
    code: true,
    cell: (e) =>
      e.rmaCode && canOpenReturns ? (
        <Link to={`/app/returns?groupId=${encodeURIComponent(e.groupId)}`} className="text-link underline underline-offset-2">
          {e.rmaCode}
        </Link>
      ) : (
        (e.rmaCode ?? '—')
      ),
  }
  const amount = (head: string, cell: (e: MoneyEntry) => string): Column => ({ head, cell, numeric: true })
  const part = (head: string, key: string, minus = false): Column =>
    amount(head, (e) => money((e.parts[key] ?? 0) * (minus ? -1 : 1)))

  switch (line) {
    case 'revenue':
      return [orders, platform, date(vi ? 'Ngày giao' : 'Delivered on'), part(vi ? 'Tiền hàng' : 'Goods', 'goodsVnd'), part(vi ? 'Hoàn tiền' : 'Refund', 'refundedVnd', true), amount(vi ? 'Doanh thu' : 'Revenue', (e) => money(e.amountVnd))]
    case 'shipping_difference':
      return [group, platform, day, why, part(vi ? 'Khách trả' : 'Customer paid', 'customerPaidVnd'), part(vi ? 'Hãng thu' : 'Carrier fee', 'carrierChargedVnd'), amount(vi ? 'Chênh lệch' : 'Difference', (e) => signed(e.amountVnd))]
    case 'return_shipping':
      return [
        slip, platform, day,
        { ...why, cell: (e) => <>{reason(e)}{e.estimated ? <> <span className="ov-estimate">{vi ? 'Ước tính' : 'Estimate'}</span></> : null}</> },
        part(vi ? 'Chuyến về' : 'Return trip', 'returnShippingVnd'), part(vi ? 'Gửi hàng đổi' : 'Exchange trip', 'exchangeShippingVnd'), amount(vi ? 'Cộng' : 'Total', (e) => money(e.amountVnd)),
      ]
    case 'packaging':
      return [
        group, platform, day,
        { ...why, cell: (e) => reason(e) + (e.reason === 'exchange' ? (vi ? ', kiện hàng đổi' : ', exchange parcel') : '') },
        amount(vi ? 'Bao bì và vật tư' : 'Packaging', (e) => money(e.amountVnd)),
      ]
    case 'box_recovered':
      return [slip, platform, day, why, amount(vi ? 'Thu hồi được' : 'Recovered', (e) => signed(e.amountVnd))]
    case 'compensation':
      return [orders, platform, date(vi ? 'Ngày xác nhận mất' : 'Loss confirmed on'), amount(vi ? 'Bồi thường' : 'Compensation', (e) => signed(e.amountVnd))]
  }
}

/** Ngăn chi tiết một khoản: từng dòng cộng lại đúng bằng số ở khung tiền. */
export function MoneyDrawer({
  line,
  title,
  description,
  from,
  to,
  platform,
  vi,
  canOpenReturns,
  onClose,
}: {
  line: MoneyLine
  title: string
  description: string
  from: string
  to: string
  platform: DashboardPlatform | ''
  vi: boolean
  canOpenReturns: boolean
  onClose: () => void
}) {
  const [data, setData] = useState<MoneyEntriesPage | null>(null)
  const [request, setRequest] = useState({ page: 1 })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)

  useEffect(() => {
    let live = true
    getMoneyEntries({ line, from, to, platform, page: request.page, limit: PAGE_SIZE })
      .then((next) => {
        if (!live) return
        setData((before) => (request.page === 1 || !before ? next : { ...next, items: [...before.items, ...next.items] }))
        setBusy(false)
      })
      .catch((err: unknown) => {
        if (!live) return
        setError(formatApiError(err))
        setBusy(false)
      })
    return () => {
      live = false
    }
  }, [line, from, to, platform, request])

  const load = (page: number): void => {
    setBusy(true)
    setError(null)
    setRequest({ page })
  }

  const columns = columnsFor(line, vi, canOpenReturns)
  const left = data ? data.total - data.items.length : 0
  const total = data ? (line === 'revenue' ? money(data.totalVnd) : signed(data.totalVnd)) : ''

  return (
    <Drawer
      open
      onClose={onClose}
      size="lg"
      title={title}
      description={description}
      closeLabel={vi ? 'Đóng' : 'Close'}
    >
      {!data && busy ? <LoadingSkeleton label={vi ? 'Đang tải chi tiết' : 'Loading details'} rows={8} /> : null}
      {data && data.items.length === 0 ? (
        <p className="py-3 text-sm text-ink-subtle">{vi ? 'Không có dòng nào trong khoảng ngày đang chọn' : 'No entries on the selected days'}</p>
      ) : null}
      {data && data.items.length > 0 ? (
        <Table dense className="ov-entries">
          <TableHeader>
            <TableRow>
              {columns.map((column) => (
                <TableHead key={column.head} numeric={column.numeric} className="px-2">{column.head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map((entry, index) => (
              <TableRow key={index}>
                {columns.map((column) => (
                  <TableCell key={column.head} numeric={column.numeric} className={column.code ? 'px-2 font-mono text-xs' : 'px-2'}>
                    {column.cell(entry)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={columns.length - 1} className="px-2">{vi ? `Tổng ${data.total} dòng` : `Total of ${data.total}`}</TableCell>
              <TableCell numeric className="px-2">{total}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      ) : null}
      {error ? (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 text-sm text-danger">
          <span>{error}</span>
          <Button size="sm" variant="secondary" onClick={() => load(request.page)}>{vi ? 'Thử lại' : 'Try again'}</Button>
        </div>
      ) : null}
      {data && left > 0 && !error ? (
        <Button size="sm" variant="secondary" loading={busy} className="mt-3" onClick={() => load(request.page + 1)}>
          {vi ? `Xem thêm, còn ${left} dòng` : `Show more, ${left} left`}
        </Button>
      ) : null}
    </Drawer>
  )
}
