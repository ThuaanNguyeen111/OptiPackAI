// Sửa giá nhập của lô và tiền của nhóm đơn ở Chi tiết đơn.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GroupMoneyCard } from '../components/orders/GroupMoneyCard'
import { LotCostDialog } from '../components/warehouse/LotCostDialog'
import type { StockLotRecord } from '../types/warehouse-admin'

let role = 4
vi.mock('../context/use-auth', () => ({ useAuth: () => ({ session: { role } }) }))

const sent: { url: string; init?: RequestInit }[] = []
let reply: () => Response = () => Response.json({})

beforeEach(() => {
  role = 4
  sent.length = 0
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    sent.push({ url: String(url), init })
    return Promise.resolve(reply())
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const lot: StockLotRecord = {
  id: 'l1', assignmentId: 'a1', binLocationId: 'b1', platform: 'aurelle', shopId: 's', sellerSku: 'AO-M', masterSku: null, lotCode: 'PN-1',
  receivedAt: '2026-12-20T03:00:00Z', quantityReceived: 10, quantityRemaining: 5, source: 'receipt', receiptId: 'r1', unitCostVnd: 950_000, unitCostSource: 'receipt',
  costHistory: [{ fromVnd: null, toVnd: 950_000, reason: 'Bổ sung giá', followsSourceLot: true, at: '2026-12-21T03:00:00Z' }],
}

const settle = (run: () => void): Promise<void> => act(async () => {
  run()
  await new Promise((done) => setTimeout(done, 20))
})

function openDialog(canEdit = true) {
  const onSaved = vi.fn()
  render(<LotCostDialog lot={lot} warehouseId="w1" vi canEdit={canEdit} onClose={() => undefined} onSaved={onSaved} />)
  return onSaved
}
const save = (): Promise<void> => settle(() => fireEvent.click(screen.getByRole('button', { name: 'Lưu giá mới' })))
const type = (name: RegExp, value: string) => fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } })

it('sửa giá: thiếu giá hoặc lý do ngắn thì không gửi; đủ thì gửi đúng', async () => {
  const onSaved = openDialog()
  expect(screen.getByText(/Tiền lời của các ngày trước sẽ đổi/)).toBeTruthy()
  expect(screen.getByText('Đổi theo lô gốc')).toBeTruthy()
  type(/Lý do sửa giá/, 'sai')
  await save()
  expect(screen.getByText('Nhập giá từ 1 đến 50.000.000 đ')).toBeTruthy()
  expect(screen.getByText('Ghi lý do từ 5 đến 300 ký tự')).toBeTruthy()
  type(/Giá mới cho 1 cái/, '950000')
  await save()
  expect(screen.getByText('Giá mới đang giống giá cũ')).toBeTruthy()
  expect(sent).toHaveLength(0)

  reply = () => Response.json({ lots: [{ ...lot, unitCostVnd: 95_000 }] })
  type(/Giá mới cho 1 cái/, '95000')
  type(/Lý do sửa giá/, '  Gõ nhầm thừa một số 0 ')
  await save()
  expect(sent[0].url).toContain('/warehouse/warehouses/w1/lots/l1/unit-cost')
  expect(sent[0].init?.method).toBe('PATCH')
  expect(JSON.parse(String(sent[0].init?.body))).toEqual({ unit_cost_vnd: 95_000, reason: 'Gõ nhầm thừa một số 0' })
  expect(onSaved).toHaveBeenCalledWith('Đã đổi giá lô PN-1 thành 95.000 đ, áp cho 1 dòng tồn.')
})

it('lưu lỗi thì giữ nguyên hộp và báo lỗi tại chỗ', async () => {
  const onSaved = openDialog()
  reply = () => Response.json({ message: 'Lô vừa được sửa' }, { status: 409 })
  type(/Giá mới cho 1 cái/, '95000')
  type(/Lý do sửa giá/, 'Gõ nhầm số')
  await save()
  expect(screen.getByText('Lô vừa được sửa')).toBeTruthy()
  expect(onSaved).not.toHaveBeenCalled()
})

it('Chủ cửa hàng chỉ xem lịch sử, không có nút lưu', () => {
  openDialog(false)
  expect(screen.getByRole('dialog', { name: 'Lịch sử giá nhập' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Lưu giá mới' })).toBeNull()
})

const entry = { date: '2026-12-22T03:00:00.000Z', reason: 'delivered', groupId: 'g1', groupCode: 'NG-1', orders: [], returnId: null, rmaCode: null }
const group = {
  applicable: true,
  totals: { revenue: 990_000, packaging: -20_000, remaining: 970_000 },
  profit: { goodsCostVnd: -450_000, goodsRestockedVnd: 90_000, warehouseLossVnd: -90_000, totalVnd: 520_000, unitsWithoutCost: 1 },
  entries: [{ ...entry, line: 'revenue', amountVnd: 990_000, parts: {} }],
  profitEntries: [{ ...entry, line: 'goods_cost', amountVnd: -450_000, sku: 'AO-M', quantity: 3, unitCostVnd: 150_000, estimatedVnd: 0, lotCodes: ['LO-A'] }],
}
const openGroup = (): Promise<void> => settle(() => {
  render(<MemoryRouter><GroupMoneyCard groupId="g1" orderCount={2} vi /></MemoryRouter>)
})

it('tiền nhóm đơn: từng khoản, giá nhập, mã lô và Tiền lời', async () => {
  reply = () => Response.json(group)
  await openGroup()
  const card = screen.getByRole('heading', { name: 'Doanh thu, chi phí và tiền lời' }).closest('section')?.textContent
  for (const part of ['Tính chung cho 2 đơn trong nhóm', '970.000 ₫', 'AO-M: 3 × 150.000 ₫, lô LO-A', '520.000 ₫', 'Có 1 món chưa có giá nhập']) expect(card).toContain(part)
})

it('không áp dụng cho Lazada, và vai trò khác thì không gọi máy chủ', async () => {
  reply = () => Response.json({ applicable: false })
  await openGroup()
  expect(screen.queryByText('Doanh thu, chi phí và tiền lời')).toBeNull()
  cleanup()
  sent.length = 0
  role = 1
  await openGroup()
  expect(sent).toHaveLength(0)
})

it('chưa giao xong thì nói rõ khi nào có số', async () => {
  reply = () => Response.json({ applicable: true, totals: {}, profit: {}, entries: [], profitEntries: [] })
  await openGroup()
  expect(screen.getByText('Chưa có khoản nào. Tiền được ghi khi đơn giao xong.')).toBeTruthy()
})
