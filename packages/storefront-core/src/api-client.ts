import type { AdminCategory, AdminExpressOrder, DeliveryOptionView, AdminProduct, Category, Customer, SaveAdminCategory, Product, SaveAdminProduct, SkuOptions, StorefrontOrder, StorefrontOrderDetail, StorefrontReturn, StorefrontReturnDetail, StorefrontReturnType } from './types'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000'
// Mỗi website (AURELLE, Chợ Phiên…) gửi mã shop của mình; thiếu thì backend coi là AURELLE.
const STORE_HEADER: Record<string, string> = process.env.NEXT_PUBLIC_STORE_CODE ? { 'x-store-code': process.env.NEXT_PUBLIC_STORE_CODE } : {}

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) { super(message) }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { ...STORE_HEADER, ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...(init?.headers ?? {}) },
    credentials: 'include',
    cache: 'no-store',
  })
  if (!response.ok) {
    const error = await response.json().catch(() => null) as { message?: string | string[] } | null
    throw new ApiError(Array.isArray(error?.message) ? error.message.join('; ') : error?.message ?? 'Yêu cầu không thành công', response.status)
  }
  return response.json() as Promise<T>
}

export async function getProducts(): Promise<Product[]> {
  return request<Product[]>('/storefront/products')
}

export async function getProduct(slug: string): Promise<Product | null> {
  try { return await request<Product>(`/storefront/products/${encodeURIComponent(slug)}`) }
  catch (error) { if (error instanceof ApiError && error.status === 404) return null; throw error }
}

export function getCategories() { return request<Category[]>('/storefront/categories') }
export function loginAdmin(input: { email: string; password: string }) {
  return request<{ email: string }>('/storefront/admin/auth/login', { method: 'POST', body: JSON.stringify(input) })
}
export function getCurrentAdmin() { return request<{ email: string }>('/storefront/admin/auth/me') }
export function logoutAdmin() { return request<{ message: string }>('/storefront/admin/auth/logout', { method: 'POST' }) }
export function getAdminProducts() { return request<AdminProduct[]>('/storefront/admin/products') }
/** 22/10/2026 — danh mục cấp 2 + màu OptiPack để ghép SKU theo quy tắc. */
export function getAdminSkuOptions() { return request<SkuOptions>('/storefront/admin/products/sku-options') }
export function getAdminProduct(id: string) { return request<AdminProduct>(`/storefront/admin/products/${encodeURIComponent(id)}`) }
export function saveAdminProduct(input: SaveAdminProduct, id?: string) {
  return request<AdminProduct>(`/storefront/admin/products${id ? `/${encodeURIComponent(id)}` : ''}`, {
    method: id ? 'PATCH' : 'POST', body: JSON.stringify(input),
  })
}
/** 22/10/2026 — danh mục website (Admin), kèm danh mục OptiPack đã nối + số sản phẩm. */
export function getAdminCategories() { return request<AdminCategory[]>('/storefront/admin/categories') }
export function saveAdminCategory(input: SaveAdminCategory, id?: string) {
  return request<AdminCategory>(`/storefront/admin/categories${id ? `/${encodeURIComponent(id)}` : ''}`, {
    method: id ? 'PATCH' : 'POST', body: JSON.stringify(input),
  })
}
/** Ẩn danh mục (không xoá cứng). 409 khi còn sản phẩm đang bán. */
export function hideAdminCategory(id: string) {
  return request<{ message: string }>(`/storefront/admin/categories/${encodeURIComponent(id)}`, { method: 'DELETE' })
}
export function deleteAdminProduct(id: string) {
  return request<{ message: string }>(`/storefront/admin/products/${encodeURIComponent(id)}`, { method: 'DELETE' })
}
/** Thu ảnh sản phẩm về ≤ 1600 px trước khi gửi. PNG/WebP giữ nền trong suốt. Không thu được thì gửi file gốc. */
async function shrinkImage(file: File): Promise<File> {
  if (file.size <= 400 * 1024) return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp', 0.85))
    // API so kiểu khai báo với nội dung: dùng đúng kiểu trình duyệt xuất ra (Safari không xuất WebP).
    return blob && blob.size < file.size ? new File([blob], file.name, { type: blob.type }) : file
  } catch {
    return file
  }
}

export async function uploadAdminImage(file: File) {
  const form = new FormData()
  form.append('file', await shrinkImage(file))
  const result = await request<{ url: string }>('/storefront/admin/images', { method: 'POST', body: form })
  // Lưu đường dẫn tương đối: DB dùng chung giữa máy dev và production, link tuyệt đối localhost sẽ hỏng trên web thật.
  // next.config.ts chuyển /storefront/images/* sang API.
  return result.url
}

export async function registerCustomer(input: { name: string; email: string; password: string; phone?: string }) {
  return request<{ customer: Customer }>('/customer-auth/register', { method: 'POST', body: JSON.stringify(input) })
}

export async function loginCustomer(input: { email: string; password: string }) {
  return request<{ customer: Customer }>('/customer-auth/login', { method: 'POST', body: JSON.stringify(input) })
}

export async function getCurrentCustomer() {
  return request<{ customer: Customer }>('/customer-auth/me')
}

/** 21/12/2026 — khách đã đăng nhập chưa (đọc bản lưu trên máy, không có thì hỏi server). Dùng để chặn Thêm vào giỏ / Đặt hàng. */
/** `verify` = luôn hỏi server (trang Thanh toán), bỏ qua bản lưu — phiên hết hạn thì xoá bản lưu cũ. */
export async function isCustomerSignedIn(verify = false): Promise<boolean> {
  if (!verify && typeof window !== 'undefined' && localStorage.getItem('kaira-customer')) return true
  try {
    const result = await getCurrentCustomer()
    localStorage.setItem('kaira-customer', JSON.stringify(result.customer))
    window.dispatchEvent(new Event('kaira-auth-changed'))
    return true
  } catch {
    if (typeof window !== 'undefined' && localStorage.getItem('kaira-customer')) {
      localStorage.removeItem('kaira-customer')
      window.dispatchEvent(new Event('kaira-auth-changed'))
    }
    return false
  }
}

/** 21/12/2026 — số thứ tự đơn kế tiếp của web (điền sẵn SĐT / số nhà demo ở trang Thanh toán). */
export function getNextOrderSequence() {
  return request<{ sequence: number }>('/storefront/orders/next-sequence')
}

export async function logoutCustomer() {
  return request<{ message: string }>('/customer-auth/logout', { method: 'POST' })
}

/** 16/12/2026 — quên mật khẩu: luôn trả cùng một câu dù email có đăng ký hay không. */
export function forgotCustomerPassword(email: string) {
  return request<{ message: string }>('/customer-auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) })
}

/** 16/12/2026 — đặt lại mật khẩu bằng token trong email (link hạn 30 phút, dùng 1 lần). */
export function resetCustomerPassword(token: string, newPassword: string) {
  return request<{ message: string }>('/customer-auth/reset-password', { method: 'POST', body: JSON.stringify({ token, new_password: newPassword }) })
}

/** 16/12/2026 — đổi mật khẩu khi đang đăng nhập; mọi phiên khác bị đăng xuất, phiên này vẫn giữ. */
export function changeCustomerPassword(currentPassword: string, newPassword: string) {
  return request<{ message: string }>('/customer-auth/change-password', { method: 'POST', body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }) })
}

export async function checkout(input: { items: { variant_id: string; quantity: number }[]; shippingAddress: Record<string, string>; paymentMethod: 'cod'; customerNote?: string; clientOrderId?: string; deliveryOption?: 'standard' | 'express'; quotedShippingFee?: number }) {
  return request<StorefrontOrder>('/storefront/orders/checkout', { method: 'POST', body: JSON.stringify({ items: input.items, shipping_address: input.shippingAddress, payment_method: input.paymentMethod, customer_note: input.customerNote, client_order_id: input.clientOrderId, delivery_option: input.deliveryOption, quoted_shipping_fee: input.quotedShippingFee }) })
}

/**
 * 29/10/2026 — cách giao + phí cho địa chỉ (tên tỉnh, tên phường) và tạm tính. 01/12/2026: thêm số nhà — phí hỏa tốc Ahamove theo quãng đường.
 * 25/12/2026: thêm món trong giỏ — GHN tính phí theo cân nặng, kích thước.
 */
export function getDeliveryOptions(input: { province?: string; ward?: string; street?: string; subtotal: number; items?: { variantId: string; quantity: number }[] }) {
  const query = new URLSearchParams({ subtotal: String(input.subtotal) })
  if (input.province) query.set('province', input.province)
  if (input.ward) query.set('ward', input.ward)
  if (input.street) query.set('street', input.street)
  if (input.items?.length) query.set('items', input.items.map((item) => `${item.variantId}:${String(item.quantity)}`).join(','))
  return request<{ options: DeliveryOptionView[] }>(`/storefront/delivery-options?${query.toString()}`)
}

/** Admin: % lời chung để gợi ý giá bán (null = chưa đặt). */
export function getAdminSalePrice() { return request<{ markupPercent: number | null }>('/storefront/admin/sale-price') }
export function saveAdminSalePrice(markupPercent: number | null) {
  return request<{ markupPercent: number | null }>('/storefront/admin/sale-price', { method: 'PUT', body: JSON.stringify({ markupPercent }) })
}

/** 29/10/2026 — Admin: phường giao hỏa tốc + đơn hỏa tốc. */
export function getAdminExpressWards() { return request<{ wards: string[]; isDefault: boolean }>('/storefront/admin/express/wards') }
export function saveAdminExpressWards(wards: string[]) {
  return request<{ wards: string[]; isDefault: boolean }>('/storefront/admin/express/wards', { method: 'PUT', body: JSON.stringify({ wards }) })
}
export function resetAdminExpressWards() { return request<{ wards: string[]; isDefault: boolean }>('/storefront/admin/express/wards', { method: 'DELETE' }) }
export function getAdminExpressOrders(days = 7) { return request<AdminExpressOrder[]>(`/storefront/admin/express/orders?days=${String(days)}`) }

export async function getOrders() {
  return request<StorefrontOrder[]>('/storefront/orders')
}

export async function getOrder(id: string) {
  return request<StorefrontOrderDetail>(`/storefront/orders/${encodeURIComponent(id)}`)
}

/** 27/11/2026 — đồng ý nhận phần có sẵn khi kho giao thiếu. */
export async function acceptShortShipment(id: string) {
  return request<StorefrontOrder>(`/storefront/orders/${encodeURIComponent(id)}/short-ship/accept`, { method: 'POST' })
}

/** Trả lời về phần hàng bị hãng làm mất: resend = gửi lại, decline = không nhận nữa. */
export async function answerLostParcel(id: string, lossId: string, decision: 'resend' | 'decline') {
  return request<StorefrontOrder>(`/storefront/orders/${encodeURIComponent(id)}/lost-parcels/${encodeURIComponent(lossId)}`, { method: 'POST', body: JSON.stringify({ decision }) })
}

export async function cancelOrder(id: string, reason?: string) {
  return request<StorefrontOrder>(`/storefront/orders/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: JSON.stringify({ reason: reason?.trim() || undefined }) })
}

export async function createReturn(orderId: string, input: { type: StorefrontReturnType; items: { sku: string; quantity: number; reason_code: string }[]; customerNote?: string }) {
  return request<StorefrontReturn>(`/storefront/orders/${encodeURIComponent(orderId)}/returns`, { method: 'POST', body: JSON.stringify({ type: input.type, items: input.items, customer_note: input.customerNote?.trim() || undefined }) })
}

/** Khách tự hủy yêu cầu trả hàng khi cửa hàng chưa xử lý. */
export async function cancelReturn(id: string) {
  return request<StorefrontReturn>(`/storefront/returns/${encodeURIComponent(id)}/cancel`, { method: 'POST' })
}

export async function getReturns() {
  return request<StorefrontReturn[]>('/storefront/returns')
}

export async function getReturn(id: string) {
  return request<StorefrontReturnDetail>(`/storefront/returns/${encodeURIComponent(id)}`)
}

export async function getCart() {
  return request<{ items: import('./types').CartItem[] }>('/storefront/cart')
}

export async function syncCart(items: { variant_id: string; quantity: number }[]) {
  return request<{ items: import('./types').CartItem[] }>('/storefront/cart/sync', { method: 'POST', body: JSON.stringify({ items }) })
}

export async function addCartItem(variant_id: string, quantity: number) {
  return request<{ items: import('./types').CartItem[] }>('/storefront/cart/items', { method: 'POST', body: JSON.stringify({ variant_id, quantity }) })
}

export async function updateCartItem(variant_id: string, quantity: number) {
  return request<{ items: import('./types').CartItem[] }>(`/storefront/cart/items/${encodeURIComponent(variant_id)}`, { method: 'PATCH', body: JSON.stringify({ variant_id, quantity }) })
}

export async function removeCartItem(variant_id: string) {
  return request<{ items: import('./types').CartItem[] }>(`/storefront/cart/items/${encodeURIComponent(variant_id)}`, { method: 'DELETE' })
}

export async function clearCart() {
  return request<{ items: import('./types').CartItem[] }>('/storefront/cart', { method: 'DELETE' })
}
