import { describe, expect, it } from 'vitest'
import {
  preferredBinIdForSku,
  preferredReturnedPackaging,
} from '../lib/return-inspect-defaults'

describe('preferredBinIdForSku', () => {
  it('chọn ô đang chứa đúng SKU, ưu tiên tồn nhiều hơn', () => {
    expect(
      preferredBinIdForSku('AOPOLO-010-DEN-L', [
        { sellerSku: 'other', binLocationId: 'bin-x', quantityOnHand: 9 },
        { sellerSku: 'aopolo-010-den-l', binLocationId: 'bin-low', quantityOnHand: 1 },
        { sellerSku: 'AOPOLO-010-DEN-L', binLocationId: 'bin-home', quantityOnHand: 4 },
      ]),
    ).toBe('bin-home')
  })

  it('SKU chưa gán ô thì để trống', () => {
    expect(preferredBinIdForSku('AO-M', [{ sellerSku: 'AO-L', binLocationId: 'bin-1' }])).toBe('')
  })
})

describe('preferredReturnedPackaging', () => {
  it('điền thùng đã dùng lúc đóng, đếm số kiện', () => {
    expect(
      preferredReturnedPackaging([
        { box: { code: 'CTN-009', kind: 'box' } },
        { box: { code: 'ctn-009', kind: 'box' } },
      ]),
    ).toEqual({ materialCode: 'CTN-009', quantity: 2 })
  })

  it('ưu tiên thùng hơn túi niêm phong', () => {
    expect(
      preferredReturnedPackaging([
        { box: { code: 'MLR-01', kind: 'mailer' } },
        { box: { code: 'CTN-011', kind: 'box' } },
      ]),
    ).toEqual({ materialCode: 'CTN-011', quantity: 1 })
  })

  it('không có kiện thì không bịa mã', () => {
    expect(preferredReturnedPackaging([])).toBeNull()
    expect(preferredReturnedPackaging(null)).toBeNull()
  })
})
