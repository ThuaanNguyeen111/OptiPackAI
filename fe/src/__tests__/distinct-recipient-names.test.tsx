import { describe, expect, it } from 'vitest'
import { distinctRecipientNames } from '../lib/consolidation-display'

describe('distinctRecipientNames', () => {
  it('nhóm khác tên trả đủ tên, tên của dòng đang xem đứng đầu', () => {
    const members = [{ recipientName: 'Hoàng Việt Minh' }, { recipientName: 'Hoàng Việt Long' }]
    expect(distinctRecipientNames(members, members[1])).toEqual(['Hoàng Việt Long', 'Hoàng Việt Minh'])
  })

  it('cùng tên khác dấu / chữ hoa coi là một tên', () => {
    const members = [{ recipientName: 'Nguyễn Văn Đậu' }, { recipientName: ' nguyen  van dau ' }]
    expect(distinctRecipientNames(members)).toEqual(['Nguyễn Văn Đậu'])
  })

  it('tên bị sàn che không tính là tên khác', () => {
    const members = [{ recipientName: 'Ngọc' }, { recipientName: 'N**c' }]
    expect(distinctRecipientNames(members)).toEqual(['Ngọc'])
  })
})
