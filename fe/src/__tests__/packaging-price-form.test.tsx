import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../components/ui/Toast'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { PackagingMaterialsPage } from '../pages/PackagingMaterialsPage'
import { UserRole } from '../types/auth'

/** Form sửa thùng có ô đơn giá: hiện giá đang lưu, gửi đúng số, để trống thì gửi null, quá trần thì không gửi. */
const box = {
  id: 'b1', code: 'CTN-001', name: 'Thùng nhỏ', innerMm: { length_mm: 240, width_mm: 230, height_mm: 100 }, outerMm: { length_mm: 246, width_mm: 236, height_mm: 106 },
  tareG: 60, maxLoadG: 20_000, priceVnd: 5_000, quantityOnHand: 9, available: 9, reserved: 0, reorderLevel: 1, stockStatus: 'in_stock', isActive: true,
}
const patches: Record<string, unknown>[] = []

beforeEach(() => {
  patches.length = 0
  writeSession({ accessToken: 'test', refreshToken: 'test', role: UserRole.ADMIN, mustChangePassword: false })
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    if (init?.method === 'PATCH') patches.push(JSON.parse(String(init.body)) as Record<string, unknown>)
    const body = init?.method === 'PATCH' ? box : url.includes('/packaging/boxes') ? [box] : []
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }))
  }))
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false }))
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear() })

it('sửa đơn giá thùng', async () => {
  render(
    <ThemeProvider><MemoryRouter><AuthProvider><PortalProvider><ToastProvider><PackagingMaterialsPage /></ToastProvider></PortalProvider></AuthProvider></MemoryRouter></ThemeProvider>,
  )
  const open = async () => {
    const row = (await screen.findAllByText('CTN-001')).map((el) => el.closest('tr')).find(Boolean) as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: /sửa/i }))
    const dialog = await screen.findByRole('dialog')
    return { dialog, price: within(dialog).getByLabelText(/đơn giá/i) as HTMLInputElement, save: within(dialog).getByRole('button', { name: 'Lưu' }) }
  }
  let form = await open()
  expect(form.price.value).toBe('5.000')
  fireEvent.change(form.price, { target: { value: '9000000' } })
  fireEvent.click(form.save)
  expect(await within(form.dialog).findByText(/tối đa 1\.000\.000/)).toBeTruthy()
  expect(patches).toHaveLength(0)
  fireEvent.change(form.price, { target: { value: '6500' } })
  fireEvent.click(form.save)
  await waitFor(() => expect(patches).toHaveLength(1))
  expect(patches[0]?.price_vnd).toBe(6_500)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  form = await open()
  fireEvent.change(form.price, { target: { value: '' } })
  fireEvent.click(form.save)
  await waitFor(() => expect(patches).toHaveLength(2))
  expect(patches[1]?.price_vnd).toBeNull()
})

it('AOFP-847 — Admin thấy đơn giá trong bảng và tab Chi phí theo sản phẩm; nhân viên kho không thấy giá lẫn tab chi phí', async () => {
  const page = (
    <ThemeProvider><MemoryRouter><AuthProvider><PortalProvider><ToastProvider><PackagingMaterialsPage /></ToastProvider></PortalProvider></AuthProvider></MemoryRouter></ThemeProvider>
  )
  render(page)
  await screen.findAllByText('CTN-001')
  expect(screen.getByRole('columnheader', { name: 'Đơn giá' })).toBeTruthy()
  expect(screen.getByText('5.000 đ')).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Chi phí theo sản phẩm' })).toBeTruthy()

  cleanup()
  writeSession({ accessToken: 'test', refreshToken: 'test', role: UserRole.WAREHOUSE_STAFF, mustChangePassword: false })
  render(page)
  await screen.findAllByText('CTN-001')
  expect(screen.queryByRole('columnheader', { name: 'Đơn giá' })).toBeNull()
  expect(screen.queryByText('5.000 đ')).toBeNull()
  expect(screen.queryByRole('tab', { name: 'Chi phí theo sản phẩm' })).toBeNull()
})
