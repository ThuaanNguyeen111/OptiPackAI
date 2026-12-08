// AOFP-362 (issue #240, đợt 4) — xoá hẳn kho phải qua hộp xác nhận của hệ thống.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { PortalProvider } from '../context/portal-provider'
import { ToastProvider } from '../components/ui/Toast'
import { AdminWarehousePage } from '../pages/AdminWarehousePage'

const purge = vi.fn(() => Promise.resolve({ warehouses: 1, zones: 0, bins: 0, assignments: 0 }))
const warehouse = { id: 'w1', warehouseCode: 'WH1', warehouseName: 'Kho 1', address: 'HCM', isActive: true }

vi.mock('../components/portal/PortalTopBar', () => ({ PortalTopBar: () => null }))
vi.mock('../hooks/useAdminWarehouse', () => ({
  useAdminWarehouse: () => ({
    error: null,
    loading: false,
    mutating: false,
    showInactive: false,
    warehouses: [warehouse],
    selectedWarehouse: warehouse,
    selectedWarehouseId: 'w1',
    zones: [],
    selectedZone: null,
    selectedZoneId: '',
    bins: [],
    allBins: [],
    assignments: [],
    unassigned: [],
    purgeWarehouse: () => purge(),
  }),
}))
vi.mock('../api/warehouse.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/warehouse.api')>()),
  listCategories: () => Promise.resolve([]),
}))
vi.mock('../api/catalog.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/catalog.api')>()),
  listColors: () => Promise.resolve([]),
}))
vi.mock('../pages/admin-warehouse/ProductModelsTab', () => ({ ProductModelsTab: () => <p>Nội dung mô hình 3D</p> }))

afterEach(() => {
  cleanup()
  purge.mockClear()
})

function renderPage(path = '/') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <PortalProvider>
        <ToastProvider>
          <AdminWarehousePage />
        </ToastProvider>
      </PortalProvider>
    </MemoryRouter>,
  )
}

async function openPurge() {
  renderPage()
  fireEvent.click(screen.getByRole('button', { name: 'Kho hàng' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Xoá hẳn' }))
  return screen.findByRole('dialog')
}

describe('Cấu hình kho — xoá hẳn kho', () => {
  it('bấm Hủy thì không gọi API', async () => {
    const dialog = await openPurge()
    expect(dialog.textContent).toContain('Không hoàn tác được')
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Hủy' }).at(-1) as HTMLElement)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(purge).not.toHaveBeenCalled()
  })

  it('xác nhận thì gọi API một lần và báo kết quả', async () => {
    const dialog = await openPurge()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xoá hẳn' }))
    expect(await screen.findByText('Đã xoá hẳn 1 kho.')).toBeTruthy()
    expect(purge).toHaveBeenCalledTimes(1)
  })
})

describe('Cấu hình kho — tab trên URL', () => {
  it('mở thẳng tab Mô hình 3D bằng ?catalog=models', () => {
    renderPage('/app/admin/warehouse?catalog=models')
    expect(screen.getByText('Nội dung mô hình 3D')).toBeTruthy()
  })
})
