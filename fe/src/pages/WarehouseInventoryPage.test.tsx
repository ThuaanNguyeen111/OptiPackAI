import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { UserRole } from '../types/auth'
import type { BinLocationRecord, SkuBinAssignmentRecord } from '../types/warehouse-admin'
import { WarehouseInventoryPage } from './WarehouseInventoryPage'

const bins: BinLocationRecord[] = [
  {
    id: 'aaaaaaaaaaaaaaaaaaaaaaaa',
    warehouseId: 'wh1',
    zoneId: 'z1',
    binCode: '',
    aisle: '01',
    rack: 1,
    level: 1,
    isActive: true,
    layoutVersion: 1,
    side: null,
    cell: null,
    capacity: 10,
    designated: null,
    pickSequence: 1,
    assignedSkuCount: 0,
    quantityOnHandTotal: 0,
    occupancy: 'empty',
  },
  {
    id: 'bbbbbbbbbbbbbbbbbbbbbbbb',
    warehouseId: 'wh1',
    zoneId: 'z1',
    binCode: 'B-01',
    aisle: '01',
    rack: 1,
    level: 1,
    isActive: true,
    layoutVersion: 1,
    side: null,
    cell: null,
    capacity: 10,
    designated: null,
    pickSequence: 2,
    assignedSkuCount: 1,
    quantityOnHandTotal: 0,
    occupancy: 'empty',
  },
  {
    id: 'cccccccccccccccccccccccc',
    warehouseId: 'wh1',
    zoneId: 'z1',
    binCode: 'C-01',
    aisle: '01',
    rack: 1,
    level: 1,
    isActive: true,
    layoutVersion: 1,
    side: null,
    cell: null,
    capacity: 10,
    designated: null,
    pickSequence: 3,
    assignedSkuCount: 1,
    quantityOnHandTotal: 5,
    occupancy: 'in_use',
  },
]

const assignments: SkuBinAssignmentRecord[] = [
  {
    id: 'as-b',
    warehouseId: 'wh1',
    platform: 'lazada',
    shopId: 'shop',
    sellerSku: 'SKU-B',
    binLocationId: 'bbbbbbbbbbbbbbbbbbbbbbbb',
    quantityOnHand: 0,
    masterSku: null,
    binCode: 'B-01',
  },
  {
    id: 'as-c',
    warehouseId: 'wh1',
    platform: 'lazada',
    shopId: 'shop',
    sellerSku: 'SKU-C',
    binLocationId: 'cccccccccccccccccccccccc',
    quantityOnHand: 5,
    masterSku: null,
    binCode: 'C-01',
  },
]

const listWarehouseBinLocations = vi.fn(
  (_warehouseId: string, options?: { occupancy?: string }) => {
    if (options?.occupancy) {
      return Promise.resolve(bins.filter((bin) => bin.occupancy === options.occupancy))
    }
    return Promise.resolve(bins)
  },
)

vi.mock('../api/warehouse.api', () => ({
  listWarehouses: () =>
    Promise.resolve([
      { id: 'wh1', warehouseCode: 'WH', warehouseName: 'Kho', isActive: true },
    ]),
  listWarehouseZones: () =>
    Promise.resolve([{ id: 'z1', warehouseId: 'wh1', zoneCode: 'A', zoneName: 'A', isActive: true }]),
  listWarehouseBinLocations: (...args: [string, { occupancy?: string }?]) =>
    listWarehouseBinLocations(...args),
  listSkuBinAssignments: () => Promise.resolve(assignments),
  readStoredWarehouseId: () => 'wh1',
  writeStoredWarehouseId: () => {},
  listStockMovements: vi.fn(),
  listAssignmentLots: vi.fn(),
  listStockLots: vi.fn(),
  listStockReceipts: vi.fn(),
  getStockReceipt: vi.fn(),
  createStockReceipt: vi.fn(),
  openWarehouseDocument: vi.fn(),
  stockReceiptDocumentPath: vi.fn(),
  transferStockAssignment: vi.fn(),
}))

function renderPage() {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={['/app/inventory']}>
        <AuthProvider>
          <PortalProvider>
            <WarehouseInventoryPage />
          </PortalProvider>
        </AuthProvider>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

beforeEach(() => {
  writeSession({
    accessToken: 'test',
    refreshToken: 'test',
    role: UserRole.ADMIN,
    mustChangePassword: false,
  })
  listWarehouseBinLocations.mockClear()
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('tồn kho theo ô', () => {
  it('Ô trống gồm ô chưa gán và ô SKU về 0, không gồm ô còn hàng', async () => {
    const view = renderPage()
    expect(await view.findByText(/3 ô · 2 ô trống · 0 ô đầy · 1 dòng SKU hết hàng/)).toBeTruthy()
    expect(view.getByText(/Hiển thị 1–3 \/ 3 dòng/)).toBeTruthy()
    expect(view.getByText('Chưa có mã')).toBeTruthy()
    expect(view.queryByText('aaaaaaaa')).toBeNull()

    fireEvent.click(view.getByRole('button', { name: 'Ô trống' }))

    await waitFor(() => {
      expect(view.queryByText('C-01')).toBeNull()
    })
    expect(view.getByText('Chưa có mã')).toBeTruthy()
    expect(view.getByText('B-01')).toBeTruthy()
    expect(view.getByText('Vị trí của SKU SKU-B')).toBeTruthy()
    expect(view.queryByText('SKU-C')).toBeNull()
    expect(listWarehouseBinLocations).toHaveBeenCalledWith('wh1', { occupancy: 'empty' })
  })
})
