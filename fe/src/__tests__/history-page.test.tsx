import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HistoryItem } from '../api/history.api'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { historyDayRange, historySentence, moneyChange, vnDayOf } from '../lib/history-view'
import { HistoryPage } from '../pages/HistoryPage'
import { UserRole } from '../types/auth'

const row = {
  id: 'act:1', occurredAt: '2026-12-24T18:30:00Z', category: 'returns', categoryLabel: 'Trả / hoàn hàng', action: 'return.shipping_fee_updated',
  summary: 'Phiếu trả RMA-1: cập nhật phí ship chuyến về (chưa nhập → 32.000 ₫)', actor: { id: 'u1', name: 'Lan', role: null },
  orderGroupId: '66b0c0c0c0c0c0c0c0c0c0c0', orderGroupCode: 'NG-261217-283340', entity: null, skus: ['AO-1'], quantity: null, fromStatus: null, toStatus: null,
  details: { fromVnd: null, toVnd: 32000 }, photoUrls: ['https://res.cloudinary.com/x/image/upload/a.jpg'],
  returnInfo: { rmaCode: 'RMA-1', type: 'return_refund', typeLabel: 'Trả hàng', platform: 'aurelle', orderCodes: ['KA-1'], items: [{ sku: 'AO-1', name: 'Áo thun', variation: 'Đen', quantity: 1, reasonLabel: 'Không vừa size' }], inspection: null, boxState: null },
}

function renderPage() {
  writeSession({ accessToken: 't', refreshToken: 'r', role: UserRole.STORE_OWNER, mustChangePassword: false })
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    calls.push(String(url))
    const body = String(url).includes('/history') ? { items: [row], total: 1, page: 1, limit: 20, categories: [{ code: 'returns', label: 'Trả / hoàn hàng' }] } : { users: [] }
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }))
  }))
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  }))
  render(<ThemeProvider><MemoryRouter><AuthProvider><PortalProvider><HistoryPage /></PortalProvider></AuthProvider></MemoryRouter></ThemeProvider>)
  return calls
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('Lịch sử thao tác', () => {
  it('lọc ngày 25/12 là từ 0 giờ ngày 25 tới 0 giờ ngày 26, giờ Việt Nam', () => {
    expect(historyDayRange('2026-12-25', '2026-12-25')).toEqual({ from: '2026-12-24T17:00:00.000Z', to: '2026-12-25T17:00:00.000Z' })
    expect(vnDayOf('2026-12-24T18:30:00Z')).toBe('2026-12-25')
  })

  it('dòng sửa tiền: null là "chưa nhập", không phải 0 ₫; câu chính không lặp số', () => {
    const item = row as unknown as HistoryItem
    expect(moneyChange(item, true)?.from).toBe('chưa nhập')
    expect(moneyChange(item, true)?.to).toMatch(/32\.000/)
    expect(historySentence(item, true)).toBe('Phiếu trả RMA-1: cập nhật phí ship chuyến về')
  })

  it('một ô tìm gửi q, không còn gửi sku và order_code', async () => {
    const calls = renderPage()
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Mã đơn, mã nhóm, mã phiếu hoặc SKU' }), { target: { value: ' KA-1 ' } })
    await waitFor(() => expect(calls.some((url) => url.includes('q=KA-1'))).toBe(true), { timeout: 2000 })
    expect(calls.some((url) => /[?&](sku|order_code)=/.test(url))).toBe(false)
  })

  it('mở dòng phiếu trả: hiện hàng, lý do, ảnh và mã nhóm; bấm mã nhóm sang Dòng thời gian', async () => {
    const calls = renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /cập nhật phí ship chuyến về/ }))
    const drawer = await screen.findByRole('dialog')
    expect(within(drawer).getByText('Không vừa size')).toBeTruthy()
    expect(within(drawer).getByText('chưa nhập')).toBeTruthy()
    expect(within(drawer).getByRole('img')).toBeTruthy()
    fireEvent.click(within(drawer).getByRole('link', { name: /NG-261217-283340/ }))
    await waitFor(() => expect(calls.some((url) => url.includes('/timeline'))).toBe(true))
    expect(await screen.findByText('NG-261217-283340')).toBeTruthy()
  })
})
