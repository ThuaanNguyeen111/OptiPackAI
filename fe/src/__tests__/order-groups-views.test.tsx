import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../components/ui/Toast'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { OrderGroupsPage } from '../pages/OrderGroupsPage'
import { UserRole } from '../types/auth'
import type { ListOrderGroupsParams, OrderGroup } from '../types/order-groups'

const list = vi.fn<(params: ListOrderGroupsParams) => Promise<OrderGroup[]>>()

const detail = vi.fn<(id: string) => Promise<OrderGroup>>(() => new Promise(() => {}))

vi.mock('../api/order-groups.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/order-groups.api')>()),
  listOrderGroups: (params: ListOrderGroupsParams) => list(params),
  getOrderGroupById: (id: string) => detail(id),
}))
vi.mock('../hooks/useShortageCount', () => ({ useShortageCount: () => 2 }))
vi.mock('../pages/order-groups/GroupOpsPanel', () => ({ GroupOpsPanel: () => null }))

function group(id: string, over: Partial<OrderGroup> = {}): OrderGroup {
  return {
    id,
    platform: 'aurelle',
    shopId: 'shop',
    fulfillmentStatus: 'picking',
    orderPriority: 'normal',
    isOverdue: false,
    stockShortage: false,
    stockShortageItems: [],
    packagingDeadline: null,
    updatedAt: null,
    orderCount: 1,
    activeOrderCount: 1,
    canceledOrderCount: 0,
    recipientNames: [],
    recipientNamesDiffer: false,
    consolidation: null,
    hasMaskedRecipientName: false,
    orders: [],
    ...over,
  } as unknown as OrderGroup
}

const SHORT = group('aaaaaaaaaaaaaaaaaaaa0001', {
  groupCode: 'NG-261129-A2B3C4D5E6',
  stockShortage: true,
  stockShortageItems: [{ sku: 'SKU-THIEU', needed: 2, reserved: 0, shortage: 2 }],
})
// Vừa thiếu tồn vừa chờ duyệt: hai lần gọi đều trả về, chỉ được hiện một dòng.
const REVIEW = group('aaaaaaaaaaaaaaaaaaaa0002', { stockShortage: true, fulfillmentStatus: 'partial_needs_review' })
const EXPRESS = group('aaaaaaaaaaaaaaaaaaaa0003', { orderPriority: 'express' })

function show(search = '') {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[`/app/order-groups${search}`]}>
        <AuthProvider>
          <PortalProvider>
            <ToastProvider>
              <OrderGroupsPage />
            </ToastProvider>
          </PortalProvider>
        </AuthProvider>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

const rowCount = () => document.querySelectorAll('tbody tr').length

beforeEach(() => {
  writeSession({ accessToken: 'test', refreshToken: 'test', role: UserRole.ADMIN, mustChangePassword: false })
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  }))
  list.mockImplementation((params) => {
    if (params.order_priority === 'express') return Promise.resolve([EXPRESS])
    if (params.stock_shortage) return Promise.resolve([SHORT, REVIEW])
    if (params.fulfillment_status) return Promise.resolve([REVIEW])
    return Promise.resolve([SHORT, REVIEW, EXPRESS])
  })
})

afterEach(() => {
  cleanup()
  list.mockReset()
  vi.unstubAllGlobals()
  localStorage.clear()
})

// Bỏ lần gọi đếm số nhóm theo chặng (luôn kèm limit) để chỉ xét lần tải danh sách theo bộ lọc.
const calls = () => list.mock.calls.map(([params]) => params).filter((params) => params.limit === undefined)
// Radix chọn tab bằng mousedown, không phải click.
const openTab = (name: string | RegExp) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 })

describe('Trang Nhóm đơn gộp: tab trạng thái và bộ lọc', () => {
  it('mặc định xem tất cả: 5 chặng cộng Tất cả, lọc được Hỏa tốc', async () => {
    show()
    await waitFor(() => expect(rowCount()).toBe(3))
    expect(screen.getByRole('heading', { name: 'Nhóm đơn' })).toBeTruthy()
    expect(screen.getAllByRole('tab')).toHaveLength(6)
    expect(screen.getByRole('tab', { name: /^Tất cả/ }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('columnheader', { name: 'Ưu tiên' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Hỏa tốc' })).toBeTruthy()
    expect(list).toHaveBeenCalledWith({})
  })

  it('chọn dòng bằng bàn phím: Enter đổi nhóm đang xem', async () => {
    show()
    await waitFor(() => expect(rowCount()).toBe(3))
    const rows = [...document.querySelectorAll<HTMLTableRowElement>('tbody tr')]
    const target = rows.find((row) => row.getAttribute('aria-selected') !== 'true') as HTMLTableRowElement
    expect(target.tabIndex).toBe(0)
    fireEvent.keyDown(target, { key: 'Enter' })
    await waitFor(() => expect(target.getAttribute('aria-selected')).toBe('true'))
  })

  it('bấm chặng: hỏi BE từng trạng thái trong chặng; bấm nút con: chỉ một trạng thái', async () => {
    show()
    await waitFor(() => expect(rowCount()).toBe(3))
    openTab(/Đang lấy/)
    await waitFor(() => expect(calls()).toContainEqual({ fulfillment_status: 'partial_needs_review' }))
    expect(calls()).toContainEqual({ fulfillment_status: 'picking' })
    expect(calls()).toContainEqual({ fulfillment_status: 'picked' })
    expect(screen.getByRole('tab', { name: /Đang lấy/ }).getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: /^Chờ quyết định/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: /^Chờ quyết định/ }).getAttribute('aria-pressed')).toBe('true'))
  })

  it('địa chỉ ?status= cũ vẫn mở đúng chặng và đúng nút con', async () => {
    show('?status=picking')
    await waitFor(() => expect(calls()).toContainEqual({ fulfillment_status: 'picking' }))
    expect(screen.getByRole('tab', { name: /Đang lấy/ }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('button', { name: /^Đang lấy hàng/ }).getAttribute('aria-pressed')).toBe('true')
  })

  it('cột Người làm hiện người lấy và người đóng, chưa phân công thì ghi rõ', async () => {
    list.mockImplementation(() =>
      Promise.resolve([
        group('aaaaaaaaaaaaaaaaaaaa0010', { assignedStaffName: 'Nguyễn Kho', assignedPackerName: null }),
      ]),
    )
    show()
    await waitFor(() => expect(rowCount()).toBe(1))
    expect(screen.getByRole('columnheader', { name: 'Người làm' })).toBeTruthy()
    expect(screen.getByText('Nguyễn Kho')).toBeTruthy()
    expect(screen.getByText('Chưa phân công')).toBeTruthy()
    expect(screen.queryByRole('columnheader', { name: 'Kênh' })).toBeNull()
  })

  it('lọc Hỏa tốc kết hợp với tab trạng thái, có cột hạn đóng gói', async () => {
    show('?status=picking')
    await waitFor(() => expect(list).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: 'Hỏa tốc' }))
    await waitFor(() => expect(calls()).toContainEqual({ fulfillment_status: 'picking', order_priority: 'express' }))
    expect(await screen.findByRole('columnheader', { name: 'Hạn đóng gói' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Hỏa tốc' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('lọc Thiếu hàng: gộp thiếu tồn với chờ duyệt, không trùng', async () => {
    show('?shortage=1')
    await waitFor(() => expect(rowCount()).toBe(2))
    expect(screen.getByRole('button', { name: 'Thiếu hàng (2)' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('columnheader', { name: 'Đang thiếu' })).toBeTruthy()
    expect(screen.getByText('SKU-THIEU × 2')).toBeTruthy()
    expect(screen.getByText('NG-261129-A2B3C4D5E6')).toBeTruthy()
    expect(screen.queryByText(/aaaaaa0001/i)).toBeNull()
    expect(screen.getByText('Chờ duyệt lấy thiếu')).toBeTruthy()
    expect(list).toHaveBeenCalledWith({ stock_shortage: true })
    expect(list).toHaveBeenCalledWith({ fulfillment_status: 'partial_needs_review' })
  })

  it('Thiếu hàng trong một tab: một lần gọi, thêm điều kiện thiếu tồn', async () => {
    show('?status=picking&shortage=1')
    await waitFor(() => expect(list).toHaveBeenCalled())
    await waitFor(() => expect(calls()).toEqual([{ fulfillment_status: 'picking', stock_shortage: true }]))
  })

  it('Bỏ lọc: về xem tất cả; trạng thái lạ trên địa chỉ bị bỏ qua', async () => {
    show('?status=khong-co&express=1')
    await waitFor(() => expect(calls()).toContainEqual({ order_priority: 'express' }))
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ lọc' }))
    await waitFor(() => expect(calls()).toContainEqual({}))
    expect(screen.queryByRole('button', { name: 'Bỏ lọc' })).toBeNull()
  })

  it.each([
    ['overdue=1', { is_overdue: true }, 'Đã quá hạn'],
    ['due_soon=1', { is_due_soon: true }, 'Hỏa tốc sắp hạn'],
  ])('mở từ Tổng quan với %s: bỏ nhóm mẫu cho khớp số, bỏ lọc được', async (search, param, chip) => {
    show(`?express=1&${search}`)
    await waitFor(() => expect(calls()).toContainEqual({ order_priority: 'express', hide_demo: true, ...param }))
    fireEvent.click(screen.getByRole('button', { name: chip }))
    await waitFor(() => expect(calls().at(-1)).toEqual({ order_priority: 'express' }))
    expect(screen.queryByRole('button', { name: chip })).toBeNull()
  })

  it('mang theo sàn từ Tổng quan: hỏi đúng sàn, hiện sàn đang lọc, bỏ được', async () => {
    show('?status=picking&platform=tiki')
    await waitFor(() => expect(calls()).toEqual([{ fulfillment_status: 'picking', platform: 'tiki' }]))
    fireEvent.click(screen.getByRole('button', { name: 'Sàn Tiki' }))
    await waitFor(() => expect(calls().at(-1)).toEqual({ fulfillment_status: 'picking' }))
  })

  it('chỉ đếm quá hạn khi là hỏa tốc, chưa đóng xong và đã qua hạn đóng gói', async () => {
    const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()
    const express = (n: number, over: Partial<OrderGroup>) => group(`aaaaaaaaaaaaaaaaaaaa002${n}`, { orderPriority: 'express', isOverdue: true, ...over })
    list.mockResolvedValue([
      express(1, { packagingDeadline: at(-5) }),
      express(2, { packagingDeadline: at(-5), fulfillmentStatus: 'delivered' }),
      express(3, { packagingDeadline: at(30) }),
      group('aaaaaaaaaaaaaaaaaaaa0024', { packagingDeadline: at(-5), isOverdue: true }),
    ])
    show()
    expect(await screen.findByText('1 quá hạn')).toBeTruthy()
  })
})

it('mở từ trang khác bằng ?group= thì chọn đúng nhóm, kể cả khi không có trong danh sách', async () => {
  list.mockResolvedValue([EXPRESS])
  show('?group=nhom-ngoai-danh-sach')
  await waitFor(() => expect(rowCount()).toBe(1))
  await waitFor(() => expect(detail).toHaveBeenLastCalledWith('nhom-ngoai-danh-sach'))
})
