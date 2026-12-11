// AOFP-362 (issue #240, đợt 4) — nhả giữ chỗ phải qua hộp xác nhận của hệ thống.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GroupOpsPanel } from '../pages/order-groups/GroupOpsPanel'
import type { OrderGroup } from '../types/order-groups'

const release = vi.fn(() => Promise.resolve())
const split = vi.fn(() => Promise.resolve({ newGroup: { id: 'new', groupCode: 'NG-NEW' } }))

vi.mock('../api/order-groups.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/order-groups.api')>()),
  listLinkedOrderGroups: () => Promise.resolve([]),
  listStockReservation: () => Promise.resolve([]),
  listOrderGroups: () => Promise.resolve([]),
  releaseStockReservation: () => release(),
  splitOrderFromGroup: (...args: unknown[]) => split(...args),
}))

afterEach(() => {
  cleanup()
  release.mockClear()
  split.mockClear()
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

function show(onChanged: () => Promise<void>) {
  render(
    <GroupOpsPanel
      detail={detail}
      vi
      canLink={false}
      canRegroup={false}
      canSeeStock
      canRecheck={false}
      canRelease
      onChanged={onChanged}
    />,
  )
}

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
        canLink={false}
        canRegroup
        canSeeStock={false}
        canRecheck={false}
        canRelease={false}
        onChanged={() => Promise.resolve()}
      />,
    )
    expect(screen.getAllByLabelText('Lý do tách')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Tách đơn này' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Tách khỏi nhóm này' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('GroupOpsPanel — nhả giữ chỗ', () => {
  it('bấm Giữ lại thì không gọi API', async () => {
    show(() => Promise.resolve())
    fireEvent.click(screen.getByRole('button', { name: 'Nhả giữ chỗ' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Hủy' }).at(-1) as HTMLElement)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(release).not.toHaveBeenCalled()
  })

  it('xác nhận thì gọi API một lần rồi tải lại', async () => {
    const onChanged = vi.fn(() => Promise.resolve())
    show(onChanged)
    fireEvent.click(screen.getByRole('button', { name: 'Nhả giữ chỗ' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Nhả giữ chỗ' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
    expect(release).toHaveBeenCalledTimes(1)
  })
})
