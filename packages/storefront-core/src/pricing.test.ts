import { describe, expect, it } from 'vitest'
import { getShippingFee, FREE_SHIPPING_THRESHOLD, STANDARD_SHIPPING_FEE, EXPRESS_SHIPPING_FEE } from './order-pricing'
import { maxDiscountPercent, normalizeText, priceRange, totalAvailable } from './product-pricing'
import { getOrderStatusLabel } from './order-labels'
import type { Product, ProductVariant } from './types'

const variant = (v: Partial<ProductVariant>) => ({ price: 0, availableQuantity: 0, ...v }) as ProductVariant
const product = (variants: ProductVariant[]) => ({ variants }) as Product

describe('order-pricing', () => {
  it('miễn phí ship từ ngưỡng, còn lại theo cách giao', () => {
    expect(getShippingFee(FREE_SHIPPING_THRESHOLD, 'express')).toBe(0)
    expect(getShippingFee(FREE_SHIPPING_THRESHOLD - 1)).toBe(STANDARD_SHIPPING_FEE)
    expect(getShippingFee(1, 'express')).toBe(EXPRESS_SHIPPING_FEE)
  })
})

describe('product-pricing', () => {
  it('khoảng giá bỏ giá 0, tồn âm tính là 0', () => {
    const p = product([variant({ price: 0, availableQuantity: -2 }), variant({ price: 200, availableQuantity: 3 }), variant({ price: 100, availableQuantity: 1 })])
    expect(priceRange(p)).toEqual({ min: 100, max: 200 })
    expect(totalAvailable(p)).toBe(4)
    expect(priceRange(product([]))).toEqual({ min: 0, max: 0 })
  })

  it('giảm giá lớn nhất chỉ tính khi giá gốc cao hơn', () => {
    expect(maxDiscountPercent(product([variant({ price: 75, compareAtPrice: 100 }), variant({ price: 100, compareAtPrice: 90 })]))).toBe(25)
  })

  it('tìm không dấu', () => {
    expect(normalizeText('  Áo Đầm ')).toBe('ao dam')
  })
})

describe('order-labels', () => {
  it('phân biệt người bán hủy', () => {
    expect(getOrderStatusLabel('cancelled', 'seller')).toBe('Người bán đã hủy')
    expect(getOrderStatusLabel('cancelled')).toBe('Đã hủy')
    expect(getOrderStatusLabel('lạ')).toBe('lạ')
  })
})
