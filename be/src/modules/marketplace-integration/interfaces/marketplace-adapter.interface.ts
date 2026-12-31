import { MarketplacePlatform } from '../enums/platform.enum';
import type {
  LazadaGetOrdersFilter,
  LazadaOrderItemRaw,
  LazadaOrderRaw,
  LazadaProductRaw,
} from '../adapters/lazada-protocol.client';

/**
 * ===================================================================
 * 5. HỢP ĐỒNG CHUNG CHO ADAPTER TỪNG SÀN
 * ===================================================================
 * LÝ DO tồn tại: TikTok, Lazada, Tiki có luồng OAuth, cách ký request,
 * cách tính hạn token HOÀN TOÀN KHÁC NHAU (đã research kỹ từng sàn):
 *   - TikTok: tự ký HMAC riêng, GET cho 2 API token, hạn token = epoch
 *   - Lazada: tự ký HMAC riêng (path + sorted params, UPPERCASE hex),
 *     hạn token = số giây còn lại (khác hẳn TikTok)
 *   - Tiki: chuẩn OAuth2 THUẦN TÚY (Basic Auth header), KHÔNG cần tự ký
 *     gì cả — đơn giản nhất trong 3 sàn
 * Nếu viết if/else platform === '...' rải rác trong service, mỗi lần
 * thêm sàn mới phải sửa lại service ở nhiều chỗ — vi phạm Open/Closed
 * Principle.
 *
 * Với interface này: service chỉ nói chuyện với "1 adapter" thông
 * qua hợp đồng chung, không cần biết bên trong là sàn nào. Thêm sàn
 * mới = viết thêm 1 class implement interface này, KHÔNG đụng vào
 * service/controller đã có — đã tự chứng minh điều này khi đổi từ
 * Shopee sang Lazada+Tiki: chỉ cần xóa/thêm file adapter, service và
 * controller không sửa gì.
 * ===================================================================
 */

// Kết quả chuẩn hóa sau khi đổi authorization code lấy token —
// mỗi sàn trả về field tên khác nhau, adapter có nhiệm vụ "phiên dịch"
// về đúng 1 hình dạng chung này trước khi service lưu vào Mongo.
export interface OAuthTokenResult {
  shopId: string;
  shopName: string | null;
  shopCipher: string | null; // chỉ TikTok có giá trị, Lazada/Tiki luôn null
  sellerCode: string | null; // chỉ Tiki có giá trị (cần cho việc verify webhook checksum sau này)
  accessToken: string; // PLAIN — service sẽ mã hóa trước khi lưu, adapter không tự mã hóa
  refreshToken: string; // PLAIN
  accessTokenExpiresAt: Date;
  refreshTokenExpiresAt: Date;
}

export interface MarketplaceAdapter {
  readonly platform: MarketplacePlatform;

  /**
   * Build URL để redirect người dùng (Admin) sang trang authorize
   * của sàn. `state` dùng để chống CSRF — verify lại khi callback về.
   */
  buildAuthorizationUrl(state: string): string;

  /**
   * Đổi authorization code (nhận được ở callback) lấy access/refresh
   * token thật. `shopId` không bắt buộc với cả 3 sàn hiện tại — TikTok
   * và Lazada đều tự trả shop info trong chính response đổi token
   * (TikTok cần gọi thêm API riêng — xem adapter cụ thể), Tiki xác
   * định seller qua chính access token.
   */
  exchangeCodeForToken(code: string, shopId?: string): Promise<OAuthTokenResult>;

  /**
   * 31/10/2026 — sàn KHÔNG có trang đăng nhập (Tiki app Inhouse: token lấy thẳng bằng App ID +
   * Secret sau khi nhà bán đồng ý kết nối trên Seller Center). Có hàm này → "Kết nối" lưu shop
   * ngay, không redirect sang sàn.
   */
  connectDirect?(): Promise<OAuthTokenResult>;

  /**
   * Dùng refresh token (đã giải mã) để lấy access token mới —.
   */
  refreshAccessToken(refreshToken: string, shopId: string): Promise<OAuthTokenResult>;

  /**
   * Verify chữ ký webhook — dùng ở module `orders/` (bước sau), khai
   * báo sẵn ở đây vì đây là trách nhiệm CỦA ADAPTER (mỗi sàn ký khác
   * nhau), không phải trách nhiệm của module orders.
   *
   * `sellerCode` cần cho TIKI (checksum = hash(data + seller_code) theo
   * header X-Tiki-Checksum — đã xác nhận qua tài liệu chính thức).
   * TikTok/Lazada không dùng tham số này.
   */
  verifyWebhookSignature(rawBody: Buffer, headerSignature: string, sellerCode?: string): boolean;

  /**
   * ===================================================================
   * BỔ SUNG (29/09/2026) — nghiệp vụ đơn hàng/sản phẩm, TÙY CHỌN.
   * ===================================================================
   * KHÔNG bắt buộc mọi adapter implement (TikTok/Tiki hiện là code chết,
   * chưa cần) — chỉ Lazada và AURELLE (tương thích Lazada theo
   * AURELLE_MARKETPLACE_DESIGN.md) có 2 phương thức này. Kiểu dữ liệu
   * `LazadaXxxRaw` được tái dùng cho CẢ 2 sàn CÓ CHỦ ĐÍCH — AURELLE mô
   * phỏng NGUYÊN VẸN vỏ response Lazada, không phải vì mọi adapter tương
   * lai đều nên dùng type "Lazada". Sàn KHÔNG tương thích Lazada (VD
   * TikTok/Tiki thật) phải tự định nghĩa Raw type + hàm map riêng, KHÔNG
   * ép vào đây (đúng nguyên tắc Anti-Corruption Layer — mỗi sàn có
   * RawOrder riêng, orders.service.ts chỉ thấy MappedOrderFields chung).
   */
  getOrders?(
    accessToken: string,
    filter: LazadaGetOrdersFilter,
  ): Promise<LazadaOrderRaw[]>;
  getOrderItems?(
    accessToken: string,
    orderId: number,
  ): Promise<LazadaOrderItemRaw[]>;
  getProducts?(
    accessToken: string,
    sellerSkus: string[],
  ): Promise<LazadaProductRaw[]>;
  /** Đồng bộ CATALOG (không theo đơn) — phân trang, tùy chọn tăng dần. */
  listProductsPage?(
    accessToken: string,
    params: { updatedAfter: Date | null; offset: number; limit: number },
  ): Promise<{ products: LazadaProductRaw[]; total: number; hasMore?: boolean }>;

  /**
   * ===================================================================
   * BỔ SUNG (29/09/2026) — ghi ngược, TÙY CHỌN, CHỈ AURELLE có.
   * ===================================================================
   * Lazada KHÔNG có 3 phương thức này (seller tự giao hàng, không ghi
   * ngược Lazada — quyết định đã chốt, xem CLAUDE.md). AURELLE là sàn
   * TỰ XÂY của nhóm nên hỗ trợ ghi ngược trạng thái/tồn (Mục 7.6-7.8
   * AURELLE_MARKETPLACE_DESIGN.md) — orders.service.ts gọi qua dấu `?.`
   * (optional chaining), không throw nếu adapter không hỗ trợ.
   */
  acknowledgeOrder?(
    accessToken: string,
    orderId: string,
    partnerReference: string,
  ): Promise<void>;
  updateOrderStatus?(
    accessToken: string,
    input: {
      orderId: string;
      status: string;
      eventTime: Date;
      trackingCode?: string;
      tripCode?: string;
      carrier?: string; // (21/10/2026) tên hãng vận chuyển cho khách xem
      shipperName?: string; // 29/10/2026 — hỏa tốc: người giao (01/12/2026: tài xế Ahamove)
      shipperPhone?: string;
      reason?: string;
      idempotencyKey: string;
      /** 22/10/2026 — chỉ `short_shipped`: số giao được theo SKU. */
      items?: { sku: string; shipped_quantity: number }[];
      /** 27/11/2026 — `short_shipped`: hạn khách trả lời (đồng ý / hủy) trước khi shop đóng gói. */
      confirmDeadline?: Date;
      /** 27/11/2026 — chỉ `backordered`: SKU đang tạm hết và số thiếu. */
      missingItems?: { sku: string; missing_quantity: number }[];
      /** `delivered` mà khách chỉ nhận một phần (kèm `items`): số tiền khách đã trả. */
      collectedAmount?: number;
      /** `parcel_lost` / `parcel_lost_resolved`: phần hàng hãng làm mất. */
      lostParcel?: { id: string; items?: { sku: string; quantity: number }[]; in_stock?: boolean; decision?: 'resend' | 'decline' };
      /** Chỉ `shipped`: đơn đi chung kiện với các đơn khác của cùng người nhận; tiền thu một lần cho cả kiện (null = không thu / chưa rõ / hàng nằm ở nhiều kiện). */
      sharedDelivery?: { orders: { number: string; shop: string }[]; collect_amount: number | null };
      /** Giao lại nguyên kiện hoặc gửi đơn mới sau khi giao thất bại: khách trả thêm bao nhiêu. */
      redelivery?: { parcel_no: number; trip_no: number; extra_fee: number; reason?: string | null; collect_amount?: number };
    },
  ): Promise<void>;
  updateSellableQuantity?(
    accessToken: string,
    updates: { itemId: string; skuId: string; sellerSku: string; sellableQuantity: number }[],
  ): Promise<{ sellerSku: string; success: boolean }[]>;
  /**
   * 20/10/2026 — Trả hàng do KHÁCH khởi tạo trên sàn (chỉ AURELLE có): kéo yêu cầu và báo ngược
   * kết quả xử lý (duyệt/từ chối/nhận hàng/xong). Lazada KHÔNG có (không gọi API reverse của Lazada).
   */
  listReturns?(
    accessToken: string,
    params: { status?: string; updateAfter?: Date; offset: number; limit: number },
  ): Promise<{ returns: MarketplaceReturnRaw[]; count: number }>;
  updateReturnStatus?(
    accessToken: string,
    input: {
      returnId: string;
      status: string;
      eventTime: Date;
      rmaCode?: string | null;
      decisionNote?: string | null;
      /** Chỉ gửi kèm `closed`: số lượng được hoàn tiền từng món; bỏ trống = hoàn theo số trả. */
      refundItems?: { sellerSku: string; quantity: number }[] | null;
      idempotencyKey: string;
    },
  ): Promise<void>;

  /**
   * 22/10/2026 — Báo mốc giao HÀNG ĐỔI (đơn thay thế EXC-… của OptiPack) về đúng yêu cầu
   * đổi hàng của khách trên sàn (`returnId` = mã yêu cầu của sàn). Chỉ AURELLE có.
   */
  updateExchangeShipment?(
    accessToken: string,
    input: {
      returnId: string;
      status: 'packed' | 'shipped' | 'delivered' | 'failed_delivery';
      eventTime: Date;
      carrier?: string;
      trackingCode?: string;
      reason?: string;
      idempotencyKey: string;
    },
  ): Promise<void>;
}

/** Yêu cầu trả hàng của khách như sàn trả về (`/reverse/orders/get`). */
export interface MarketplaceReturnRaw {
  return_id: string;
  order_id: number;
  type: string;
  status: string;
  customer_note: string;
  rma_code: string | null;
  items: { seller_sku: string; quantity: number; reason_code: string }[];
  /** 21/10/2026 — chỉ khi `type = exchange`: hàng khách muốn đổi sang. */
  exchange_items?: { seller_sku: string; quantity: number }[];
  created_at: string;
  updated_at: string;
}

// DI token — dùng để inject đúng adapter theo platform trong service,
// tránh 2 adapter cùng field name gây nhầm lẫn trong constructor.
export const MARKETPLACE_ADAPTERS = 'MARKETPLACE_ADAPTERS';
