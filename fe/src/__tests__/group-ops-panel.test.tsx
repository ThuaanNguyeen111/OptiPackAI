import { cleanup, fireEvent, render as rtlRender, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { splitOrderFromGroup } from '../api/order-groups.api'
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
  it('ô Lý do tách chỉ mở trong đơn vừa bấm', () => {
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
    // Mỗi đơn có nút "Tách đơn này"; ô lý do chỉ mở trong đúng đơn vừa bấm, con trỏ vào luôn ô đó.
    expect(screen.queryByLabelText('Lý do tách')).toBeNull()
    const splitButtons = screen.getAllByRole('button', { name: 'Tách đơn này' })
    expect(splitButtons).toHaveLength(2)
    fireEvent.click(splitButtons[1] as HTMLElement)
    const input = screen.getByLabelText('Lý do tách')
    expect(document.activeElement).toBe(input)
    expect(input.closest('li')?.textContent).toContain('A-2')
    expect(splitButtons.map((button) => button.getAttribute('aria-expanded'))).toEqual(['false', 'true'])
    expect((screen.getByRole('button', { name: 'Tách khỏi nhóm này' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Không tách nữa' }))
    expect(screen.queryByLabelText('Lý do tách')).toBeNull()
    expect(document.activeElement).toBe(splitButtons[1])
  })

  it('tách gửi đúng đơn và lý do, xong thì đóng khung và báo nhóm mới', async () => {
    vi.mocked(splitOrderFromGroup).mockResolvedValue({ newGroup: { id: 'g2', groupCode: 'NG-2' } } as never)
    const onChanged = vi.fn(() => Promise.resolve())
    const orders = ['ord-1', 'ord-2'].map((id) => ({ id, platform: 'aurelle', platformOrderId: id, status: 'pending', items: [] }))
    render(<GroupOpsPanel detail={{ ...detail, orders } as unknown as OrderGroup} vi canRegroup onChanged={onChanged} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Tách đơn này' })[1] as HTMLElement)
    fireEvent.change(screen.getByLabelText('Lý do tách'), { target: { value: 'Khách đổi địa chỉ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Tách khỏi nhóm này' }))
    expect(await screen.findByText(/Đã tách, nhóm mới/)).toBeTruthy()
    expect(splitOrderFromGroup).toHaveBeenCalledWith(detail.id, 'ord-2', { expected_version: 1, note: 'Khách đổi địa chỉ' })
    expect(onChanged).toHaveBeenCalledTimes(1)
    expect(screen.queryByLabelText('Lý do tách')).toBeNull()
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
