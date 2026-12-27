import { useCallback, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  getLossEntries,
  getMoneyEntries,
  getProfitEntries,
  type DashboardPlatform,
  type LossEntry,
  type LossKind,
  type MoneyEntry,
  type MoneyLine,
  type ProfitEntry,
  type ProfitLine,
} from '../../api/dashboard.api'
import { platformName } from '../../lib/platforms'
import { EntriesDrawer, PAGE_SIZE, type Column } from './EntriesDrawer'
import { reasonName } from './money-names'
import { isoDayMonth, money, num, signed } from './overview-format'

type DrawerProps = {
  title: string
  description: string
  note?: string
  from: string
  to: string
  platform: DashboardPlatform | ''
  vi: boolean
  canOpenReturns: boolean
  onClose: () => void
}

type AnyEntry = Pick<MoneyEntry, 'date' | 'reason' | 'estimated' | 'groupId' | 'groupCode' | 'orders' | 'rmaCode'>

const unique = (values: string[]): string[] => [...new Set(values)]
const platforms = (e: AnyEntry): string => unique(e.orders.map((o) => platformName(o.platform))).join(' + ')

function Estimate({ vi }: { vi: boolean }) {
  return <span className="ov-estimate">{vi ? 'Ước tính' : 'Estimate'}</span>
}

function common(vi: boolean, canOpenReturns: boolean) {
  const date = <T extends AnyEntry>(head: string): Column<T> => ({ head, cell: (e) => isoDayMonth(e.date) })
  const slipOf = (e: AnyEntry): ReactNode =>
    e.rmaCode && canOpenReturns ? (
      <Link to={`/app/returns?groupId=${encodeURIComponent(e.groupId)}`} className="text-link underline underline-offset-2">
        {e.rmaCode}
      </Link>
    ) : (
      (e.rmaCode ?? '—')
    )
  return {
    date,
    day: <T extends AnyEntry>(): Column<T> => date(vi ? 'Ngày tính' : 'Counted on'),
    platform: <T extends AnyEntry>(): Column<T> => ({ head: vi ? 'Sàn' : 'Platform', cell: platforms }),
    why: <T extends AnyEntry>(): Column<T> => ({ head: vi ? 'Vì sao' : 'Reason', cell: (e) => reasonName(e.reason, vi) }),
    /** Phiếu trả nếu có, không thì nhóm đơn; kèm sàn ở dòng dưới. */
    source: <T extends AnyEntry>(): Column<T> => ({
      head: vi ? 'Nhóm đơn, phiếu' : 'Group, slip',
      code: true,
      cell: (e) => (
        <>
          <span className="block">{e.groupCode ?? '—'}</span>
          {e.rmaCode ? <span className="block">{slipOf(e)}</span> : null}
          {platforms(e) ? <span className="block font-sans text-ink-subtle">{platforms(e)}</span> : null}
        </>
      ),
    }),
    slipOf,
  }
}

function columnsFor(line: MoneyLine, vi: boolean, canOpenReturns: boolean): Column<MoneyEntry>[] {
  const c = common(vi, canOpenReturns)
  const platform = c.platform<MoneyEntry>()
  const day = c.day<MoneyEntry>()
  const why = c.why<MoneyEntry>()
  const orders: Column<MoneyEntry> = { head: vi ? 'Đơn' : 'Order', code: true, cell: (e) => e.orders.map((o) => <span key={o.id} className="block">{o.code}</span>) }
  const group: Column<MoneyEntry> = { head: vi ? 'Nhóm đơn' : 'Group', code: true, cell: (e) => e.groupCode ?? '—' }
  const slip: Column<MoneyEntry> = { head: vi ? 'Phiếu' : 'Slip', code: true, cell: c.slipOf }
  const estimatedWhy: Column<MoneyEntry> = { ...why, cell: (e) => <>{reasonName(e.reason, vi)}{e.estimated ? <> <Estimate vi={vi} /></> : null}</> }
  const amount = (head: string, cell: (e: MoneyEntry) => string): Column<MoneyEntry> => ({ head, cell, numeric: true })
  const part = (head: string, key: string, minus = false): Column<MoneyEntry> =>
    amount(head, (e) => money((e.parts[key] ?? 0) * (minus ? -1 : 1)))

  switch (line) {
    case 'revenue':
      return [orders, platform, c.date(vi ? 'Ngày giao' : 'Delivered on'), part(vi ? 'Tiền hàng' : 'Goods', 'goodsVnd'), part(vi ? 'Hoàn tiền' : 'Refund', 'refundedVnd', true), amount(vi ? 'Doanh thu' : 'Revenue', (e) => money(e.amountVnd))]
    case 'shipping_difference':
      return [group, platform, day, estimatedWhy, part(vi ? 'Khách trả' : 'Customer paid', 'customerPaidVnd'), part(vi ? 'Hãng thu' : 'Carrier fee', 'carrierChargedVnd'), amount(vi ? 'Chênh lệch' : 'Difference', (e) => signed(e.amountVnd))]
    case 'return_shipping':
      return [slip, platform, day, estimatedWhy, part(vi ? 'Chuyến về' : 'Return trip', 'returnShippingVnd'), part(vi ? 'Gửi hàng đổi' : 'Exchange trip', 'exchangeShippingVnd'), amount(vi ? 'Cộng' : 'Total', (e) => money(e.amountVnd))]
    case 'packaging':
      return [
        group, platform, day,
        { ...why, cell: (e) => reasonName(e.reason, vi) + (e.reason === 'exchange' ? (vi ? ', kiện hàng đổi' : ', exchange parcel') : '') },
        amount(vi ? 'Bao bì và vật tư' : 'Packaging', (e) => money(e.amountVnd)),
      ]
    case 'box_recovered':
      return [slip, platform, day, why, amount(vi ? 'Thu hồi được' : 'Recovered', (e) => signed(e.amountVnd))]
    case 'compensation':
      return [orders, platform, c.date(vi ? 'Ngày xác nhận mất' : 'Loss confirmed on'), amount(vi ? 'Bồi thường' : 'Compensation', (e) => signed(e.amountVnd))]
  }
}

/** Ngăn chi tiết một khoản: từng dòng cộng lại đúng bằng số ở khung tiền. */
export function MoneyDrawer({ line, from, to, platform, canOpenReturns, vi, ...rest }: DrawerProps & { line: MoneyLine }) {
  const load = useCallback(
    (page: number) => getMoneyEntries({ line, from, to, platform, page, limit: PAGE_SIZE }),
    [line, from, to, platform],
  )
  return <EntriesDrawer {...rest} vi={vi} load={load} columns={columnsFor(line, vi, canOpenReturns)} total={line === 'revenue' ? money : signed} />
}

/** Ba khoản của tiền lời: mỗi dòng là một SKU, có số lượng, giá nhập 1 cái và mã lô. */
export function ProfitDrawer({ line, from, to, platform, canOpenReturns, vi, ...rest }: DrawerProps & { line: ProfitLine }) {
  const load = useCallback(
    (page: number) => getProfitEntries({ line, from, to, platform, page, limit: PAGE_SIZE }),
    [line, from, to, platform],
  )
  const c = common(vi, canOpenReturns)
  const columns: Column<ProfitEntry>[] = [
    {
      head: vi ? 'SKU, mã lô' : 'SKU, lot',
      code: true,
      cell: (e) => (
        <>
          <span className="block text-ink">{e.sku}</span>
          <span className="block text-ink-subtle">{e.lotCodes.length ? e.lotCodes.join(', ') : vi ? 'Không có mã lô' : 'No lot code'}</span>
        </>
      ),
    },
    c.source(),
    c.day(),
    c.why(),
    { head: vi ? 'Số lượng' : 'Units', numeric: true, cell: (e) => num(e.quantity) },
    {
      head: vi ? 'Giá nhập 1 cái' : 'Unit cost',
      numeric: true,
      cell: (e) => (
        <>
          {e.unitCostVnd === null ? (vi ? 'Chưa có giá' : 'No cost') : money(e.unitCostVnd)}
          {e.estimatedVnd !== 0 ? <span className="block"><Estimate vi={vi} /></span> : null}
          {e.unitCostVnd !== null && e.unitsWithoutCost > 0 ? (
            <span className="block text-xs text-warning">{vi ? `${num(e.unitsWithoutCost)} cái chưa có giá` : `${num(e.unitsWithoutCost)} without cost`}</span>
          ) : null}
        </>
      ),
    },
    { head: vi ? 'Thành tiền' : 'Amount', numeric: true, cell: (e) => signed(e.amountVnd) },
  ]
  return <EntriesDrawer {...rest} vi={vi} load={load} columns={columns} total={signed} />
}

/** Từng khoản lỗ của một loại. Số dương, đã nằm sẵn trong tiền lời. */
export function LossDrawer({ kind, from, to, platform, canOpenReturns, vi, ...rest }: DrawerProps & { kind: LossKind }) {
  const load = useCallback(
    (page: number) => getLossEntries({ kind, from, to, platform, page, limit: PAGE_SIZE }),
    [kind, from, to, platform],
  )
  const c = common(vi, canOpenReturns)
  const columns: Column<LossEntry>[] = [
    c.source(),
    { head: vi ? 'Đơn' : 'Order', code: true, cell: (e) => (e.orders.length ? e.orders.map((o) => <span key={o.id} className="block">{o.code}</span>) : '—') },
    c.day(),
    c.why(),
    {
      head: vi ? 'Lỗ' : 'Loss',
      numeric: true,
      cell: (e) => (
        <>
          {money(e.lossVnd)}
          {e.estimated ? <span className="block"><Estimate vi={vi} /></span> : null}
          {e.unitsWithoutCost > 0 ? (
            <span className="block text-xs text-warning">{vi ? `${num(e.unitsWithoutCost)} cái chưa có giá nhập` : `${num(e.unitsWithoutCost)} without cost`}</span>
          ) : null}
        </>
      ),
    },
  ]
  return <EntriesDrawer {...rest} vi={vi} load={load} columns={columns} total={money} />
}
