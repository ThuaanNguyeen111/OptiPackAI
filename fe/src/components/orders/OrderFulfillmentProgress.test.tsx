import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HistoryItem } from '../../api/history.api'
import { OrderFulfillmentProgress } from './OrderFulfillmentProgress'

const auth = vi.hoisted(() => ({ role: 4 }))
vi.mock('../../context/use-portal', () => ({ usePortal: () => ({ locale: 'vi' }) }))
vi.mock('../../context/use-auth', () => ({ useAuth: () => ({ session: { role: auth.role } }) }))

function Where() {
  const location = useLocation()
  return <p data-testid="where">{location.pathname + location.search}</p>
}

const photo = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/hong.jpg'
const item = (over: Partial<HistoryItem>): HistoryItem => ({
  id: 'x',
  occurredAt: '2026-12-09T08:00:00.000Z',
  category: 'orders',
  categoryLabel: 'Đơn',
  action: 'order_group.status_changed',
  summary: '',
  actor: null,
  orderGroupId: 'g1',
  entity: null,
  skus: [],
  quantity: null,
  fromStatus: null,
  toStatus: null,
  ...over,
})

let override: HistoryItem[] | null = null
vi.mock('../../api/history.api', () => ({
  getOrderGroupTimeline: () =>
    Promise.resolve({
      orderGroupId: 'g1',
      items: override ?? [
        item({ id: 'a', occurredAt: '2026-12-09T07:00:00.000Z', toStatus: 'picking' }),
        item({
          id: 'b',
          occurredAt: '2026-12-09T08:00:00.000Z',
          action: 'order_group.damage_reported',
          summary: 'Báo hỏng AO-M ×1 (còn trên kệ) — Kho A (Rách)',
          actor: { id: 'u', name: 'Kho A', role: null },
          photoUrls: [photo],
        }),
      ],
    }),
}))

afterEach(() => {
  cleanup()
  auth.role = 4
  override = null
})

describe('OrderFulfillmentProgress', () => {
  it('báo hỏng hiện thẳng ở bước đang lấy hàng, kèm ảnh báo lỗi', async () => {
    render(
      <MemoryRouter>
        <OrderFulfillmentProgress groupId="g1" receivedAt="2026-12-09T06:00:00.000Z" />
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByText('Sự cố ở bước này')).toBeTruthy())
    expect(screen.getByText(/AO-M ×1 \(còn trên kệ\)/)).toBeTruthy()
    expect(screen.getByRole('img', { name: /Ảnh báo lỗi 1/ })).toBeTruthy()
  })

  it('hiện từng bước: bước đã làm + một bước đang chờ, ẩn các bước chưa tới', async () => {
    render(
      <MemoryRouter>
        <OrderFulfillmentProgress groupId="g1" receivedAt="2026-12-09T06:00:00.000Z" />
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByText('Hoàn thành lấy hàng')).toBeTruthy())
    expect(screen.getByText('Đang chờ')).toBeTruthy()
    expect(screen.queryByText('Có kế hoạch đóng gói')).toBeNull()
    expect(screen.queryByText('Chưa đến bước này')).toBeNull()
  })

  it('đơn đã hủy: dừng ở bước đã làm, không còn "đang chờ", kết thúc bằng mốc Đơn đã hủy', async () => {
    render(
      <MemoryRouter>
        <OrderFulfillmentProgress groupId="g1" receivedAt="2026-12-09T06:00:00.000Z" canceled canceledBySeller />
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByText('Đơn đã hủy')).toBeTruthy())
    expect(screen.getByText(/Người bán hủy trong OptiPack/)).toBeTruthy()
    expect(screen.queryByText('Hoàn thành lấy hàng')).toBeNull()
    expect(screen.queryByText('Đang chờ')).toBeNull()
  })

  it('hỏa tốc: hiện nhãn + giờ hẹn; Ahamove hủy (không có tài xế) thì bước bàn giao quay về đang chờ', async () => {
    override = [
      item({ id: 'p', occurredAt: '2026-12-09T07:00:00.000Z', toStatus: 'picking' }),
      item({ id: 'k', occurredAt: '2026-12-09T07:10:00.000Z', toStatus: 'picked' }),
      item({ id: 'pl', occurredAt: '2026-12-09T07:11:00.000Z', action: 'packing.plan_generated' }),
      item({ id: 'ap', occurredAt: '2026-12-09T07:12:00.000Z', action: 'packing.plan_approved' }),
      item({ id: 'ps', occurredAt: '2026-12-09T07:13:00.000Z', action: 'packing.started' }),
      item({ id: 'pk', occurredAt: '2026-12-09T07:20:00.000Z', action: 'packing.packed' }),
      item({ id: 's', occurredAt: '2026-12-09T07:30:00.000Z', fromStatus: 'packed', toStatus: 'shipped' }),
      item({ id: 'c', occurredAt: '2026-12-09T07:45:00.000Z', category: 'shipping', action: 'shipment.carrier_cancelled', toStatus: 'cancelled', details: { carrier: 'Ahamove' } }),
      item({ id: 'b', occurredAt: '2026-12-09T07:45:00.000Z', fromStatus: 'shipped', toStatus: 'packed' }),
    ]
    render(
      <MemoryRouter>
        <OrderFulfillmentProgress groupId="g1" receivedAt="2026-12-09T06:00:00.000Z" express promisedDeliveryAt="2026-12-09T09:00:00.000Z" />
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByText('Bàn giao vận chuyển')).toBeTruthy())
    expect(screen.getByText('Giao hỏa tốc')).toBeTruthy()
    expect(screen.getByText(/Hẹn giao khách trước/)).toBeTruthy()
    expect(screen.getByText('Đang chờ')).toBeTruthy()
    expect(screen.queryByText('Giao thành công')).toBeNull()
  })

  it('Admin bấm khối sự cố: sang trang quản lý sự cố, mở đúng sự cố của nhóm', async () => {
    render(
      <MemoryRouter initialEntries={['/order']}>
        <Routes>
          <Route path="/order" element={<OrderFulfillmentProgress groupId="g1" receivedAt="2026-12-09T06:00:00.000Z" />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('link', { name: /Xem chi tiết sự cố/ }))
    expect(screen.getByTestId('where').textContent).toBe('/app/admin/incidents?group=g1')
  })

  it('vai trò khác Admin: chỉ xem khối sự cố, không bấm sang được', async () => {
    auth.role = 1
    render(
      <MemoryRouter>
        <OrderFulfillmentProgress groupId="g1" receivedAt="2026-12-09T06:00:00.000Z" />
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByText('Sự cố ở bước này')).toBeTruthy())
    expect(screen.queryByRole('link', { name: /Xem chi tiết sự cố/ })).toBeNull()
  })
})
