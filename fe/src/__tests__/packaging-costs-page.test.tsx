import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PackingEstimate } from '../api/packing-estimate.api'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { buildNav } from '../lib/nav-config'
import { estimateParts, estimateSummary, estimateWhy } from '../lib/packing-estimate-view'
import { GroupPackingEstimate } from '../pages/order-groups/GroupPackingEstimate'
import { PackagingCostsPage } from '../pages/PackagingCostsPage'
import { UserRole } from '../types/auth'

const glasses: PackingEstimate = {
  parcelCount: 1,
  totalVnd: 6900,
  parcels: [
    {
      boxCode: 'CTN-003',
      boxName: 'Thùng CTN-003',
      boxKind: 'box',
      items: [{ sku: 'KINH-001', quantity: 1 }],
      lines: [
        { kind: 'box', code: 'CTN-003', name: 'Thùng CTN-003', quantity: 1, costVnd: 4500 },
        { kind: 'material', code: 'BUBBLE', name: 'Xốp hơi', quantity: 2, costVnd: 1600 },
        { kind: 'material', code: 'KRAFT', name: 'Giấy chèn', quantity: 1, costVnd: 800 },
      ],
      costVnd: 6900,
      reasons: ['fragile'],
    },
  ],
  notReady: [],
  unplaced: [],
}
const rows = [
  { productId: 'p1', sku: 'KINH-001', name: 'Kính mát', category: 'accessory', isFragile: true, outerRequirement: 'box_required', estimate: glasses },
  { productId: 'p2', sku: 'O-DAI', name: 'Ô dài', category: 'other', isFragile: false, outerRequirement: 'box_required', estimate: { parcelCount: 0, totalVnd: 0, parcels: [], notReady: [], unplaced: [{ sku: 'O-DAI', reason: 'quá dài' }] } },
]

function stubApi(reply: (url: string) => unknown): string[] {
  writeSession({ accessToken: 't', refreshToken: 'r', role: UserRole.STORE_OWNER, mustChangePassword: false })
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    calls.push(String(url))
    return Promise.resolve(new Response(JSON.stringify(reply(String(url))), { status: 200, headers: { 'Content-Type': 'application/json' } }))
  }))
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  }))
  return calls
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('Chi phí bao bì theo sản phẩm (AOFP-763)', () => {
  function renderPage(): string[] {
    const calls = stubApi((url) => (url.includes('/packing/sku-costs') ? { items: rows, total: 2, page: 1, limit: 20 } : {}))
    render(<ThemeProvider><MemoryRouter><AuthProvider><PortalProvider><PackagingCostsPage /></PortalProvider></AuthProvider></MemoryRouter></ThemeProvider>)
    return calls
  }

  it('mỗi dòng tự giải thích: đóng bằng gì, vì sao, tiền gồm những khoản nào; bấm mã SKU thì hiện bảng từng khoản', async () => {
    renderPage()
    const toggle = await screen.findByRole('button', { name: 'KINH-001' })
    expect(screen.getByText('6.900 đ')).toBeTruthy()
    expect(screen.getByText('Dễ vỡ')).toBeTruthy()
    // AOFP-847 — chưa bấm mở đã thấy lý do và các khoản cộng thành tiền.
    expect(screen.getByText(/^Hàng dễ vỡ nên bắt buộc thùng/)).toBeTruthy()
    expect(screen.getByText('Xốp hơi')).toBeTruthy()
    expect(screen.getByText('1.600 đ')).toBeTruthy()
    expect(screen.queryByText('Bao bì khi gửi lẻ 1 cái')).toBeNull()

    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getAllByText('Xốp hơi')).toHaveLength(2)
    expect(screen.getByText(/Vì sao: hàng dễ vỡ nên bắt buộc thùng/)).toBeTruthy()
    expect(screen.getByText('Bao bì khi gửi lẻ 1 cái')).toBeTruthy()
  })

  it('AOFP-847 — các khoản gộp qua mọi kiện và cộng lại đúng bằng tổng', () => {
    const line = (kind: 'box' | 'mailer' | 'material' | 'zip_bag', code: string, name: string, costVnd: number) => ({ kind, code, name, quantity: 1, costVnd })
    const parcel = (lines: ReturnType<typeof line>[], reasons: ('fragile' | 'mailer' | 'zip_bag')[]) => ({ boxCode: 'X', boxName: 'X', boxKind: 'box' as const, items: [], lines, costVnd: 0, reasons })
    const estimate = {
      parcelCount: 2, totalVnd: 7_400, notReady: [], unplaced: [],
      parcels: [
        parcel([line('box', 'CTN-003', 'Thùng 3', 4_000), line('material', 'BUBBLE-WRAP', 'Xốp hơi', 800)], ['fragile']),
        parcel([line('mailer', 'MAILER-20X30', 'Túi', 1_500), line('material', 'BUBBLE-WRAP', 'Xốp hơi', 800), line('zip_bag', 'ZIP-S', 'Túi zip S', 300)], ['mailer', 'zip_bag', 'fragile']),
      ],
    }
    const parts = estimateParts(estimate, true)
    expect(parts.map((p) => `${p.label} ${String(p.costVnd)}`)).toEqual(['Thùng 4000', 'Xốp hơi 1600', 'Túi niêm phong 1500', 'Túi zip 300'])
    expect(parts.reduce((sum, p) => sum + p.costVnd, 0)).toBe(estimate.totalVnd)
    expect(estimateWhy(estimate, true)).toBe('Hàng dễ vỡ nên bắt buộc thùng và có vật tư chống sốc; hàng mềm nên đi túi niêm phong; món được bọc túi zip.')
  })

  it('sản phẩm không thùng nào chứa vừa: ghi rõ, không có nút mở chi tiết', async () => {
    renderPage()
    expect(await screen.findByText('Không thùng nào chứa vừa')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'O-DAI' })).toBeNull()
  })

  it('gõ tìm thì gửi search và về trang 1', async () => {
    const calls = renderPage()
    fireEvent.change(await screen.findByRole('textbox', { name: 'Tìm theo mã SKU' }), { target: { value: 'KINH' } })
    await waitFor(() => expect(calls.some((url) => url.includes('search=KINH') && url.includes('page=1'))).toBe(true), { timeout: 2000 })
  })
})

describe('Dòng bao bì ở nhóm đơn (AOFP-763)', () => {
  it('chưa có kế hoạch: gọi route ước tính và ghi "Ước tính"', async () => {
    const calls = stubApi(() => ({ estimate: { ...glasses, parcelCount: 2, totalVnd: 9300 } }))
    render(<GroupPackingEstimate groupId="g1" hasPlan={false} vi />)
    expect(await screen.findByText('~2 kiện · bao bì 9.300 đ')).toBeTruthy()
    expect(screen.getByText(/Ước tính/)).toBeTruthy()
    expect(calls.every((url) => url.endsWith('/order-groups/g1/packing-plan/estimate'))).toBe(true)
  })

  it('đã có kế hoạch: dùng số của kế hoạch, không gọi ước tính', async () => {
    const calls = stubApi(() => ({ plan: { totals: { parcels: 1, packagingCostVnd: 5200, estimatedWeightG: 400 } } }))
    render(<GroupPackingEstimate groupId="g1" hasPlan vi />)
    expect(await screen.findByText('5.200 đ')).toBeTruthy()
    expect(screen.queryByText(/Ước tính/)).toBeNull()
    expect(calls.some((url) => url.includes('/estimate'))).toBe(false)
  })

  it('có SKU chưa đo: nói rõ chưa ước tính được; không có kiện nào thì không hiện gì', async () => {
    stubApi(() => ({ estimate: { parcelCount: 0, totalVnd: 0, parcels: [], notReady: ['A', 'B'], unplaced: [] } }))
    render(<GroupPackingEstimate groupId="g1" hasPlan={false} vi />)
    expect(await screen.findByText('Chưa ước tính được bao bì: 2 SKU chưa đo.')).toBeTruthy()
    expect(estimateSummary({ parcelCount: 0, totalVnd: 0, parcels: [], notReady: [], unplaced: [] }, true)).toBeNull()
  })
})

describe('AOFP-847 — chi phí bao bì là một tab của Vật liệu đóng gói', () => {
  const paths = (role: UserRole, features: Parameters<typeof buildNav>[1]): string[] => buildNav(role, features).flatMap((g) => g.items.map((i) => i.to))

  it('menu: có trang Vật liệu thì không còn mục Chi phí riêng; chỉ có quyền Chi phí thì vẫn có mục để vào', () => {
    expect(paths(UserRole.ADMIN, null)).not.toContain('/app/packaging-costs')
    expect(paths(UserRole.STORE_OWNER, ['packaging_materials', 'packaging_costs'])).not.toContain('/app/packaging-costs')
    expect(paths(UserRole.STORE_OWNER, ['packaging_materials', 'packaging_costs'])).toContain('/app/packaging-materials')
    expect(paths(UserRole.STORE_OWNER, ['packaging_costs'])).toContain('/app/packaging-costs')
  })

  it('đường dẫn cũ /app/packaging-costs chuyển sang tab chi phí của trang Vật liệu (Admin)', async () => {
    writeSession({ accessToken: 't', refreshToken: 'r', role: UserRole.ADMIN, mustChangePassword: false })
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }))))
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false, media: query, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    }))
    const Where = () => {
      const location = useLocation()
      return <p>{`${location.pathname}${location.search}`}</p>
    }
    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={['/app/packaging-costs']}>
          <AuthProvider>
            <PortalProvider>
              <Routes>
                <Route path="/app/packaging-costs" element={<PackagingCostsPage />} />
                <Route path="*" element={<Where />} />
              </Routes>
            </PortalProvider>
          </AuthProvider>
        </MemoryRouter>
      </ThemeProvider>,
    )
    expect(await screen.findByText('/app/admin/packaging-materials?tab=costs')).toBeTruthy()
  })
})

