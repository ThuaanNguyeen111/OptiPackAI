import { describe, expect, it } from 'vitest'
import { getShippingFee, FREE_SHIPPING_THRESHOLD, STANDARD_SHIPPING_FEE, EXPRESS_SHIPPING_FEE } from './order-pricing'
import { formatThousands, formatVnd, maxDiscountPercent, normalizeText, priceRange, totalAvailable } from './product-pricing'
import { demoCheckoutPrefill } from './demo-checkout'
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

describe('21/12/2026 — giá dấu phẩy + điền sẵn demo', () => {
  it('giá hiện 80,000₫', () => {
    expect(formatVnd(80000)).toBe('80,000₫')
    expect(formatThousands(1250000)).toBe('1,250,000')
  })
  it('đơn thứ N: SĐT + (N − 1), số nhà 47/(10 + N), tên bắt đầu bằng Thuận', () => {
    expect(demoCheckoutPrefill(1, () => 0)).toEqual({ recipientName: 'Thuận Minh', phone: '0377111111', street: '47/11 Nguyễn Văn Đậu Phường Bình Lợi Trung Quận Bình Thạnh' })
    const second = demoCheckoutPrefill(2, () => 0.99)
    expect(second.phone).toBe('0377111112')
    expect(second.street.startsWith('47/12 ')).toBe(true)
    expect(second.recipientName.startsWith('Thuận ')).toBe(true)
  })
})
