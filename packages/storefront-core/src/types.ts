export type ProductVariant = {
  id: string
  productId: string
  sku: string
  variantName: string
  color?: string | null
  size?: string | null
  imageUrl?: string | null
  price: number
  compareAtPrice?: number | null
  weightKg?: number | null
  /** 22/10/2026 — kích thước kiện (chỉ trả cho Admin). */
  lengthCm?: number | null
  widthCm?: number | null
  heightCm?: number | null
  availableQuantity: number
  isDefault: boolean
}

export type SizeChartRow = {
  size: string
  bust_cm?: number | null
  waist_cm?: number | null
  hip_cm?: number | null
  length_cm?: number | null
}

export type SizeChartType = 'apparel' | 'shoes'

export type Product = {
  id: string
  name: string
  slug: string
  description: string
  categoryId?: string | null
  categoryName?: string | null
  thumbnailUrl: string
  galleryImages: string[]
  sizeChart: SizeChartRow[]
  sizeChartType?: SizeChartType
  sizeGuideNote?: string
  status: 'draft' | 'active' | 'hidden'
  isFeatured: boolean
  variants: ProductVariant[]
}

export type CartItem = {
  variant: ProductVariant
  product: Pick<Product, 'id' | 'name' | 'slug' | 'thumbnailUrl'>
  quantity: number
}

export type Category = { id: string; name: string; slug: string }

/** 22/10/2026 — danh mục website trên trang Admin (`/storefront/admin/categories`). */
export type AdminCategory = Category & {
  description: string
  parentId: string | null
  sortOrder: number
  isActive: boolean
  /** Danh mục cấp 2 OptiPack đã nối (phần đầu SKU của sản phẩm trong danh mục). */
  skuCategoryCode: string | null
  productCount: number
}

export type SaveAdminCategory = {
  name: string
  description?: string
  parentId?: string | null
  sortOrder?: number
  isActive?: boolean
  skuCategoryCode?: string | null
}

export type AdminProduct = Omit<Product, 'variants'> & {
  /** 22/10/2026 — phần đầu SKU theo quy tắc OptiPack (null = sản phẩm cũ). */
  skuCategoryCode?: string | null
  skuModelNo?: number | null
  // stockSource 'optipack' (21/10/2026) = tồn do kho OptiPack đẩy sang, Admin chỉ xem.
  // colorCode (22/10/2026) = mã màu OptiPack của biến thể theo quy tắc; null = biến thể cũ.
  variants: (ProductVariant & { quantityOnHand: number; reservedQuantity: number; stockSource?: 'storefront' | 'optipack'; stockSyncedAt?: string | null; colorCode?: string | null
    /** Giá nhập lô mới nhất bên kho (null = chưa có), % lời riêng của SKU (null = theo % chung), giá bán gợi ý. */
    importCostVnd: number | null; importCostEstimated: boolean; markupPercent?: number | null; suggestedPrice: number | null })[]
}

/** 22/10/2026 — danh mục cấp 2 + màu của OptiPack để ghép SKU (`GET /storefront/admin/products/sku-options`). */
export type SkuOptions = {
  rule: string
  categories: { code: string; name: string; parentCode: string | null; sizes: string[] }[]
  colors: { code: string; name: string; hex: string | null }[]
}

export type SaveAdminProduct = Pick<Product, 'name' | 'description' | 'thumbnailUrl' | 'galleryImages' | 'status' | 'isFeatured'> & {
  categoryId: string | null
  /** 22/10/2026 — bắt buộc khi có biến thể mới (SKU theo quy tắc OptiPack). */
  skuCategoryCode?: string
  skuModelNo?: number
  variants: {
    id?: string; color: string; size: string; colorCode?: string; price: number; quantityOnHand: number
    /** % lời riêng của SKU; null = theo % chung, bỏ trống = giữ nguyên. */
    markupPercent?: number | null
    /** 22/10/2026 — kích thước kiện; null = xoá, bỏ trống = giữ nguyên. */
    weightKg?: number | null; lengthCm?: number | null; widthCm?: number | null; heightCm?: number | null
  }[]
}

export type Customer = {
  id: string
  name: string
  email: string
  phone?: string
}

export type StorefrontOrder = {
  id: string
  orderNumber: string
  status: string
  paymentStatus: string
  fulfillmentStatus: string
  totalAmount: number
  subtotal?: number
  discountAmount?: number
  shippingFee?: number
  currency: string
  createdAt: string
  publicOrderId: number | null
  /** Yêu cầu trả hàng chưa xử lý xong của đơn (null nếu không có). */
  activeReturn?: { id: string; status: string; statusLabel: string } | null
  /** 23/12/2026 — đã trả hết hàng của đơn (yêu cầu trả đã xong). */
  fullyReturned?: boolean
  /** 23/12/2026 — khách còn tự hủy được không; true ở cờ sau = kho đã lấy hàng nên khóa. */
  canCancel?: boolean
  cancelLockedByPicking?: boolean
  /** 22/10/2026 — ai hủy đơn: khách tự hủy hay người bán hủy (hết hàng...). */
  cancelSource?: 'customer' | 'seller' | null
  cancelReason?: string | null
  /** 22/10/2026 — tiền giảm trừ vì kho giao thiếu. */
  shortRefundAmount?: number
  /** 22/10/2026 — tổng tiền đã hoàn (trả hàng / hủy). */
  refundedAmount?: number
  /** 27/11/2026 — kho đề nghị giao thiếu, chờ khách đồng ý / hủy tới deadlineAt (pending). */
  shortShipConfirmation?: { status: 'pending' | 'accepted' | 'auto_accepted'; deadlineAt: string | null; decidedAt: string | null } | null
  /** 27/11/2026 — SKU tạm hết, shop đang bổ sung (tự mất khi đơn đóng gói). */
  backorder?: { items: { sku: string; missing_quantity: number }[]; since: string } | null
  /** Phần hàng hãng làm mất và lựa chọn của khách. */
  lostParcels?: { id: string; items: { sku: string; quantity: number }[]; inStock: boolean; state: 'waiting' | 'resend' | 'decline'; reportedAt: string }[]
  /** Khách chỉ nhận được một phần đơn: vì sao phần còn lại không tới. */
  partialDeliveryReason?: string | null
  /** Đơn đi chung kiện với đơn khác của cùng người nhận: số tiền shipper thu một lần (null = không thu / chưa rõ / hàng nằm ở nhiều kiện). */
  sharedDelivery?: { orders: { number: string; shop: string }[]; collectAmount: number | null } | null
  /** 31/12/2026 — lần giao trước chưa tới, shop giao lại: lần thứ mấy, phí khách trả thêm, shipper thu bao nhiêu (null = chưa rõ). */
  redelivery?: { tripNo: number; extraFee: number; collectAmount: number | null } | null
  /** 23/10/2026 — chặng giao chi tiết (processing, in_transit, out_for_delivery...), null với đơn cũ. */
  trackingStage?: string | null
  /** 23/10/2026 — nhãn trạng thái DUY NHẤT (dùng chung danh sách + chi tiết đơn). */
  displayStatus?: OrderDisplayStatus
  /** 29/10/2026 — cách giao khách chọn. */
  deliveryOption?: 'standard' | 'express'
  /** 29/10/2026 — hỏa tốc: giờ hẹn giao (giờ đặt + 3 giờ). */
  promisedDeliveryAt?: string | null
  /** 29/10/2026 — hỏa tốc trễ hẹn (chưa giao mà quá giờ, hoặc giao sau giờ hẹn). */
  isLate?: boolean
}

/** 29/10/2026 — GET /storefront/delivery-options */
export type DeliveryOptionView = {
  code: 'standard' | 'express'
  label: string
  feeVnd: number
  listFeeVnd: number
  /** false = hãng chưa báo giá được, đang dùng mức dự phòng. */
  quotedByCarrier?: boolean
  available: boolean
  unavailableReason: 'missing_address' | 'outside_area' | 'outside_hours' | null
  unavailableText: string | null
  promise: string
  promisedDeliveryAt: string | null
}

/** 29/10/2026 — Admin: đơn hỏa tốc gần đây. */
export type AdminExpressOrder = {
  id: string
  orderNumber: string
  publicOrderId: number | null
  recipientName: string
  phone: string
  ward: string
  placedAt: string | null
  promisedDeliveryAt: string | null
  status: string
  fulfillmentStatus: string
  trackingStage: string | null
  deliveredAt: string | null
  shipperName: string | null
  shipperPhone: string | null
  isLate: boolean
}

export type OrderDisplayStatus = {
  label: string
  tone: 'info' | 'success' | 'warning' | 'danger'
  /** true = đơn đã xong (giao xong / hủy / hoàn xong) — ngừng tự tải lại. */
  isFinal: boolean
}

export type OrderProgressStep = {
  key: 'placed' | 'processing' | 'packed' | 'shipped' | 'in_transit' | 'out_for_delivery' | 'delivered'
  label: string
  state: 'done' | 'current' | 'upcoming' | 'problem' | 'skipped'
  at: string | null
}

export type OrderProgress = {
  steps: OrderProgressStep[]
  branch: { key: 'canceled' | 'failed_delivery' | 'shipped_back' | 'returned'; label: string; reason: string | null; at: string | null } | null
  hint: string
  displayStatus: OrderDisplayStatus
}

export type StorefrontOrderItem = {
  product_id: string
  variant_id: string
  sku_snapshot: string
  product_name_snapshot: string
  variant_snapshot: string
  image_snapshot?: string | null
  unit_price: number
  quantity: number
  discount_amount?: number
  line_total: number
  /** 22/10/2026 — số đơn vị kho báo giao thiếu (không tính tiền). */
  short_quantity?: number
}

export type StorefrontOrderEvent = {
  status: string
  label: string
  reason: string | null
  occurredAt: string
  source: 'partner' | 'customer' | 'system'
}

export type StorefrontOrderDetail = StorefrontOrder & {
  trackingCode?: string | null
  tripCode?: string | null
  /** 21/10/2026 — tên hãng vận chuyển (GHN...), null khi chưa giao cho hãng */
  carrier?: string | null
  /** 29/10/2026 — hỏa tốc: người của shop đi giao. */
  shipperName?: string | null
  shipperPhone?: string | null
  events?: StorefrontOrderEvent[]
  /** 23/10/2026 — thanh tiến trình 7 bước (BE dựng sẵn). */
  progress?: OrderProgress
  paymentMethod?: 'cod' | 'bank_transfer' | null
  shippingAddress?: {
    recipient_name: string
    phone: string
    province: string
    district?: string
    ward: string
    address_line: string
  }
  items: StorefrontOrderItem[]
}

export type StorefrontReturnType = 'return_refund' | 'refund_only' | 'exchange'

export type StorefrontReturnStatus = 'requested' | 'approved' | 'rejected' | 'received' | 'closed' | 'canceled'

export type StorefrontReturnItem = {
  sku: string
  quantity: number
  reasonCode: string
  reasonLabel: string
  /** 23/12/2026 — lấy từ đơn gốc; BE cũ không trả. */
  name?: string | null
  variant?: string | null
  image?: string | null
  amount?: number | null
  /** Số lượng được hoàn tiền theo kết quả kiểm; null = chưa kiểm hoặc hoàn đủ. */
  refundedQuantity?: number | null
}

export type StorefrontReturn = {
  id: string
  orderId: string
  orderNumber: string
  type: StorefrontReturnType
  status: StorefrontReturnStatus
  statusLabel: string
  items: StorefrontReturnItem[]
  exchangeItems: { sku: string; quantity: number }[]
  /** 22/10/2026 — hàng đổi đang được giao tới khách (null = cửa hàng chưa gửi hàng đổi). */
  exchangeShipment: {
    status: 'packed' | 'shipped' | 'delivered' | 'failed_delivery'
    statusLabel: string
    carrier: string | null
    trackingCode: string | null
    updatedAt: string | null
  } | null
  customerNote: string
  rmaCode: string | null
  decisionNote: string | null
  /** 22/10/2026 — số tiền hoàn khi yêu cầu hoàn tất (null = chưa hoàn tất). */
  refundAmount?: number | null
  /** 23/12/2026 — số tiền dự kiến hoàn khi yêu cầu đang xử lý (không gồm phí vận chuyển). */
  expectedRefundAmount?: number | null
  refundedAt?: string | null
  createdAt: string
  updatedAt: string
}

export type StorefrontReturnDetail = StorefrontReturn & {
  events: { label: string; reason: string | null; occurredAt: string; source: 'partner' | 'customer' | 'system'; trackingCode?: string | null }[]
}
