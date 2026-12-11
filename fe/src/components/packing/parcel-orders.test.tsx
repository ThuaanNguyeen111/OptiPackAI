import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { groupParcelItems } from '../../lib/parcel-item-lines'
import type { PackingPlan, PackingPlanParcel } from '../../types/packing-plan'
import { MailerNotice } from './MailerBadge'

const parcel = (kind: string, code: string, name: string) =>
  ({
    parcelNo: 1,
    status: 'pending',
    orderIds: ['o1', 'o2'],
    box: { kind, code, name },
    placements: [
      { itemKey: 'a', sku: 'AO', orderId: 'o1' },
      { itemKey: 'b', sku: 'QUAN', orderId: 'o2' },
    ],
  }) as unknown as PackingPlanParcel

it('mỗi khối món ghi sàn và người nhận, không in mã đơn sàn', () => {
  const orders = [
    { orderId: 'o1', platformOrderId: '111', recipientName: 'An' },
    { orderId: 'o2', platformOrderId: '222', recipientName: 'An' },
  ] as unknown as PackingPlan['orders']
  const blocks = groupParcelItems(parcel('mailer', 'M', 'Túi'), orders, (id) => (id === 'o1' ? 'lazada' : 'aurelle'))
  expect(blocks.map((b) => [b.heading, b.items[0].sku])).toEqual([
    ['Lazada · An', 'AO'],
    ['AURELLE · An', 'QUAN'],
  ])
})

it('báo khi kiện đóng bằng túi, không hiện gì với thùng', () => {
  const { rerender, container } = render(<MailerNotice vi parcels={[parcel('mailer', 'MAIL-M', 'Túi niêm phong M')]} />)
  expect(screen.getByRole('status').textContent).toContain('Kiện 1: Túi niêm phong M (MAIL-M)')
  rerender(<MailerNotice vi parcels={[parcel('box', 'CTN-001', 'Thùng')]} />)
  expect(container.textContent).toBe('')
})
