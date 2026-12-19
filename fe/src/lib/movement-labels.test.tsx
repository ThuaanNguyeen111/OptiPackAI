import { describe, expect, it } from 'vitest'
import { movementLabel } from './movement-labels'

describe('movementLabel', () => {
  it('mọi loại BE ghi vào sổ kho đều có tên dễ đọc, không lộ mã', () => {
    const types = [
      'assign_initial',
      'receive',
      'pick',
      'adjust',
      'transfer_out',
      'transfer_in',
      'return_restock',
      'pick_cancel',
      'pack_replace',
      'cancel_unpack',
      'cancel_return',
      'reject_return',
      'receipt_cancel',
      'sku_merge',
    ]
    for (const type of types) {
      expect(movementLabel(type, true)).not.toMatch(/_/)
      expect(movementLabel(type, false)).not.toMatch(/_/)
    }
    expect(movementLabel('cancel_return', true)).toBe('Đơn hủy, trả hàng về ô')
  })

  it('loại lạ không hiện mã kỹ thuật', () => {
    expect(movementLabel('future_type', true)).toBe('Thay đổi khác')
  })
})
