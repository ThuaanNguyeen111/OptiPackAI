import type { Product } from './types'

/** Giá thấp nhất / cao nhất trong các biến thể có giá > 0 (giá lưu theo đồng). */
export function priceRange(product: Product): { min: number; max: number } {
  const prices = product.variants.map((v) => v.price).filter((p) => Number.isFinite(p) && p > 0)
  if (prices.length === 0) return { min: 0, max: 0 }
  return { min: Math.min(...prices), max: Math.max(...prices) }
}

export function totalAvailable(product: Product): number {
  return product.variants.reduce((sum, v) => sum + Math.max(0, v.availableQuantity || 0), 0)
}

/** Giảm giá lớn nhất (%) khi biến thể có giá gốc cao hơn giá bán. */
export function maxDiscountPercent(product: Product): number {
  let best = 0
  for (const v of product.variants) {
    if (v.compareAtPrice && v.compareAtPrice > v.price && v.price > 0) {
      best = Math.max(best, Math.round((1 - v.price / v.compareAtPrice) * 100))
    }
  }
  return best
}

/** 21/12/2026 (Thuận chốt) — giá hiện dấu phẩy ngăn hàng nghìn: 80000 → "80,000₫" trên cả AURELLE và Chợ Phiên. */
export function formatVnd(value: number): string {
  return `${formatThousands(value)}₫`
}

/** 21/12/2026 — số có dấu phẩy ngăn hàng nghìn, không ký hiệu tiền (ô nhập giá, tồn ở Admin). */
export function formatThousands(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

/**
 * Giá bán gợi ý ở trang quản trị: giá nhập × (1 + % lời), làm tròn lên 1.000đ.
 * Cùng công thức với `suggestedPrice` của máy chủ; tính lại ở đây để thấy ngay khi đang sửa %.
 */
export function suggestedPrice(importCostVnd: number | null, markupPercent: number | null): number | null {
  if (importCostVnd === null || markupPercent === null) return null
  return Math.ceil(Math.round(importCostVnd * (1000 + markupPercent * 10)) / 1000 / 1000) * 1000
}

/** Bỏ dấu + chữ thường để tìm "ao thun" vẫn ra "Áo thun". */
export function normalizeText(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim()
}
