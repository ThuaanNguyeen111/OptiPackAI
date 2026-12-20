import { cleanup, fireEvent, render as rtlRender, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GroupOpsPanel } from '../pages/order-groups/GroupOpsPanel'
import { UserRole } from '../types/auth'
import type { OrderGroup } from '../types/order-groups'

vi.mock('../context/use-auth', () => ({
  useAuth: () => ({ session: { role: UserRole.ADMIN }, features: [] }),
}))

const render = (ui: ReactElement) => rtlRender(<MemoryRouter>{ui}</MemoryRouter>)

vi.mock('../api/order-groups.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/order-groups.api')>()),
  splitOrderFromGroup: vi.fn(),
}))

afterEach(() => {
  cleanup()
})

const detail = {
  id: 'aaaaaaaaaaaaaaaaaaaa0001',
  platform: 'aurelle',
  shopId: 'shop',
  fulfillmentStatus: 'picking',
  version: 1,
  linkedGroupCount: 0,
  manualLink: null,
  orders: [],
} as unknown as OrderGroup

describe('GroupOpsPanel — tách đơn', () => {
  it('một ô Lý do tách cho cả nhóm, không lặp trên từng đơn', () => {
    const withOrders = {
      ...detail,
      orders: [
        {
          id: 'ord-1',
          platform: 'aurelle',
          platformOrderId: 'A-1',
          status: 'processing',
          recipientName: 'An',
          recipientPhone: '090',
          recipientCity: 'HN',
          items: [{ sku: 'SKU-A', quantity: 1 }],
        },
        {
          id: 'ord-2',
          platform: 'aurelle',
          platformOrderId: 'A-2',
          status: 'processing',
          recipientName: 'An',
          recipientPhone: '090',
          recipientCity: 'HN',
          items: [{ sku: 'SKU-B', quantity: 1 }],
        },
      ],
    } as unknown as OrderGroup
    render(
      <GroupOpsPanel
        detail={withOrders}
        vi
        canRegroup
        onChanged={() => Promise.resolve()}
      />,
    )
    expect(screen.getAllByLabelText('Lý do tách')).toHaveLength(1)
    // 20/12 (AOFP-661): mỗi thẻ đơn có nút "Tách đơn này" chỉ để chọn sẵn đơn
    // vào ô "Đơn cần tách" — lý do vẫn nhập một lần ở ô chung bên dưới.
    const splitButtons = screen.getAllByRole('button', { name: 'Tách đơn này' })
    expect(splitButtons).toHaveLength(2)
    fireEvent.click(splitButtons[1] as HTMLElement)
    expect(screen.getByText('Đơn 2 · An')).toBeTruthy()
    expect(screen.getAllByLabelText('Lý do tách')).toHaveLength(1)
    expect((screen.getByRole('button', { name: 'Tách khỏi nhóm này' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('không còn Đi cùng, Gộp nhóm, Giữ chỗ tồn', () => {
    const withOrders = {
      ...detail,
      orders: [
        {
          id: 'ord-1',
          platform: 'aurelle',
          platformOrderId: 'A-1',
          status: 'processing',
          recipientName: 'An',
          recipientPhone: '090',
          recipientCity: 'HN',
          items: [{ sku: 'SKU-A', quantity: 1 }],
        },
      ],
    } as unknown as OrderGroup
    render(
      <GroupOpsPanel
        detail={withOrders}
        vi
        canRegroup
        onChanged={() => Promise.resolve()}
      />,
    )
    expect(screen.queryByText('Đi cùng')).toBeNull()
    expect(screen.queryByText('Gộp nhóm')).toBeNull()
    expect(screen.queryByText('Giữ chỗ tồn')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Nhả giữ chỗ' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Liên kết' })).toBeNull()
  })
})
