import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { oddCosts, summarizeBinCost, type BinSkuCost } from '../components/warehouse/bin-cost'
import { ToastProvider } from '../components/ui/Toast'
import { PortalProvider } from '../context/portal-provider'
import { sumLineCosts } from '../lib/unit-cost'
import { WarehouseInventoryPage } from '../pages/WarehouseInventoryPage'
import type { BinCostLevel } from '../types/warehouse-admin'

const api = vi.hoisted(() => ({ role: 4, listBinCosts: vi.fn(), listStockLots: vi.fn(), listStockReceipts: vi.fn(), getStockReceipt: vi.fn(), getReceiptActions: vi.fn() }))

vi.mock('../context/use-auth', () => ({ useAuth: () => ({ session: { role: api.role } }) }))
vi.mock('../components/portal/PortalTopBar', () => ({ PortalTopBar: ({ children }: { children?: ReactNode }) => <header>{children}</header> }))
vi.mock('../api/warehouse.api', async (original) => ({
  ...(await original<object>()),
  ...api,
  listWarehouses: () => Promise.resolve([{ id: 'w1', warehouseCode: 'WH1', warehouseName: 'Kho 1', address: '', isActive: true }]),
  listWarehouseZones: () => Promise.resolve([]),
  listWarehouseBinLocations: () =>
    Promise.resolve(['A-1', 'A-2', 'A-3'].map((binCode, i) => ({ id: `b${i}`, zoneId: 'z', binCode, capacity: 100, pickSequence: i, isActive: true }))),
  listSkuBinAssignments: () =>
    Promise.resolve([
      { id: 'a0', binLocationId: 'b0', sellerSku: 'AO-M', masterSku: 'AO-M', platform: 'aurelle', shopId: 's', quantityOnHand: 77 },
      { id: 'a1', binLocationId: 'b1', sellerSku: 'QUAN-L', masterSku: null, platform: 'aurelle', shopId: 's', quantityOnHand: 3 },
    ]),
}))

const level = (unitCostVnd: number | null, quantity = 1, lotCount = 1, extra: Partial<BinCostLevel> = {}): BinCostLevel => ({
  unitCostVnd, quantity, lotCount, receivedFrom: '2026-10-02T03:00:00Z', estimated: false, shipsNext: false, ...extra,
})
const sku = (levels: BinCostLevel[] | null, quantity = 5): BinSkuCost => ({
  assignmentId: 'a', label: 'AO-M', quantity,
  cost: levels && {
    assignmentId: 'a', binLocationId: 'b', levels,
    lotCount: levels.reduce((sum, l) => sum + l.lotCount, 0),
    totalValueVnd: levels.reduce((sum, l) => sum + l.quantity * (l.unitCostVnd ?? 0), 0),
    missingCostQuantity: levels.reduce((sum, l) => sum + (l.unitCostVnd === null ? l.quantity : 0), 0),
  },
})
const fourPrices = [level(40_000, 12, 3, { shipsNext: true }), level(42_000, 35, 4), level(45_000, 20, 2), level(47_000, 10, 1)]

describe('Giá nhập của một ô', () => {
  it('đủ 5 trường hợp trong tài liệu', () => {
    expect(summarizeBinCost([sku([level(40_000)])], true)).toEqual({ price: '40.000 đ', note: null, odd: false })
    expect(summarizeBinCost([sku(fourPrices)], true)).toEqual({ price: '40.000 – 47.000 đ', note: '4 mức giá, 10 lô', odd: false })
    expect(summarizeBinCost([sku([level(40_000, 5, 1, { estimated: true })])], true)).toMatchObject({ price: '40.000 đ', note: 'ước tính' })
    expect(summarizeBinCost([sku([level(null)])], true)).toMatchObject({ price: 'Chưa có giá' })
    expect(summarizeBinCost([sku(null)], true)).toMatchObject({ price: 'Chưa có giá' }) // có tồn mà không có lô nào
    expect(summarizeBinCost([sku(null, 0)], true)).toBeNull()
    expect(summarizeBinCost([], true)).toBeNull()
  })

  it('giá lạ: từ gấp đôi hoặc từ một nửa mức giá ở giữa, xét riêng từng mã', () => {
    expect([...oddCosts([level(42_000), level(43_000), level(450_000)])]).toEqual([450_000])
    expect([...oddCosts([level(42_000), level(43_000), level(4_200)])]).toEqual([4_200])
    expect([...oddCosts([level(40_000), level(79_000)])]).toEqual([])
    expect([...oddCosts([level(40_000), level(80_000)])]).toEqual([40_000, 80_000])
    expect([...oddCosts([level(42_000), level(null)])]).toEqual([])
    expect(summarizeBinCost([sku([level(42_000), level(43_000), level(450_000)])], true)).toMatchObject({ odd: true, note: 'Giá lạ, kiểm lại' })
    // Hai mã khác giá nhau xa trong cùng ô là bình thường.
    expect(summarizeBinCost([sku([level(40_000)]), sku([level(300_000)])], true)).toMatchObject({ odd: false, note: '2 mức giá, 2 lô' })
  })

  it('tổng tiền phiếu: thiếu giá vẫn cộng phần còn lại; không có quyền thì không có số', () => {
    expect(sumLineCosts([{ quantity: 2, unitCostVnd: 40_000 }, { quantity: 3, unitCostVnd: null }])).toEqual({ totalVnd: 80_000, missing: true })
    expect(sumLineCosts([{ quantity: 3, unitCostVnd: null }])).toEqual({ totalVnd: null, missing: true })
    expect(sumLineCosts([{ quantity: 3 }])).toBeNull()
  })
})

const receipt = (id: string, extra: object = {}) => ({
  id, receiptCode: id, warehouseId: 'w1', lotCode: id, receivedAt: '2026-12-20T03:00:00Z', supplier: 'Xưởng may', note: null, totalQuantity: 5, createdBy: 'u', createdAt: '',
  documentPhotoUrls: [], photoSuspect: false, ocrStatus: 'matched', ocrChecks: [], status: 'active',
  lines: [
    { assignmentId: 'a0', binLocationId: 'b0', lotId: 'l0', platform: 'aurelle', shopId: 's', sellerSku: 'AO-M', masterSku: 'AO-M', quantity: 2, unitCostVnd: 45_000, previousUnitCostVnd: 40_000 },
    { assignmentId: 'a1', binLocationId: 'b1', lotId: 'l1', platform: 'aurelle', shopId: 's', sellerSku: 'QUAN-L', masterSku: null, quantity: 3, unitCostVnd: null },
  ],
  ...extra,
})

const phone = (matches: boolean) =>
  vi.stubGlobal('matchMedia', () => ({ matches, addEventListener: () => {}, removeEventListener: () => {} }))

const openPage = (url = '/app/inventory') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <PortalProvider>
        <ToastProvider>
          <WarehouseInventoryPage />
        </ToastProvider>
      </PortalProvider>
    </MemoryRouter>,
  )

beforeEach(() => {
  api.role = 4
  phone(false)
  api.listBinCosts.mockResolvedValue([{ ...sku(fourPrices).cost, assignmentId: 'a0', binLocationId: 'b0' }])
  api.listStockLots.mockResolvedValue([])
  api.listStockReceipts.mockResolvedValue([receipt('PN-1'), receipt('PN-2', { status: 'cancelled' }), receipt('PN-3', { status: 'rejected', lines: [] })])
  api.getStockReceipt.mockImplementation((_w: string, id: string) => Promise.resolve(receipt(id)))
  api.getReceiptActions.mockResolvedValue({ canApprove: false, canRequestRetake: false, canCancel: false, unitsOut: 0 })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('Tab Ô kệ', () => {
  const priceButton = () => screen.findByRole('button', { name: 'Xem giá nhập ô A-1: 40.000 – 47.000 đ, 4 mức giá, 10 lô' })

  it('một lần gọi cho cả kho; bấm giá bung bảng, không mở chi tiết ô; "Xem đủ" lọc đúng mã', async () => {
    openPage()
    const button = await priceButton()
    expect(api.listBinCosts).toHaveBeenCalledTimes(1)
    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getAllByText('Xuất trước')).not.toHaveLength(0) // máy tính ở cột Ghi chú, điện thoại ở dưới giá
    expect(screen.getByText('3.320.000 đ')).toBeTruthy()
    expect(screen.queryByRole('tab', { name: 'Lô trong ô' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Xem đủ 10 lô' }))
    await waitFor(() => expect(api.listStockLots).toHaveBeenLastCalledWith('w1', expect.objectContaining({ master_sku: 'AO-M' })))
    const search = screen.getByLabelText<HTMLInputElement>('Tìm lô hàng')
    expect(search.value).toBe('AO-M')
    fireEvent.change(search, { target: { value: '' } })
    await waitFor(() => expect(api.listStockLots).toHaveBeenLastCalledWith('w1', expect.objectContaining({ master_sku: undefined })))
  })

  it('điện thoại mở thành ngăn', async () => {
    phone(true)
    openPage()
    fireEvent.click(await priceButton())
    expect(within(await screen.findByRole('dialog')).getByText('3.320.000 đ')).toBeTruthy()
  })

  it('quá 5 mức giá thì ghi số mức còn lại, và vẫn nhắc nếu giá lạ nằm trong phần ẩn', async () => {
    const levels = [...Array.from({ length: 7 }, (_, i) => level(40_000 + i * 1000)), level(450_000)]
    api.listBinCosts.mockResolvedValue([{ ...sku(levels).cost, assignmentId: 'a0' }])
    openPage()
    fireEvent.click(await screen.findByRole('button', { name: /^Xem giá nhập ô A-1/ }))
    expect(screen.getByText(/và 3 mức giá khác/).textContent).toContain('Giá lạ, kiểm lại')
  })

  it('nhân viên kho: không gọi, không có cột', async () => {
    api.role = 1
    openPage()
    await screen.findByText('A-1')
    expect(api.listBinCosts).not.toHaveBeenCalled()
    expect(screen.queryByText('Giá nhập 1 cái')).toBeNull()
  })

  it('tải giá lỗi: báo lỗi, không ghi nhầm "Chưa có giá"', async () => {
    api.listBinCosts.mockRejectedValue(new Error('x'))
    openPage()
    expect(await screen.findByText(/Chưa tải được giá nhập/)).toBeTruthy()
    expect(screen.queryByText('Chưa có giá')).toBeNull()
    expect(screen.getByText('A-1')).toBeTruthy()
  })
})

describe('Tab Phiếu nhập', () => {
  it('cột Tổng tiền; phiếu hủy và bị từ chối gạch ngang; chi tiết có thành tiền và giá lần trước', async () => {
    openPage('/app/inventory?view=receipts')
    const rows = async () => (await screen.findAllByRole('row')).slice(1).map((row) => row.textContent ?? '')
    await waitFor(async () => expect(await rows()).toHaveLength(3))
    const [active, cancelled, rejected] = await rows()
    expect(active).toContain('90.000 đ')
    expect(active).toContain('chưa đủ giá nhập')
    expect(cancelled).toContain('—')
    expect(cancelled).not.toContain('90.000 đ')
    expect(rejected).toContain('Đã từ chối')

    fireEvent.click(screen.getAllByRole('row')[1]!)
    const detail = await screen.findByRole('complementary', { name: 'Phiếu PN-1' })
    expect(detail.textContent).toContain('2 × 45.000 đ')
    expect(detail.textContent).toContain('Lần trước 40.000 đ')
    expect(detail.textContent).toContain('Tổng tiền phiếu')
  })

  it('nhân viên kho: không có cột tiền, không có tổng', async () => {
    api.role = 1
    const plain = receipt('PN-1', { lines: receipt('x').lines.map((line) => ({ ...line, unitCostVnd: undefined, previousUnitCostVnd: undefined })) })
    api.listStockReceipts.mockResolvedValue([plain])
    api.getStockReceipt.mockResolvedValue(plain)
    openPage('/app/inventory?view=receipts&receipt=PN-1')
    const detail = await screen.findByRole('complementary', { name: 'Phiếu PN-1' })
    expect(detail.textContent).not.toMatch(/\d đ|Tổng tiền|Lần trước/)
    expect(screen.queryByText('Tổng tiền')).toBeNull()
  })
})
