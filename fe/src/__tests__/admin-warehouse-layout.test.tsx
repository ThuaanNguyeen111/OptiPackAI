import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { useState } from 'react'
import { PortalProvider } from '../context/portal-provider'
import { ToastProvider } from '../components/ui/Toast'
import { AdminWarehousePage } from '../pages/AdminWarehousePage'
import { ApiError, formatApiError } from '../lib/api'
import { useActionError } from '../hooks/useActionError'
import type { BinLocationRecord, WarehouseZoneRecord } from '../types/warehouse-admin'

const warehouse = {
  id: 'w1',
  warehouseCode: 'WH1',
  warehouseName: 'Kho 1',
  address: 'HCM',
  isActive: true,
  provinceCode: '79',
  districtCode: '760',
}

const zones: WarehouseZoneRecord[] = [
  {
    id: 'z-ka',
    warehouseId: 'w1',
    zoneCode: 'KA',
    zoneName: 'Khu A',
    description: '',
    isActive: true,
    zoneType: 'pick',
  },
  {
    id: 'z-kb',
    warehouseId: 'w1',
    zoneCode: 'KB',
    zoneName: 'Khu B',
    description: '',
    isActive: true,
    zoneType: 'pick',
  },
]

function bin(id: string, zoneId: string, binCode: string): BinLocationRecord {
  return {
    id,
    warehouseId: 'w1',
    zoneId,
    binCode,
    aisle: 'D1',
    rack: 1,
    level: 1,
    isActive: true,
    layoutVersion: 2,
    side: 'P',
    cell: 1,
    capacity: 10,
    designated: { categoryCode: 'AO', size: 'M', colorCode: null },
    pickSequence: 1,
  }
}

const allBins = [
  bin('b1', 'z-ka', 'KA-D1-P01-T01-1'),
  bin('b2', 'z-ka', 'KA-D1-P02-T01-1'),
  bin('b3', 'z-kb', 'KB-D1-P01-T01-1'),
]

const createZone = vi.fn()
const createRack = vi.fn()
const addRackCells = vi.fn()

vi.mock('../components/portal/PortalTopBar', () => ({ PortalTopBar: () => null }))
vi.mock('../hooks/useAdminWarehouse', () => ({
  useAdminWarehouse: () => {
    const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null)
    const selectedZone = zones.find((zone) => zone.id === selectedZoneId) ?? null
    const { error, setError } = useActionError()
    // Như hook thật: thao tác ghi lỗi thì tự báo rồi ném tiếp.
    const reporting =
      (fn: (...args: unknown[]) => unknown) =>
      async (...args: unknown[]) => {
        try {
          return await fn(...args)
        } catch (err: unknown) {
          setError(formatApiError(err))
          throw err
        }
      }
    return {
      error,
      setError,
      loading: false,
      mutating: false,
      showInactive: false,
      setShowInactive: () => undefined,
      warehouses: [warehouse],
      selectedWarehouse: warehouse,
      selectedWarehouseId: 'w1',
      zones,
      selectedZone,
      selectedZoneId,
      bins: selectedZoneId ? allBins.filter((row) => row.zoneId === selectedZoneId) : allBins,
      allBins,
      assignments: [],
      unassigned: [{ platform: 'aurelle', shop_id: 's', seller_sku: 'GIAY-001-DEN-38', product_name: 'Giày' }],
      selectZone: setSelectedZoneId,
      createZone: reporting(createZone),
      createRack: reporting(createRack),
      addRackCells: reporting(addRackCells),
      reload: () => Promise.resolve(),
      reloadUnassigned: () => Promise.resolve(),
    }
  },
}))
vi.mock('../api/warehouse.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/warehouse.api')>()),
  listCategories: () =>
    Promise.resolve([
      {
        code: 'THOI',
        name: 'Thời trang',
        parentCode: null,
        level: 1,
        sizeScale: [],
        allowOverCapacity: true,
        isActive: true,
        children: [
          {
            code: 'AO',
            name: 'Áo',
            parentCode: 'THOI',
            level: 2,
            sizeScale: ['M'],
            allowOverCapacity: true,
            isActive: true,
          },
        ],
      },
    ]),
}))
vi.mock('../api/catalog.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/catalog.api')>()),
  listColors: () => Promise.resolve([]),
}))
vi.mock('../pages/admin-warehouse/ProductModelsTab', () => ({ ProductModelsTab: () => <p>Nội dung mô hình 3D</p> }))

afterEach(() => {
  cleanup()
  createZone.mockReset()
  createRack.mockReset()
  addRackCells.mockReset()
})

beforeEach(() => {
  createZone.mockResolvedValue(undefined)
  createRack.mockResolvedValue(2)
  addRackCells.mockResolvedValue(7)
})

function renderLayout(path = '/') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <PortalProvider>
        <ToastProvider>
          <AdminWarehousePage />
        </ToastProvider>
      </PortalProvider>
    </MemoryRouter>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Kho hàng' }))
}

async function fillZoneForm(code: string, name: string) {
  fireEvent.change(screen.getByPlaceholderText('Mã (KA)'), { target: { value: code } })
  fireEvent.change(screen.getByPlaceholderText('Tên khu (2–60 ký tự)'), { target: { value: name } })
  fireEvent.click(screen.getByRole('button', { name: 'Tạo khu' }))
}

describe('Cấu hình kho — Khu và kệ', () => {
  it('tạo khu thành công thì hiện toast', async () => {
    renderLayout()
    await fillZoneForm('KC', 'Khu C')
    expect(await screen.findByText('Đã tạo khu.')).toBeTruthy()
    expect(createZone).toHaveBeenCalledTimes(1)
  })

  it('tạo khu thất bại thì hiện toast lỗi', async () => {
    createZone.mockRejectedValue(new ApiError(409, ['Mã khu đã tồn tại trong kho này.'], 'WH_ZONE_CODE_IN_USE'))
    renderLayout()
    await fillZoneForm('KA', 'Khu A')
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('Mã khu đã tồn tại trong kho này.'))
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.queryByText('Đã tạo khu.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Đã hiểu' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('mở khu thì có ô tìm và lọc kệ ngay khi gõ', async () => {
    renderLayout()
    expect(screen.queryByLabelText('Tìm kệ trong khu KA')).toBeNull()
    fireEvent.click(screen.getByText('KA'))
    const search = await screen.findByLabelText('Tìm kệ trong khu KA')
    const binCodes = () =>
      [...document.querySelectorAll('[data-label="Mã kệ"]')].map((cell) => cell.textContent)
    expect(binCodes()).toEqual(['KA-D1-P01-T01-1', 'KA-D1-P02-T01-1'])
    fireEvent.change(search, { target: { value: 'P02' } })
    await waitFor(() => {
      expect(binCodes()).toEqual(['KA-D1-P02-T01-1'])
    })
    expect(binCodes()).not.toContain('KB-D1-P01-T01-1')
  })

  it('mở từ màn khác khi hết ô: đúng khu, form thêm ô điền sẵn, Admin bấm mới thêm', async () => {
    renderLayout('/?area=warehouse&add=cells&zone=z-ka&aisle=D1&side=P&bay=1&tier=1&room=2&category=AO&size=M&forSku=AO-001-DEN-M')
    const form = await screen.findByRole('form', { name: 'Thêm ô vào kệ có sẵn' })
    expect(screen.getByText(/Đang thêm chỗ cho mã AO-001-DEN-M/)).toBeTruthy()
    expect(addRackCells).not.toHaveBeenCalled()
    await waitFor(() => expect(within(form).getByRole<HTMLButtonElement>('button', { name: 'Thêm ô' }).disabled).toBe(false))
    fireEvent.click(within(form).getByRole('button', { name: 'Thêm ô' }))
    expect(await screen.findByText(/Đã tạo 7 ô mới\. Quay lại trang trước/)).toBeTruthy()
    expect(addRackCells).toHaveBeenCalledWith({ aisle: 'D1', side: 'P', bay: 1, tier: 1, category_code: 'AO', capacity_per_cell: 10, cells: [{ size: 'M' }, {}] })
    await waitFor(() => expect(screen.queryByText(/Đang thêm chỗ/)).toBeNull())
  })

  it('tạo kệ thành công và thất bại đều hiện toast', async () => {
    renderLayout()
    fireEvent.click(screen.getByText('KA'))
    await screen.findByText('Tạo kệ mới')
    const category = await screen.findByLabelText('Loại hàng')
    fireEvent.keyDown(category, { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /AO/ }))
    fireEvent.keyDown(screen.getByLabelText('Size tầng 1'), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'M' }))
    fireEvent.change(screen.getByPlaceholderText('1 – 30'), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: 'Tạo kệ' }))
    expect(await screen.findByText('Đã tạo 2 ô mới.')).toBeTruthy()

    createRack.mockRejectedValueOnce(new Error('Kệ D1-P01 đã tồn tại trong khu này.'))
    fireEvent.click(screen.getByRole('button', { name: 'Tạo kệ' }))
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      expect.stringContaining('Kệ D1-P01 đã tồn tại trong khu này.'),
    )
  })
})
