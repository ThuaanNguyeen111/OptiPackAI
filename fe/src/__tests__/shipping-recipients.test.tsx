import { describe, expect, it } from 'vitest'
import { agreedValue, type RecipientPreview } from '@optipack/ops-core/shipping-recipients'

const row = (phone: string | null, street: string) => ({ phone, street }) as RecipientPreview

describe('địa chỉ gửi kèm khi tạo vận đơn (áp cho mọi kiện)', () => {
  it('mọi người nhận giống nhau thì điền, khác nhau thì để máy chủ lấy theo từng đơn', () => {
    const rows = [row('0901', '12 Lê Lợi'), row('0902', '12 Lê Lợi ')]
    expect(agreedValue(rows, (r) => r.phone)).toBe('')
    expect(agreedValue(rows, (r) => r.street)).toBe('12 Lê Lợi')
  })

  it('một người không có số điện thoại thì không mượn số của người khác', () => {
    expect(agreedValue([row('0901', 'a'), row(null, 'a')], (r) => r.phone)).toBe('')
    expect(agreedValue([], (r) => r.phone)).toBe('')
  })
})
