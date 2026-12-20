// 20/12/2026 — màn kho: dòng tồn đã có mã OptiPack thì mã OptiPack là mã chính, mã sàn là mã phụ.
import { describe, expect, it } from 'vitest'
import { stockSkuLabel } from '../lib/stock-sku-label'

describe('stockSkuLabel', () => {
  it('đã có mã OptiPack: mã OptiPack là mã chính, mã sàn (có thể đã cũ) là mã phụ', () => {
    expect(stockSkuLabel({ masterSku: 'SHORT-017-XANHDUONG-L', sellerSku: 'SHORT-012-XANHDUONG-L' })).toEqual({
      primary: 'SHORT-017-XANHDUONG-L',
      secondary: 'SHORT-012-XANHDUONG-L',
    })
  })

  it('mã sàn trùng mã OptiPack: không lặp lại mã phụ', () => {
    expect(stockSkuLabel({ masterSku: 'AO-M', sellerSku: 'AO-M' })).toEqual({ primary: 'AO-M', secondary: null })
  })

  it('chưa nối mã OptiPack: dùng mã sàn', () => {
    expect(stockSkuLabel({ masterSku: null, sellerSku: 'ABC-1' })).toEqual({ primary: 'ABC-1', secondary: null })
    expect(stockSkuLabel({ masterSku: '  ', sellerSku: 'ABC-1' })).toEqual({ primary: 'ABC-1', secondary: null })
  })
})
