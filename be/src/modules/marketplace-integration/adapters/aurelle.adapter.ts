import { HttpStatus, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';
import { MarketplacePlatform } from '../enums/platform.enum';
import {
  MarketplaceAdapter,
  MarketplaceReturnRaw,
  OAuthTokenResult,
} from '../interfaces/marketplace-adapter.interface';
import { requireEnv, envOrDefault } from '../../../common/utils/env.util';
import {
  LazadaProtocolClient,
  type LazadaGetOrdersFilter,
  type LazadaOrderItemRaw,
  type LazadaOrderRaw,
  type LazadaProductRaw,
} from './lazada-protocol.client';
import { AppException } from '../../../common/exceptions/app-exception';
import { MKT_ERROR_CODES } from '../marketplace-integration.errors';

/**
 * Vỏ response chung của Open API mở rộng (không thuộc phần "tương thích
 * Lazada" — 3 API AURELLE tự thêm: acknowledge/status-update/stock-update).
 * Vẫn giữ `{code, data, request_id}` — Mục 7.1 AURELLE_MARKETPLACE_DESIGN.md.
 */
interface AurelleEnvelope<T> {
  code: string;
  message?: string;
  data: T;
  request_id?: string;
}

/** Mục 7.7 — response `data.results[]`. */
interface AurelleStockUpdateResult {
  SkuId: string;
  SellerSku: string;
  success: boolean;
  SellableQuantity: number;
}

/**
 * ===================================================================
 * ADAPTER — AURELLE (sàn thứ 2, tự xây, tương thích Lazada)
 * ===================================================================
 * Theo AURELLE_MARKETPLACE_DESIGN.md Mục 9.1: `getOrders`/`getOrderItems`/
 * `getProducts`/`exchangeCodeForToken`/`refreshAccessToken` DÙNG CHUNG
 * `LazadaProtocolClient` với `LazadaAdapter` — CHỈ khác cấu hình (host,
 * khóa) và 3 phần RIÊNG: `verifyWebhookSignature` (có thật, khác Lazada
 * luôn trả false), `acknowledgeOrder`/`updateOrderStatus`/
 * `updateSellableQuantity` (ghi ngược — Lazada không có, "seller tự giao
 * hàng" nên không ghi ngược Lazada, quyết định đã chốt trong CLAUDE.md).
 *
 * ⚠️ CHƯA TỰ GỌI THỬ bằng AURELLE thật (module đó do nhóm khác dựng,
 * xem Mục 12 kế hoạch triển khai — Giai đoạn 1 "AURELLE: dựng BE" là
 * việc CỦA HỌ). Trước khi tin tưởng adapter này chạy đúng, chạy
 * `scripts/aurelle-conformance.ts` (Mục 14) nhắm vào AURELLE BE thật.
 * ===================================================================
 */
export class AurelleAdapter implements MarketplaceAdapter {
  private readonly logger = new Logger(AurelleAdapter.name);
  private readonly client: LazadaProtocolClient;
  private readonly redirectUri: string;
  private readonly appKey: string;
  private readonly appSecret: string;
  private readonly authPageBaseUrl: string;
  private readonly label: string;

  /**
   * 03/12/2026 (AOFP-393) — một class cho mọi website tự xây (AURELLE, Chợ Phiên…): cấu hình
   * đọc ở `marketplace.<platform>.*`, biến môi trường tiền tố `<PLATFORM>_` (AURELLE_APP_KEY,
   * CHOPHIEN_APP_KEY…). Không còn @Injectable — module tạo từng instance bằng factory.
   */
  constructor(
    private readonly configService: ConfigService,
    readonly platform: MarketplacePlatform = MarketplacePlatform.AURELLE,
  ) {
    const config = (key: string) => this.configService.get<string>(`marketplace.${platform}.${key}`);
    const env = platform.toUpperCase();
    this.label = platform === MarketplacePlatform.CHOPHIEN ? 'Chợ Phiên' : 'AURELLE';
    this.appKey = requireEnv(config('appKey'), `${env}_APP_KEY`);
    this.appSecret = requireEnv(config('appSecret'), `${env}_APP_SECRET`);
    this.redirectUri = requireEnv(config('redirectUri'), `${env}_REDIRECT_URI`);
    this.authPageBaseUrl = envOrDefault(config('authPageBaseUrl'), 'http://localhost:4000');
    const authApiBaseUrl = envOrDefault(config('authApiBaseUrl'), 'http://localhost:4000/rest');
    const apiBaseUrl = envOrDefault(config('apiBaseUrl'), 'http://localhost:4000/rest');

    this.client = new LazadaProtocolClient({
      logLabel: platform === MarketplacePlatform.AURELLE ? 'Aurelle' : platform,
      authBaseUrl: authApiBaseUrl,
      apiBaseUrl,
      appKey: this.appKey,
      appSecret: this.appSecret,
    });
  }

  buildAuthorizationUrl(state: string): string {
    // Mục 7.2 — cùng tham số Lazada, trang authorize nằm ở host RIÊNG
    // (KHÔNG /rest), khác host API nghiệp vụ.
    const params = new URLSearchParams({
      response_type: 'code',
      force_auth: 'true',
      redirect_uri: this.redirectUri,
      client_id: this.appKey,
      state,
    });

    return `${this.authPageBaseUrl}/oauth/authorize?${params.toString()}`;
  }

  async exchangeCodeForToken(code: string): Promise<OAuthTokenResult> {
    return this.client.exchangeCodeForToken(code);
  }

  async refreshAccessToken(refreshToken: string): Promise<OAuthTokenResult> {
    return this.client.refreshAccessToken(refreshToken);
  }

  async getOrders(
    accessToken: string,
    filter: LazadaGetOrdersFilter,
  ): Promise<LazadaOrderRaw[]> {
    return this.client.getOrders(accessToken, filter);
  }

  async getOrderItems(
    accessToken: string,
    orderId: number,
  ): Promise<LazadaOrderItemRaw[]> {
    return this.client.getOrderItems(accessToken, orderId);
  }

  async getProducts(
    accessToken: string,
    sellerSkus: string[],
  ): Promise<LazadaProductRaw[]> {
    return this.client.getProducts(accessToken, sellerSkus);
  }

  async listProductsPage(
    accessToken: string,
    params: { updatedAfter: Date | null; offset: number; limit: number },
  ): Promise<{ products: LazadaProductRaw[]; total: number }> {
    return this.client.listProductsPage(accessToken, params);
  }

  /**
   * Mục 8.1 — chữ ký webhook nằm trong header `Authorization`, CÔNG THỨC
   * KHÁC chữ ký request thường (không sort tham số, không cần path):
   *   UPPER(HEX(HMAC_SHA256(app_secret, app_key + RAW_BODY)))
   * So sánh bằng `timingSafeEqual` — tránh timing attack dò từng ký tự
   * chữ ký đúng (khác so sánh `===` chuỗi thường).
   */
  verifyWebhookSignature(rawBody: Buffer, headerSignature: string): boolean {
    const expected = createHmac('sha256', this.appSecret)
      .update(Buffer.concat([Buffer.from(this.appKey, 'utf8'), rawBody]))
      .digest('hex')
      .toUpperCase();

    const expectedBuf = Buffer.from(expected, 'utf8');
    const actualBuf = Buffer.from(headerSignature, 'utf8');
    if (expectedBuf.length !== actualBuf.length) return false;
    return timingSafeEqual(expectedBuf, actualBuf);
  }

  /**
   * Mục 7.6 — báo AURELLE đã lưu đơn thành công, sàn chuyển
   * `occupied_quantity` sang cho OptiPack. An toàn gọi lại nhiều lần.
   */
  async acknowledgeOrder(
    accessToken: string,
    orderId: string,
    partnerReference: string,
  ): Promise<void> {
    const data = await this.client.callSignedApiPost<AurelleEnvelope<{ order_id: number }>>(
      '/order/acknowledge',
      {
        access_token: accessToken,
        order_id: orderId,
        partner_reference: partnerReference,
      },
    );
    if (data.code !== '0') {
      this.logger.warn(
        `Acknowledge đơn ${this.label} ${orderId} thất bại (không chặn sync): ${JSON.stringify(data)}`,
      );
    }
  }

  /**
   * Mục 7.8 — ghi trạng thái đơn ngược lên AURELLE (packed/shipped/
   * delivered/...). Best-effort ở phía gọi (orders.service.ts/outbox) —
   * hàm này chỉ throw khi request thật sự lỗi, KHÔNG throw khi AURELLE
   * trả `code !== '0'` (log + trả về, để caller tự quyết định retry).
   */
  async updateOrderStatus(
    accessToken: string,
    input: {
      orderId: string;
      status: string;
      eventTime: Date;
      trackingCode?: string;
      tripCode?: string;
      /** (21/10/2026) Tên hãng vận chuyển hiển thị cho khách (GHN...). */
      carrier?: string;
      /** 29/10/2026 — hỏa tốc: người giao cho khách liên hệ (01/12/2026: tài xế Ahamove). */
      shipperName?: string;
      shipperPhone?: string;
      reason?: string;
      idempotencyKey: string;
      /** 22/10/2026 — chỉ `short_shipped`: số giao được theo SKU (gửi dạng chuỗi JSON). */
      items?: { sku: string; shipped_quantity: number }[];
      /** 27/11/2026 — `short_shipped`: hạn khách trả lời trước khi shop đóng gói. */
      confirmDeadline?: Date;
      /** 27/11/2026 — chỉ `backordered`: SKU tạm hết (gửi dạng chuỗi JSON). */
      missingItems?: { sku: string; missing_quantity: number }[];
      /** `delivered` mà khách chỉ nhận một phần (kèm `items`): số tiền khách đã trả. */
      collectedAmount?: number;
      /** `parcel_lost` / `parcel_lost_resolved`: phần hàng hãng làm mất. */
      lostParcel?: { id: string; items?: { sku: string; quantity: number }[]; in_stock?: boolean; decision?: 'resend' | 'decline' };
      /** Chỉ `shipped`: đi chung kiện với các đơn khác của cùng người nhận. */
      sharedDelivery?: { orders: { number: string; shop: string }[]; collect_amount: number | null };
      /** Giao lại nguyên kiện hoặc gửi đơn mới sau khi giao thất bại. */
      redelivery?: { parcel_no: number; trip_no: number; extra_fee: number; reason?: string | null; collect_amount?: number };
    },
  ): Promise<void> {
    const params: Record<string, string | number> = {
      access_token: accessToken,
      order_id: input.orderId,
      status: input.status,
      event_time: input.eventTime.toISOString(),
      idempotency_key: input.idempotencyKey,
    };
    if (input.trackingCode) params.tracking_code = input.trackingCode;
    if (input.tripCode) params.trip_code = input.tripCode;
    if (input.carrier) params.carrier = input.carrier;
    if (input.shipperName) params.shipper_name = input.shipperName;
    if (input.shipperPhone) params.shipper_phone = input.shipperPhone;
    if (input.reason) params.reason = input.reason;
    if (input.items?.length) params.items = JSON.stringify(input.items);
    if (input.confirmDeadline) params.confirm_deadline = input.confirmDeadline.toISOString();
    if (input.missingItems?.length) params.missing_items = JSON.stringify(input.missingItems);
    if (input.collectedAmount !== undefined) params.collected_amount = input.collectedAmount;
    if (input.lostParcel) params.lost_parcel = JSON.stringify(input.lostParcel);
    if (input.sharedDelivery) params.shared_delivery = JSON.stringify(input.sharedDelivery);
    if (input.redelivery) params.redelivery = JSON.stringify(input.redelivery);

    const data = await this.client.callSignedApiPost<AurelleEnvelope<{ order_id: number; status: string }>>(
      '/order/status/update',
      params,
    );
    if (data.code !== '0') {
      this.logger.warn(
        `Ghi trạng thái "${input.status}" cho đơn ${this.label} ${input.orderId} thất bại: ${JSON.stringify(data)}`,
      );
      throw new AppException(
        MKT_ERROR_CODES.SERVER_ERROR,
        `${this.label} từ chối cập nhật trạng thái đơn ${input.orderId}: ${data.message ?? 'không rõ lý do'}`,
        HttpStatus.BAD_GATEWAY,
        { orderId: input.orderId, status: input.status },
      );
    }
  }

  /**
   * 20/10/2026 — kéo yêu cầu trả hàng của khách (`GET /reverse/orders/get`). Lọc `status=requested`
   * để chỉ lấy phiếu chưa được OptiPack tiếp nhận.
   */
  async listReturns(
    accessToken: string,
    params: { status?: string; updateAfter?: Date; offset: number; limit: number },
  ): Promise<{ returns: MarketplaceReturnRaw[]; count: number }> {
    const query: Record<string, string | number> = {
      access_token: accessToken,
      offset: params.offset,
      limit: params.limit,
    };
    if (params.status) query.status = params.status;
    if (params.updateAfter) query.update_after = params.updateAfter.toISOString();
    const data = await this.client.callSignedGet<
      AurelleEnvelope<{ returns?: MarketplaceReturnRaw[]; count?: number }>
    >('/reverse/orders/get', query);
    if (data.code !== '0') {
      throw new AppException(
        MKT_ERROR_CODES.SERVER_ERROR,
        `${this.label} từ chối trả danh sách yêu cầu trả hàng: ${data.message ?? 'không rõ lý do'}`,
        HttpStatus.BAD_GATEWAY,
      );
    }
    return { returns: data.data.returns ?? [], count: data.data.count ?? 0 };
  }

  /**
   * 20/10/2026 — báo kết quả xử lý yêu cầu trả hàng ngược lên AURELLE
   * (`POST /reverse/order/update`): approved | rejected | received | closed | canceled.
   * Throw khi AURELLE từ chối để outbox thử lại (idempotent theo `idempotency_key`).
   */
  async updateReturnStatus(
    accessToken: string,
    input: {
      returnId: string;
      status: string;
      eventTime: Date;
      rmaCode?: string | null;
      decisionNote?: string | null;
      refundItems?: { sellerSku: string; quantity: number }[] | null;
      idempotencyKey: string;
    },
  ): Promise<void> {
    const params: Record<string, string | number> = {
      access_token: accessToken,
      return_id: input.returnId,
      status: input.status,
      event_time: input.eventTime.toISOString(),
      idempotency_key: input.idempotencyKey,
    };
    if (input.rmaCode) params.rma_code = input.rmaCode;
    if (input.decisionNote) params.decision_note = input.decisionNote;
    if (input.refundItems?.length) {
      params.refund_items = JSON.stringify(input.refundItems.map((i) => ({ seller_sku: i.sellerSku, quantity: i.quantity })));
    }
    const data = await this.client.callSignedApiPost<AurelleEnvelope<{ return_id: string }>>(
      '/reverse/order/update',
      params,
    );
    if (data.code !== '0') {
      throw new AppException(
        MKT_ERROR_CODES.SERVER_ERROR,
        `${this.label} từ chối cập nhật yêu cầu trả hàng ${input.returnId}: ${data.message ?? 'không rõ lý do'}`,
        HttpStatus.BAD_GATEWAY,
        { returnId: input.returnId, status: input.status },
      );
    }
  }

  /** 22/10/2026 — mốc giao hàng đổi → `POST /reverse/exchange/shipment/update`. */
  async updateExchangeShipment(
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
  ): Promise<void> {
    const params: Record<string, string | number> = {
      access_token: accessToken,
      return_id: input.returnId,
      status: input.status,
      event_time: input.eventTime.toISOString(),
      idempotency_key: input.idempotencyKey,
    };
    if (input.carrier) params.carrier = input.carrier;
    if (input.trackingCode) params.tracking_code = input.trackingCode;
    if (input.reason) params.reason = input.reason;
    const data = await this.client.callSignedApiPost<AurelleEnvelope<{ return_id: string }>>(
      '/reverse/exchange/shipment/update',
      params,
    );
    if (data.code !== '0') {
      throw new AppException(
        MKT_ERROR_CODES.SERVER_ERROR,
        `${this.label} từ chối cập nhật giao hàng đổi cho yêu cầu ${input.returnId}: ${data.message ?? 'không rõ lý do'}`,
        HttpStatus.BAD_GATEWAY,
        { returnId: input.returnId, status: input.status },
      );
    }
  }

  /**
   * Mục 7.7 — cập nhật tồn bán được. `payload` là JSON (Lazada dùng XML
   * cho cùng API `UpdateSellableQuantity`, đồng thời CHƯA có quyền gọi —
   * KHÔNG implement trong lazada.adapter.ts) nhưng vẫn ký theo ĐÚNG công
   * thức chung — `payload` chỉ là 1 tham số string trong bộ params được ký.
   */
  async updateSellableQuantity(
    accessToken: string,
    updates: { itemId: string; skuId: string; sellerSku: string; sellableQuantity: number }[],
  ): Promise<{ sellerSku: string; success: boolean }[]> {
    // Mục 7.7 — `payload` là JSON (khác XML của Lazada), nhưng vẫn CHỈ là
    // 1 tham số trong bộ params được ký theo đúng công thức chung — không
    // cần đường POST riêng, dùng chung callSignedApiPost.
    const payload = JSON.stringify({
      Request: {
        Product: {
          Skus: {
            Sku: updates.map((u) => ({
              ItemId: u.itemId,
              SkuId: u.skuId,
              SellerSku: u.sellerSku,
              SellableQuantity: u.sellableQuantity,
            })),
          },
        },
      },
    });

    const data = await this.client.callSignedApiPost<
      AurelleEnvelope<{ results: AurelleStockUpdateResult[] }>
    >('/product/stock/sellable/update', {
      access_token: accessToken,
      payload,
    });

    if (data.code !== '0') {
      this.logger.warn(
        `Cập nhật tồn bán được trên ${this.label} thất bại: ${JSON.stringify(data)}`,
      );
      throw new AppException(
        MKT_ERROR_CODES.SERVER_ERROR,
        `${this.label} từ chối cập nhật tồn: ${data.message ?? 'không rõ lý do'}`,
        HttpStatus.BAD_GATEWAY,
      );
    }

    return data.data.results.map((r) => ({
      sellerSku: r.SellerSku,
      success: r.success,
    }));
  }
}
