// AOFP-362 (issue #240, đợt 4) — nhả giữ chỗ phải qua hộp xác nhận của hệ thống.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GroupOpsPanel } from '../pages/order-groups/GroupOpsPanel'
import type { OrderGroup } from '../types/order-groups'

const release = vi.fn(() => Promise.resolve())

vi.mock('../api/order-groups.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/order-groups.api')>()),
  listLinkedOrderGroups: () => Promise.resolve([]),
  listStockReservation: () => Promise.resolve([]),
  listOrderGroups: () => Promise.resolve([]),
  releaseStockReservation: () => release(),
}))

afterEach(() => {
  cleanup()
  release.mockClear()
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
