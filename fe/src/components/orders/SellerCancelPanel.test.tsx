import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SellerCancelPanel } from './SellerCancelPanel'
import type { MarketplaceOrderDetail } from '../../types/marketplace-orders'
import { UserRole } from '../../types/auth'

const cancel = vi.fn<(id: string, reason: string) => Promise<void>>(() => Promise.resolve())
const cancelGroup = vi.fn<(id: string, ids: string[], reason: string) => Promise<void>>(() => Promise.resolve())
vi.mock('../../api/order-groups.api', () => ({
  sellerCancelOrder: (id: string, reason: string) => cancel(id, reason),
  sellerCancelGroup: (id: string, ids: string[], reason: string) => cancelGroup(id, ids, reason),
}))
vi.mock('../../context/use-auth', () => ({ useAuth: () => ({ session: { role: UserRole.STORE_OWNER } }) }))

const order = { id: 'o1', platformOrderId: '720000120', platform: 'aurelle', status: 'pending', origin: 'marketplace', sellerCanceled: false } as unknown as MarketplaceOrderDetail

afterEach(() => {
  cleanup()
  cancel.mockClear()
  cancelGroup.mockClear()
})

// AOFP-330 AC5 — hủy đơn phải qua hộp xác nhận; chưa có lý do thì nút đỏ bị khoá.
describe('SellerCancelPanel', () => {
  it('chưa chọn lý do → nút "Hủy và báo khách" bị khoá, không gọi API', () => {
    render(<SellerCancelPanel order={order} vi onDone={() => Promise.resolve()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Hủy đơn' }))
    expect(screen.getByText(/Không hoàn tác được\./)).toBeTruthy()
    const confirm = screen.getByRole('button', { name: 'Hủy và báo khách' })
    expect((confirm as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(confirm)
    expect(cancel).not.toHaveBeenCalled()
  })

  it('chọn lý do rồi xác nhận → gọi API với lý do', async () => {
    const onDone = vi.fn(() => Promise.resolve())
    render(<SellerCancelPanel order={order} vi onDone={onDone} />)
    fireEvent.click(screen.getByRole('button', { name: 'Hủy đơn' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sản phẩm đã hết hàng' }))
    fireEvent.click(screen.getByRole('button', { name: 'Hủy và báo khách' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(cancel).toHaveBeenCalledWith('o1', 'Sản phẩm đã hết hàng')
  })

  it('đơn trong nhóm gộp → nói rõ chỉ hủy đơn nào', () => {
    render(<SellerCancelPanel order={{ ...order, platform: 'chophien', isConsolidated: true }} vi onDone={() => Promise.resolve()} />)
    expect(screen.getByText(/chỉ hủy đơn Chợ Phiên #720000120, các đơn khác/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Hủy riêng đơn này' }))
    expect(screen.getByText('Hủy đơn Chợ Phiên #720000120 và báo khách?')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Hủy cả nhóm/ })).toBeNull()
  })

  it('hủy cả nhóm → gửi đúng các đơn còn hủy được, bỏ đơn đã hủy', async () => {
    const onDone = vi.fn(() => Promise.resolve())
    const grouped = { ...order, isConsolidated: true, consolidatedGroupId: 'g1', recipientName: 'An' }
    const groupOrders = [
      grouped,
      { ...grouped, id: 'o2', platform: 'chophien', platformOrderId: '720000130' },
      { ...grouped, id: 'o3', platformOrderId: '720000140', status: 'canceled' as const },
    ]
    render(<SellerCancelPanel order={grouped} groupOrders={groupOrders} vi onDone={onDone} />)
    fireEvent.click(screen.getByRole('button', { name: 'Hủy cả nhóm (2 đơn)' }))
    expect(screen.getByText('Chợ Phiên #720000130 · An')).toBeTruthy()
    expect(screen.queryByText(/720000140/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Sản phẩm đã hết hàng' }))
    fireEvent.click(screen.getByRole('button', { name: 'Hủy cả 2 đơn' }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(['o1', 'o2']))
    expect(cancelGroup).toHaveBeenCalledWith('g1', ['o1', 'o2'], 'Sản phẩm đã hết hàng')
    expect(cancel).not.toHaveBeenCalled()
  })
})
