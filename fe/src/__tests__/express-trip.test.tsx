import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ExpressTripDialog } from '../components/shipping/ExpressTripDialog'
import { ExpressTripPanel } from '../components/shipping/ExpressTripPanel'
import type { OrderGroup } from '../types/order-groups'
import type { Shipment } from '../types/shipments'

const group = (id: string, name: string) => ({ id, groupCode: `NG-${id}`, recipientNames: [name], requiresExpressCarrier: true, deliveryDeadline: '2026-12-29T05:00:00.000Z' }) as unknown as OrderGroup
const groups = [group('a', 'Khách A'), group('b', 'Khách B')]
let extra: number
let calls: { path: string; method: string; body: unknown }[]

beforeEach(() => {
  extra = 8
  calls = []
  vi.stubGlobal('fetch', vi.fn((input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://localhost')
    const path = url.pathname.replace(/^\/api/, '')
    const body = init?.body ? (JSON.parse(String(init.body)) as { order_group_ids?: string[] }) : null
    calls.push({ path: `${path}${url.search}`, method: init?.method ?? 'GET', body })
    if (path === '/shipments/express-trip/quote') {
      const far = extra > 10
      return Promise.resolve(Response.json({
        ok: !far, totalMinutes: 20 + extra, totalCostVnd: 60_000, limits: { maxExtraMinutes: 10, maxStops: 5 },
        stops: (body?.order_group_ids ?? []).map((id, i) => ({
          orderGroupId: id, groupCode: `NG-${id}`, parcelCount: 1, arriveAt: '2026-12-29T03:00:00.000Z', deadline: '2026-12-29T05:00:00.000Z',
          extraMinutes: i === 0 ? null : extra, problems: i > 0 && far ? ['too_far'] : [],
        })),
      }))
    }
    if (path === '/shipments/express-trip') return Promise.resolve(Response.json({ tripCode: 'TRIP-1', shipments: [] }))
    if (path === '/shipments') {
      return Promise.resolve(Response.json({ total: 2, page: 1, limit: 20, items: [
        { id: 's2', shipmentCode: 'SHP-2', orderGroupId: 'b', status: 'delivery_failed', recipientName: 'Khách B', tripCode: 'TRIP-1', version: 1, carrierParcels: [{ parcelNo: 1, carrierOrderCode: '26ABC-2' }] },
        { id: 's1', shipmentCode: 'SHP-1', orderGroupId: 'a', status: 'delivered', recipientName: 'Khách A', tripCode: 'TRIP-1', version: 1, carrierParcels: [{ parcelNo: 1, carrierOrderCode: '26ABC-1' }] },
      ] }))
    }
    return Promise.resolve(Response.json({}))
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const book = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
const tick = (code: string) => fireEvent.click(screen.getByRole('checkbox', { name: `Đưa ${code} vào chuyến` }))

it('tích theo thứ tự giao, đổi thứ tự thì hỏi giá lại, tạo chuyến gửi đúng thứ tự', async () => {
  const onCreated = vi.fn()
  render(<ExpressTripDialog groups={groups} vi isAdmin={false} onCreated={onCreated} onClose={() => {}} />)
  expect(book('Gọi tài xế').disabled).toBe(true)
  tick('NG-b')
  tick('NG-a')
  await waitFor(() => expect(book('Gọi tài xế cho 2 khách').disabled).toBe(false), { timeout: 3000 })
  expect(screen.getByText(/· thêm 8 phút/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Giao NG-a sớm hơn' }))
  // Chưa có số cho thứ tự mới thì chưa cho gọi tài xế.
  expect(book('Gọi tài xế cho 2 khách').disabled).toBe(true)
  await waitFor(() => expect(book('Gọi tài xế cho 2 khách').disabled).toBe(false), { timeout: 3000 })
  fireEvent.click(book('Gọi tài xế cho 2 khách'))
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith('TRIP-1', ['a', 'b']))
  expect(calls.map((c) => [c.path, c.body])).toEqual([
    ['/shipments/express-trip/quote', { order_group_ids: ['b', 'a'] }],
    ['/shipments/express-trip/quote', { order_group_ids: ['a', 'b'] }],
    ['/shipments/express-trip', { order_group_ids: ['a', 'b'] }],
  ])
  expect(screen.queryByRole('button', { name: 'Đổi' })).toBeNull()
})

it('khách xa quá: nói rõ lý do và không cho gọi tài xế; Admin đổi giới hạn thì tính lại', async () => {
  extra = 14
  render(<ExpressTripDialog groups={groups} vi isAdmin onCreated={() => {}} onClose={() => {}} />)
  tick('NG-a')
  tick('NG-b')
  await waitFor(() => expect(screen.getByText('Xa quá: chuyến dài thêm 14 phút (tối đa 10)')).toBeTruthy(), { timeout: 3000 })
  expect(book('Gọi tài xế cho 2 khách').disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Đổi' }))
  fireEvent.change(screen.getByLabelText('Phút đi thêm (1–60)'), { target: { value: '15' } })
  fireEvent.click(screen.getByRole('button', { name: 'Lưu giới hạn' }))
  await waitFor(() => expect(calls.filter((c) => c.path.endsWith('/quote'))).toHaveLength(2), { timeout: 3000 })
  expect(calls.find((c) => c.method === 'PUT')).toMatchObject({ path: '/shipping/express-trip-limits', body: { max_extra_minutes: 15, max_stops: 5 } })
})

it('vận đơn trong chuyến: liệt kê khách theo thứ tự giao, bấm mở vận đơn của khách kia', async () => {
  const onOpen = vi.fn()
  const shipment = { id: 's1', orderGroupId: 'a', status: 'delivered', tripCode: 'TRIP-1', version: 1 } as unknown as Shipment
  await act(async () => {
    render(<ExpressTripPanel shipment={shipment} vi onOpen={onOpen} />)
    await Promise.resolve()
  })
  await waitFor(() => expect(screen.getAllByRole('listitem').map((li) => li.textContent?.slice(0, 9))).toEqual(['1.Khách A', '2.Khách B']))
  expect(calls[0]?.path).toContain('trip_code=TRIP-1')
  fireEvent.click(screen.getByRole('button', { name: 'Khách B' }))
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 's2' }))
})
