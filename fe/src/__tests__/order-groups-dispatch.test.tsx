import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GroupSummaryCards } from '../pages/order-groups/GroupSummaryCards'
import { buildSummaryCards, NO_FILTER } from '../pages/order-groups/group-summary'
import { nextStepFor, stageOfStatus } from '../pages/order-groups/group-stages'
import { GroupOpsPanel } from '../pages/order-groups/GroupOpsPanel'
import { UserRole } from '../types/auth'
import type { OrderGroup } from '../types/order-groups'

const queue = {
  expressDueSoon: 1,
  expressOverdue: 2,
  partialNeedsReview: 3,
  stockShortageGroups: 0,
} as never
const incidents = { count: 4, openMissing: 1, openDamaged: 3, openDamagedGroupIds: [] }

vi.mock('../api/dashboard.api', () => ({
  getDashboardSummary: () => Promise.resolve({ actionQueue: queue }),
}))
vi.mock('../api/order-groups.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/order-groups.api')>()),
  getIncidentSummary: () => Promise.resolve(incidents),
}))
vi.mock('../context/use-auth', () => ({
  useAuth: () => ({ session: { role: UserRole.STORE_OWNER }, features: ['orders'] }),
}))

afterEach(cleanup)

describe('thẻ tóm tắt', () => {
  it('dựng 4 thẻ, hỏa tốc cộng đã trễ với sắp trễ và lọc quá hạn khi có đơn đã trễ', () => {
    const cards = buildSummaryCards(queue, incidents, true, '/app/admin/incidents')
    expect(cards.map((c) => c.key)).toEqual(['review', 'shortage', 'express', 'incidents'])
    const express = cards.find((c) => c.key === 'express')
    expect(express?.value).toBe(3)
    expect(express?.hint).toBe('2 đã trễ · 1 sắp trễ')
    expect(express?.filter).toMatchObject({ express: true, overdue: true })
    expect(cards.find((c) => c.key === 'incidents')?.to).toBe('/app/admin/incidents')
  })

  it('không có API tổng quan thì chỉ còn thẻ sự cố', () => {
    expect(buildSummaryCards(null, incidents, true, null).map((c) => c.key)).toEqual(['incidents'])
  })

  it('bấm thẻ áp bộ lọc; thẻ số 0 không bấm được; ẩn hẳn khi không có quyền', async () => {
    const onApply = vi.fn()
    const { rerender } = render(
      <MemoryRouter>
        <GroupSummaryCards enabled vi filter={NO_FILTER} onApply={onApply} reloadKey={0} incidentsPath={null} />
      </MemoryRouter>,
    )
    const review = await screen.findByRole('button', { name: /Lấy thiếu · chờ duyệt/ })
    fireEvent.click(review)
    expect(onApply).toHaveBeenCalledWith({ ...NO_FILTER, status: 'partial_needs_review' })
    expect((screen.getByRole('button', { name: /Kho không đủ hàng/ }) as HTMLButtonElement).disabled).toBe(true)
    rerender(
      <MemoryRouter>
        <GroupSummaryCards enabled={false} vi filter={NO_FILTER} onApply={onApply} reloadKey={0} incidentsPath={null} />
      </MemoryRouter>,
    )
    expect(screen.queryByRole('group', { name: 'Việc cần chú ý' })).toBeNull()
  })
})

describe('chặng và bước tiếp theo', () => {
  it('12 trạng thái nằm đúng 5 chặng', () => {
    expect(stageOfStatus('partial_needs_review')?.id).toBe('pick')
    expect(stageOfStatus('packed')?.id).toBe('pack')
    expect(stageOfStatus('canceled')?.id).toBe('closed')
    expect(stageOfStatus('lạ')).toBeNull()
  })

  it('bước tiếp theo đổi theo trạng thái và theo vai trò', () => {
    expect(nextStepFor('picking', 'g1', false)?.path).toBe('/app/warehouse?groupId=g1')
    expect(nextStepFor('approved_for_packing', 'g1', false)?.path).toBe('/app/packing?group=g1')
    expect(nextStepFor('shipped', 'g1', false)?.path).toBe('/app/shipping?groupId=g1')
    expect(nextStepFor('returning', 'g1', true)?.path).toBe('/app/admin/returns?groupId=g1')
    expect(nextStepFor('returning', 'g1', false)?.path).toBe('/app/returns?groupId=g1')
    expect(nextStepFor('canceled', 'g1', false)).toBeNull()
  })
})

describe('danh sách đơn và món trong nhóm', () => {
  const detail = {
    id: 'g1',
    fulfillmentStatus: 'picking',
    version: 1,
    linkedGroupCount: 0,
    manualLink: null,
    orders: [
      {
        id: 'o1',
        platform: 'aurelle',
        platformOrderId: '720000052',
        status: 'processing',
        recipientName: 'An',
        recipientPhone: '090',
        recipientCity: 'HN',
        items: [{ sku: 'AO-1', name: 'Áo thun', variation: 'Trắng, M', quantity: 2, status: 'processing' }],
      },
      {
        id: 'o2',
        platform: 'aurelle',
        platformOrderId: '720000053',
        status: 'canceled',
        recipientName: 'An',
        recipientPhone: '090',
        recipientCity: 'HN',
        items: [{ sku: 'QUAN-1', name: 'Quần', variation: null, quantity: 1, status: 'canceled' }],
      },
    ],
  } as unknown as OrderGroup

  it('hiện mã đơn sàn, tên, phân loại, số lượng; đơn hủy mờ đi; có link Mở đơn', () => {
    render(
      <MemoryRouter>
        <GroupOpsPanel detail={detail} vi canRegroup={false} onChanged={() => Promise.resolve()} />
      </MemoryRouter>,
    )
    expect(screen.getByText('720000052')).toBeTruthy()
    expect(screen.getByText(/Áo thun/)).toBeTruthy()
    expect(screen.getByText('(Trắng, M)')).toBeTruthy()
    expect(screen.getByText('×2')).toBeTruthy()
    const cancelledRow = screen.getByText('720000053').closest('li')
    expect(cancelledRow?.className).toContain('opacity-60')
    expect(screen.getAllByRole('link', { name: /Mở đơn/ })).toHaveLength(2)
  })
})
