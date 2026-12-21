// AOFP-696 — lấy hàng rút từ khu lưu trữ (web hay app) thì bảng Khu lưu trữ tự cập nhật.
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ReserveStockPanel } from '../components/warehouse/ReserveStockPanel'
import type { ReserveStockRow } from '../types/warehouse-admin'

const row = (quantityOnHand: number): ReserveStockRow => ({
  assignmentId: 'a1', binCode: 'R-01', masterSku: 'AO-SAN', sellerSku: 'AO-SAN-S',
  quantityOnHand, maxQuantity: 500, freeSpace: 500 - quantityOnHand, status: 'ok',
})
const list = vi.fn<(id: string) => Promise<ReserveStockRow[]>>()
let onGroup: (groupId: string) => void = () => {}
const stop = vi.fn()

vi.mock('../api/warehouse.api', () => ({ listReserveStock: (id: string) => list(id) }))
vi.mock('../lib/group-events', () => ({
  listenGroupEvents: (cb: (groupId: string) => void) => {
    onGroup = cb
    return stop
  },
}))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  list.mockReset()
})

it('nhóm đơn vừa đổi: tải lại ngầm, hiện số mới; lỗi lần tự tải giữ bảng cũ', async () => {
  vi.useFakeTimers()
  list.mockResolvedValueOnce([row(40)])
  render(<ReserveStockPanel vi warehouseId="w1" />)
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(screen.getByText('40')).toBeTruthy()

  list.mockResolvedValueOnce([row(37)])
  onGroup('g1')
  onGroup('g2')
  await act(async () => { await vi.advanceTimersByTimeAsync(600) })
  expect(list).toHaveBeenCalledTimes(2)
  expect(screen.getByText('37')).toBeTruthy()

  list.mockRejectedValueOnce(new Error('mạng'))
  onGroup('g3')
  await act(async () => { await vi.advanceTimersByTimeAsync(600) })
  expect(screen.getByText('37')).toBeTruthy()

  cleanup()
  expect(stop).toHaveBeenCalled()
})
