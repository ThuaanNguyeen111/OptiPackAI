import { describe, expect, it } from 'vitest'
import { getShippingFee, STANDARD_SHIPPING_FEE, EXPRESS_SHIPPING_FEE } from './order-pricing'
import { formatThousands, formatVnd, maxDiscountPercent, normalizeText, priceRange, suggestedPrice, totalAvailable } from './product-pricing'
import { demoCheckoutPrefill } from './demo-checkout'
import { getOrderStatusLabel } from './order-labels'
import type { Product, ProductVariant } from './types'

const variant = (v: Partial<ProductVariant>) => ({ price: 0, availableQuantity: 0, ...v }) as ProductVariant
const product = (variants: ProductVariant[]) => ({ variants }) as Product

describe('order-pricing', () => {
  it('phí hiện tạm theo cách giao, không còn miễn ship', () => {
    expect(getShippingFee()).toBe(STANDARD_SHIPPING_FEE)
    expect(getShippingFee('express')).toBe(EXPRESS_SHIPPING_FEE)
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

  it('giá bán gợi ý: cùng kết quả với máy chủ', () => {
    expect([[200_000, 50], [200_000, 15], [90_500, 50], [180_000, 12.5]].map(([cost, percent]) => suggestedPrice(cost ?? null, percent ?? null))).toEqual([300_000, 230_000, 136_000, 203_000])
    expect(suggestedPrice(null, 50)).toBeNull()
    expect(suggestedPrice(200_000, null)).toBeNull()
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
  it('đơn thứ N: SĐT + (N − 1), số nhà 47/(10 + N), tên theo N — cùng N luôn ra cùng thông tin', () => {
    expect(demoCheckoutPrefill(1)).toEqual({ recipientName: 'Thuận Minh', phone: '0377111111', street: '47/11 Nguyễn Văn Đậu Phường Bình Lợi Trung Quận Bình Thạnh' })
    expect(demoCheckoutPrefill(2)).toEqual({ recipientName: 'Thuận Anh', phone: '0377111112', street: '47/12 Nguyễn Văn Đậu Phường Bình Lợi Trung Quận Bình Thạnh' })
    expect(demoCheckoutPrefill(3).recipientName).toBe('Thuận Khoa')
    expect(demoCheckoutPrefill(31).recipientName).toBe('Thuận Minh')
    expect(demoCheckoutPrefill(5)).toEqual(demoCheckoutPrefill(5))
  })
})
