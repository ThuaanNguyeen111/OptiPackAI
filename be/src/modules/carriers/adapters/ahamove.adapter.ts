import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosInstance } from 'axios';
import { AppException } from '../../../common/exceptions/app-exception';
import { CarrierAdapter } from '../carrier-adapter.interface';
import {
  CancelShipmentResult,
  CarrierCode,
  CarrierFeeBreakdown,
  CarrierLabel,
  CarrierOrderDetail,
  CarrierParcel,
  CarrierRecipient,
  CarrierService,
  CarrierTripEstimate,
  CreateShipmentInput,
  CreateShipmentResult,
  CreateTripResult,
} from '../carrier.types';
import { CARRIER_ERROR_CODES, CarrierErrorCode } from '../carriers.errors';
import { validateParcel } from '../utils/parcel.util';
import { AhamoveOrder, ahamoveRootOrderId, ahamoveStopIndex, isAhamoveTrip, mapAhamoveOrder } from '../utils/ahamove-status.util';

/**
 * ===================================================================
 * ADAPTER — AHAMOVE (giao hỏa tốc) (01/12/2026)
 * ===================================================================
 * Nguồn: developers-stg.ahamove.com (API v3.0.0, đọc 01/12/2026). Chỉ dùng môi trường STAGING
 * (khâu giao hàng của OptiPack là demo, không lên production).
 *   - Token: POST /v3/accounts/token { mobile, api_key }. Lấy token mới làm token cũ hết hạn.
 *   - Ước tính phí: POST /v3/orders/estimates — trả `total_price` (đồng) và `duration` (giây).
 *   - Tạo đơn: POST /v3/orders — `path[0]` là điểm lấy (kho), `path[1]` là khách;
 *     `tracking_number` = mã kiện của OptiPack (client_order_code).
 *   - AOFP-769 — chuyến nhiều điểm: cùng endpoint, `path[1..n]` là các khách theo thứ tự giao; mã của
 *     điểm thứ i là `{order_id}-{i}`. Số điểm tối đa do dịch vụ quy định (INVALID_MAX_STOP_POINT).
 *   - Huỷ: DELETE /v3/orders/:id (bắt buộc lý do). Đã lấy hàng (IN PROCESS) thì KHÔNG huỷ được.
 *   - Tra cứu: GET /v3/orders/:id và GET /v3/orders/tracks/:tracking_number.
 *   - Không có tài xế nhận → Ahamove TỰ HUỶ đơn (staging ~10 phút với SGN-BIKE).
 * Ahamove không có nhãn in như GHN → nhãn là trang HTML đơn giản ghi mã đơn để dán lên kiện.
 * Trạng thái Ahamove đổi sang mã kiểu GHN ở utils/ahamove-status.util.ts.
 * Chế độ mock (AHAMOVE_MODE=mock hoặc chưa có token/key): không gọi mạng, kết quả xác định.
 * Không bao giờ ghi token / API key vào log.
 * ===================================================================
 */

const DEFAULT_BASE_URL = 'https://partner-apistg.ahamove.com';
const DEFAULT_SERVICE_ID = 'SGN-BIKE';
const DEFAULT_PAYMENT_METHOD = 'CASH';
const LABEL_TTL_MS = 24 * 60 * 60 * 1000;

/** Mock: phí cố định theo cân — không phải biểu phí của Ahamove. */
const MOCK_BASE_FEE = 30_000;
const MOCK_FREE_KG = 3;
const MOCK_FEE_PER_KG = 5_000;
const MOCK_DURATION_S = 45 * 60;
/** Mock chuyến: mỗi điểm giao thêm. */
const MOCK_EXTRA_STOP_S = 8 * 60;
const MOCK_EXTRA_STOP_FEE = 10_000;

interface AhamoveEstimateItem {
  service_id?: string;
  data?: { distance?: number; duration?: number; total_price?: number; total_fee?: number; vat_fee?: number; discount?: number };
  error?: unknown;
  [key: string]: unknown;
}

interface AhamoveCreateResponse {
  order_id: string;
  status?: string;
  shared_link?: string;
  order?: AhamoveOrder;
}

interface RequestOptions {
  retry: boolean;
  body?: Record<string, unknown>;
}

/** Mã lỗi Ahamove → mã lỗi chung của OptiPack. */
const ERROR_MAP: Record<string, CarrierErrorCode> = {
  NOT_AUTHORIZED: CARRIER_ERROR_CODES.UNAUTHORIZED,
  PARTNER_NOT_FOUND: CARRIER_ERROR_CODES.UNAUTHORIZED,
  USER_NOT_FOUND: CARRIER_ERROR_CODES.UNAUTHORIZED,
  DEACTIVATED_ACCOUNT: CARRIER_ERROR_CODES.UNAUTHORIZED,
  INVALID_PHONE_NUMBER: CARRIER_ERROR_CODES.INVALID_PHONE,
  INVALID_PICKUP_AREA: CARRIER_ERROR_CODES.ROUTE_NOT_SUPPORTED,
  INVALID_DELIVERY_AREA: CARRIER_ERROR_CODES.ROUTE_NOT_SUPPORTED,
  SERVICE_NOT_VALID_AT_PICKUP: CARRIER_ERROR_CODES.ROUTE_NOT_SUPPORTED,
  INVALID_MAX_DISTANCE: CARRIER_ERROR_CODES.ROUTE_NOT_SUPPORTED,
  INVALID_MAX_STOP_POINT: CARRIER_ERROR_CODES.ROUTE_NOT_SUPPORTED,
  CITY_NOT_FOUND: CARRIER_ERROR_CODES.INVALID_ADDRESS,
  INVALID_SERVICE_HOUR: CARRIER_ERROR_CODES.OUTSIDE_SERVICE_HOURS,
  INVALID_MAX_COD: CARRIER_ERROR_CODES.COD_NOT_ALLOWED,
  ORDER_NOT_FOUND: CARRIER_ERROR_CODES.ORDER_NOT_FOUND,
};

@Injectable()
export class AhamoveAdapter implements CarrierAdapter {
  readonly code = CarrierCode.AHAMOVE;
  private readonly logger = new Logger(AhamoveAdapter.name);
  private readonly http: AxiosInstance;
  private readonly mock: boolean;
  private readonly fixedToken: string | null;
  private readonly apiKey: string | null;
  private readonly mobile: string | null;
  private readonly serviceId: string;
  private readonly paymentMethod: string;
  private cachedToken: string | null = null;
  private readonly mockCancelled = new Set<string>();

  private static readonly MAX_RETRIES = 2;
  private static readonly BASE_DELAY_MS = 300;

  constructor(private readonly configService: ConfigService) {
    const get = (key: string): string | null => {
      const v = this.configService.get<string | null>(`carrier.ahamove.${key}`);
      return typeof v === 'string' && v.trim() ? v.trim() : null;
    };
    this.fixedToken = get('token');
    this.apiKey = get('apiKey');
    this.mobile = get('mobile');
    const mode = get('mode');
    const hasCredentials = this.fixedToken !== null || (this.apiKey !== null && this.mobile !== null);
    this.mock = mode === 'mock' || (mode === null && !hasCredentials);
    this.serviceId = get('serviceId') ?? DEFAULT_SERVICE_ID;
    this.paymentMethod = get('paymentMethod') ?? DEFAULT_PAYMENT_METHOD;
    const timeoutMs = Number(get('timeoutMs') ?? '10000');
    this.http = axios.create({
      baseURL: get('baseUrl') ?? DEFAULT_BASE_URL,
      timeout: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 10_000,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  /** true = không gọi Ahamove (AHAMOVE_MODE=mock hoặc chưa cấu hình). */
  get isMock(): boolean {
    return this.mock;
  }

  /** Mã dịch vụ Ahamove đang dùng (mặc định SGN-BIKE). */
  get service(): string {
    return this.serviceId;
  }

  // ---------------------------------------------------------------- public

  /** Ahamove tính phí theo địa chỉ, không theo mã quận/phường của GHN. */
  calculateFee(): Promise<CarrierFeeBreakdown> {
    return Promise.reject(this.error(
      CARRIER_ERROR_CODES.NOT_SUPPORTED,
      'Ahamove không tính phí theo mã quận/phường — dùng xem trước vận đơn (ước tính phí).',
      HttpStatus.BAD_REQUEST,
    ));
  }

  getAvailableServices(): Promise<CarrierService[]> {
    return Promise.resolve([{ service_id: 0, service_type_id: 0, short_name: this.serviceId }]);
  }

  async previewShipment(input: CreateShipmentInput): Promise<CreateShipmentResult> {
    this.assertParcel(input.parcel);
    if (this.mock) return this.mockResult(input, '');
    const { data, total } = await this.estimate([input]);
    return {
      carrier_order_code: '',
      sort_code: null,
      fee: this.toBreakdown(total, data.vat_fee ?? 0),
      expected_delivery_at: this.etaFrom(data.duration),
    };
  }

  /** AOFP-769 — thời gian chạy + cước của cả lộ trình kho → các điểm giao, theo đúng thứ tự. */
  async estimateTrip(stops: CreateShipmentInput[]): Promise<CarrierTripEstimate> {
    for (const stop of stops) this.assertParcel(stop.parcel);
    if (this.mock) return { duration_s: MOCK_DURATION_S + (stops.length - 1) * MOCK_EXTRA_STOP_S, total_vnd: this.mockTripFee(stops) };
    const { data, total } = await this.estimate(stops);
    if (typeof data.duration !== 'number' || data.duration <= 0) {
      throw this.error(CARRIER_ERROR_CODES.ROUTE_NOT_SUPPORTED, 'Ahamove không báo thời gian chạy cho lộ trình này.', HttpStatus.UNPROCESSABLE_ENTITY);
    }
    return { duration_s: data.duration, total_vnd: total };
  }

  private async estimate(stops: CreateShipmentInput[]): Promise<{ data: NonNullable<AhamoveEstimateItem['data']>; total: number }> {
    const items = await this.request<AhamoveEstimateItem[]>('post', '/v3/orders/estimates', {
      retry: true, // chỉ hỏi giá, không tạo gì
      body: {
        order_time: 0,
        path: this.pathOf(stops),
        services: [{ _id: this.serviceId, requests: [] }],
        payment_method: this.paymentMethod,
        items: stops.flatMap((stop) => this.itemsOf(stop)),
        package_detail: stops.map((stop) => this.packageOf(stop.parcel)),
      },
    });
    const hit = (Array.isArray(items) ? items : []).find((i) => i.service_id === this.serviceId) ?? null;
    const data = hit?.data;
    const total = data?.total_price ?? data?.total_fee;
    if (!data || typeof total !== 'number') {
      throw this.error(
        CARRIER_ERROR_CODES.ROUTE_NOT_SUPPORTED,
        `Ahamove không báo giá dịch vụ ${this.serviceId} cho địa chỉ này.`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        { serviceId: this.serviceId },
      );
    }
    return { data, total };
  }

  /**
   * AOFP-769 — một đơn Ahamove ghé nhiều điểm. Như `createShipment`: KHÔNG tự thử lại; báo lỗi mà
   * tra theo mã kiện đầu thấy đơn còn hiệu lực thì nhận đơn đó (tránh gọi hai tài xế).
   */
  async createTrip(stops: CreateShipmentInput[], note?: string): Promise<CreateTripResult> {
    for (const stop of stops) this.assertParcel(stop.parcel);
    const first = stops[0]?.client_order_code ?? '';
    const result = (root: string, total: number): CreateTripResult => ({
      trip_order_code: root,
      stop_order_codes: stops.map((_, i) => `${root}-${String(i + 1)}`),
      total_vnd: Math.max(0, Math.round(total)),
    });
    if (this.mock) return result(`AHA-MOCK-TRIP-${first}`, this.mockTripFee(stops));
    try {
      const res = await this.request<AhamoveCreateResponse>('post', '/v3/orders', {
        retry: false,
        body: {
          order_time: 0,
          path: this.pathOf(stops),
          service_id: this.serviceId,
          requests: [],
          payment_method: this.paymentMethod,
          ...(note ? { remarks: note.slice(0, 500) } : {}),
          items: stops.flatMap((stop) => this.itemsOf(stop)),
          package_detail: stops.map((stop) => this.packageOf(stop.parcel)),
        },
      });
      return result(res.order_id, res.order?.total_pay ?? res.order?.total_price ?? 0);
    } catch (error: unknown) {
      const existing = await this.getShipmentDetailByClientCode(first).catch(() => null);
      if (!existing || existing.carrier_status === 'cancel') throw error;
      const root = ahamoveRootOrderId(existing.carrier_order_code);
      this.logger.warn(`Ahamove tạo chuyến ${first} báo lỗi nhưng đơn đã có (${root}) → dùng đơn đó.`);
      const total = await this.estimateTrip(stops).then((e) => e.total_vnd).catch(() => 0);
      return result(root, total);
    }
  }

  /**
   * Tạo đơn. KHÔNG tự thử lại (Ahamove chỉ chặn trùng `tracking_number` khi đối tác bật) — lỗi
   * mạng / trùng mã thì tra theo mã kiện, có đơn còn hiệu lực thì nhận đơn đó.
   */
  async createShipment(input: CreateShipmentInput): Promise<CreateShipmentResult> {
    this.assertParcel(input.parcel);
    if (this.mock) return this.mockResult(input, `AHA-MOCK-${input.client_order_code}`);
    try {
      const res = await this.request<AhamoveCreateResponse>('post', '/v3/orders', {
        retry: false,
        body: {
          order_time: 0,
          path: this.pathOf([input]),
          service_id: this.serviceId,
          requests: [],
          payment_method: this.paymentMethod,
          ...(input.note ? { remarks: input.note.slice(0, 500) } : {}),
          items: this.itemsOf(input),
          package_detail: [this.packageOf(input.parcel)],
        },
      });
      const order = res.order ?? {};
      const total = order.total_pay ?? order.total_price ?? 0;
      return {
        carrier_order_code: res.order_id,
        sort_code: null,
        fee: this.toBreakdown(total, 0),
        expected_delivery_at: this.etaFrom(order.duration),
      };
    } catch (error: unknown) {
      const existing = await this.getShipmentDetailByClientCode(input.client_order_code).catch(() => null);
      if (!existing || existing.carrier_status === 'cancel') throw error;
      this.logger.warn(`Ahamove create ${input.client_order_code} báo lỗi nhưng đơn đã có (${existing.carrier_order_code}) → dùng đơn đó.`);
      const fee = await this.previewShipment(input).then((p) => p.fee).catch(() => this.toBreakdown(0, 0));
      return { carrier_order_code: existing.carrier_order_code, sort_code: null, fee, expected_delivery_at: null };
    }
  }

  async cancelShipment(carrierOrderCode: string, reasonCode?: string): Promise<CancelShipmentResult> {
    if (this.mock) {
      this.mockCancelled.add(carrierOrderCode);
      return { carrier_order_code: carrierOrderCode, cancelled: true, message: null };
    }
    try {
      await this.request<unknown>('delete', `/v3/orders/${encodeURIComponent(carrierOrderCode)}`, {
        retry: false,
        body: { comment: reasonCode?.trim() ? reasonCode.trim() : 'Shop huỷ đơn' },
      });
      return { carrier_order_code: carrierOrderCode, cancelled: true, message: null };
    } catch (error: unknown) {
      // INVALID_ORDER_STATUS: tài xế đã lấy hàng — hãng không cho huỷ.
      if (error instanceof AppException && error.details?.ahamoveCode === 'INVALID_ORDER_STATUS') {
        return { carrier_order_code: carrierOrderCode, cancelled: false, message: error.message };
      }
      throw error;
    }
  }

  async getShipmentDetail(carrierOrderCode: string): Promise<CarrierOrderDetail> {
    if (this.mock) {
      return {
        carrier_order_code: carrierOrderCode,
        client_order_code: null,
        carrier_status: this.mockCancelled.has(carrierOrderCode) ? 'cancel' : 'ready_to_pick',
        converted_weight_g: null,
        updated_at: null,
      };
    }
    // Mã điểm giao của chuyến (`…-2`): hỏi cả đơn rồi đọc đúng điểm đó.
    const order = await this.request<AhamoveOrder>('get', `/v3/orders/${encodeURIComponent(ahamoveRootOrderId(carrierOrderCode))}`, { retry: true });
    return this.toDetail(order, carrierOrderCode, undefined, ahamoveStopIndex(carrierOrderCode) ?? 1);
  }

  /** Đơn theo mã kiện của OptiPack: ưu tiên đơn còn hiệu lực mới nhất. */
  async getShipmentDetailByClientCode(clientOrderCode: string): Promise<CarrierOrderDetail | null> {
    if (this.mock) return null;
    let orders: AhamoveOrder[];
    try {
      orders = await this.request<AhamoveOrder[]>('get', `/v3/orders/tracks/${encodeURIComponent(clientOrderCode)}`, { retry: true });
    } catch (error: unknown) {
      if (error instanceof AppException && error.errorCode === CARRIER_ERROR_CODES.ORDER_NOT_FOUND) return null;
      throw error;
    }
    const list = (Array.isArray(orders) ? orders : []).filter((o) => typeof o._id === 'string');
    if (list.length === 0) return null;
    const newestFirst = [...list].sort((a, b) => (b.create_time ?? 0) - (a.create_time ?? 0));
    const pick = newestFirst.find((o) => (o.status ?? '').toUpperCase() !== 'CANCELLED') ?? newestFirst[0];
    if (!pick) return null;
    const stop = isAhamoveTrip(pick) ? Math.max(1, pick.path?.findIndex((p) => p.tracking_number === clientOrderCode) ?? 1) : 1;
    return this.toDetail(pick, pick._id ?? '', clientOrderCode, stop);
  }

  /** Ahamove không có nhãn vận đơn — trang HTML ghi mã đơn để in dán lên kiện. */
  createLabel(carrierOrderCodes: string[]): Promise<CarrierLabel> {
    const rows = carrierOrderCodes.map((c) => `<p style="font-size:28px;font-weight:bold;margin:12px 0">${escapeHtml(c)}</p>`).join('');
    const html = `<html><head><meta charset="utf-8"></head><body style="font-family:sans-serif"><h2>AHAMOVE — GIAO HỎA TỐC</h2>${rows}<p>Đưa mã này cho tài xế Ahamove khi bàn giao.</p></body></html>`;
    return Promise.resolve({
      url: `data:text/html;charset=utf-8,${encodeURIComponent(html)}`,
      expires_at: new Date(Date.now() + LABEL_TTL_MS),
    });
  }

  // --------------------------------------------------------------- private

  /** Kho + các điểm giao theo thứ tự (đơn thường có 1 điểm). */
  private pathOf(stops: CreateShipmentInput[]): Record<string, unknown>[] {
    return [
      this.pickup(),
      ...stops.map((stop) => ({
        address: ahamoveAddress(stop.recipient),
        name: stop.recipient.name,
        mobile: stop.recipient.phone,
        tracking_number: stop.client_order_code,
        ...(stop.cod_amount > 0 ? { cod: Math.round(stop.cod_amount) } : {}),
        ...(stop.insurance_value ? { item_value: Math.round(stop.insurance_value) } : {}),
      })),
    ];
  }

  private mockTripFee(stops: CreateShipmentInput[]): number {
    const base = stops[0] ? this.mockResult(stops[0], '').fee.total : 0;
    return base + (stops.length - 1) * MOCK_EXTRA_STOP_FEE;
  }

  /** Điểm lấy hàng = kho (AHAMOVE_PICKUP_*). */
  private pickup(): Record<string, unknown> {
    const get = (key: string): string | null => {
      const v = this.configService.get<string | null>(`carrier.ahamove.pickup.${key}`);
      return typeof v === 'string' && v.trim() ? v.trim() : null;
    };
    const address = get('address');
    const phone = get('phone');
    if (!address || !phone) {
      throw this.error(
        CARRIER_ERROR_CODES.NOT_CONFIGURED,
        'Chưa cấu hình địa chỉ kho lấy hàng cho Ahamove (AHAMOVE_PICKUP_ADDRESS, AHAMOVE_PICKUP_PHONE).',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    const lat = Number(get('lat'));
    const lng = Number(get('lng'));
    return {
      address,
      name: get('name') ?? 'Kho OptiPack',
      mobile: phone,
      ...(get('lat') && get('lng') && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : {}),
    };
  }

  private itemsOf(input: CreateShipmentInput): Record<string, unknown>[] {
    return input.items.map((item, i) => ({
      _id: item.code ?? String(i + 1),
      name: item.name.slice(0, 200),
      price: Math.round(item.price ?? 0),
      num: item.quantity,
    }));
  }

  /** Ahamove nhận cân kg, cạnh cm. */
  private packageOf(parcel: CarrierParcel): Record<string, unknown> {
    return {
      weight: Math.max(0.1, Math.round(parcel.weight_g / 100) / 10),
      length: parcel.length_cm,
      width: parcel.width_cm,
      height: parcel.height_cm,
    };
  }

  private etaFrom(durationS: number | undefined): Date | null {
    return typeof durationS === 'number' && durationS > 0 ? new Date(Date.now() + durationS * 1000) : null;
  }

  private toBreakdown(total: number, vat: number): CarrierFeeBreakdown {
    const t = Math.max(0, Math.round(total));
    const v = Math.max(0, Math.round(vat));
    return { total: t, service_fee: Math.max(0, t - v), insurance_fee: 0, cod_fee: 0, remote_area_fee: 0, other_fee: Math.min(v, t) };
  }

  private toDetail(order: AhamoveOrder, fallbackCode: string, clientOrderCode?: string, stop = 1): CarrierOrderDetail {
    const mapped = mapAhamoveOrder(order, stop);
    const root = order._id ?? fallbackCode;
    return {
      carrier_order_code: isAhamoveTrip(order) ? `${ahamoveRootOrderId(root)}-${String(stop)}` : root,
      client_order_code: order.path?.[stop]?.tracking_number ?? clientOrderCode ?? null,
      carrier_status: mapped.status ?? (order.status ?? '').toLowerCase(),
      converted_weight_g: null,
      updated_at: mapped.at,
      reason: mapped.reason,
      driver_name: mapped.driverName,
      driver_phone: mapped.driverPhone,
    };
  }

  private mockResult(input: CreateShipmentInput, carrierOrderCode: string): CreateShipmentResult {
    const kg = Math.ceil(input.parcel.weight_g / 1000);
    const total = MOCK_BASE_FEE + Math.max(0, kg - MOCK_FREE_KG) * MOCK_FEE_PER_KG;
    return {
      carrier_order_code: carrierOrderCode,
      sort_code: null,
      fee: this.toBreakdown(total, 0),
      expected_delivery_at: this.etaFrom(MOCK_DURATION_S),
    };
  }

  private assertParcel(parcel: CarrierParcel): void {
    const problems = validateParcel(parcel);
    if (problems.length > 0) {
      throw this.error(
        CARRIER_ERROR_CODES.PARCEL_LIMIT_EXCEEDED,
        `Kích thước/cân nặng kiện không hợp lệ: ${problems.join('; ')}.`,
        HttpStatus.BAD_REQUEST,
        { problems },
      );
    }
  }

  /** Token: AHAMOVE_TOKEN cố định, hoặc lấy bằng API key + SĐT (giữ trong bộ nhớ). */
  private async token(forceRefresh = false): Promise<string> {
    if (this.fixedToken) return this.fixedToken;
    if (this.cachedToken && !forceRefresh) return this.cachedToken;
    if (!this.apiKey || !this.mobile) {
      throw this.error(
        CARRIER_ERROR_CODES.NOT_CONFIGURED,
        'Chưa cấu hình Ahamove (AHAMOVE_TOKEN, hoặc AHAMOVE_API_KEY + AHAMOVE_MOBILE).',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    try {
      const res = await this.http.post<{ token?: string }>('/v3/accounts/token', { mobile: this.mobile, api_key: this.apiKey });
      const token = res.data.token;
      if (!token) throw new Error('Ahamove không trả token');
      this.cachedToken = token;
      return token;
    } catch (error: unknown) {
      throw this.toAppError('/v3/accounts/token', error);
    }
  }

  private async request<T>(method: 'get' | 'post' | 'delete', path: string, options: RequestOptions): Promise<T> {
    const maxAttempts = options.retry ? AhamoveAdapter.MAX_RETRIES + 1 : 1;
    let refreshed = false;
    for (let attempt = 1; ; attempt++) {
      const headers = { Authorization: `Bearer ${await this.token(refreshed)}` };
      try {
        const response =
          method === 'get'
            ? await this.http.get<T>(path, { headers })
            : method === 'post'
              ? await this.http.post<T>(path, options.body ?? {}, { headers })
              : await this.http.delete<T>(path, { headers, data: options.body ?? {} });
        return response.data;
      } catch (error: unknown) {
        const status = axios.isAxiosError(error) ? error.response?.status : undefined;
        // Token hết hạn / bị thay (lấy token mới ở nơi khác) → lấy lại 1 lần rồi gửi lại.
        if (status === 401 && !this.fixedToken && !refreshed) {
          refreshed = true;
          this.cachedToken = null;
          continue;
        }
        const retryable = status === undefined || status === 429 || status >= 500;
        if (!retryable || attempt >= maxAttempts) throw this.toAppError(path, error);
        const backoff = AhamoveAdapter.BASE_DELAY_MS * 2 ** (attempt - 1);
        this.logger.warn(`Ahamove ${path} lỗi tạm thời (lần ${String(attempt)}/${String(maxAttempts)}), thử lại sau ${String(backoff)}ms.`);
        await new Promise((resolve) => setTimeout(resolve, backoff));
      }
    }
  }

  private toAppError(path: string, error: unknown): AppException {
    if (error instanceof AppException) return error;
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    if (status === undefined || status >= 500) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Ahamove ${path} không phản hồi: ${message}`);
      return this.error(CARRIER_ERROR_CODES.UNAVAILABLE, 'Ahamove đang không phản hồi, vui lòng thử lại sau.', HttpStatus.BAD_GATEWAY);
    }
    const body: unknown = axios.isAxiosError(error) ? error.response?.data : undefined;
    const { code: ahamoveCode, text } = readAhamoveError(body);
    this.logger.warn(`Ahamove ${path} → ${String(status)} ${ahamoveCode ?? ''}: ${text ?? ''}`);
    let code: CarrierErrorCode = (ahamoveCode ? ERROR_MAP[ahamoveCode] : undefined) ?? CARRIER_ERROR_CODES.INVALID_REQUEST;
    if (!ahamoveCode && status === 401) code = CARRIER_ERROR_CODES.UNAUTHORIZED;
    if (ahamoveCode === null && /cod/i.test(text ?? '')) code = CARRIER_ERROR_CODES.COD_NOT_ALLOWED;
    const httpStatus =
      code === CARRIER_ERROR_CODES.UNAUTHORIZED
        ? HttpStatus.BAD_GATEWAY // lỗi cấu hình phía hệ thống, không phải lỗi quyền của người dùng
        : code === CARRIER_ERROR_CODES.ORDER_NOT_FOUND
          ? HttpStatus.NOT_FOUND
          : HttpStatus.UNPROCESSABLE_ENTITY;
    return this.error(code, text ?? ahamoveCode ?? 'Ahamove từ chối yêu cầu.', httpStatus, { ahamoveCode });
  }

  private error(code: CarrierErrorCode, message: string, status: HttpStatus, details?: Record<string, unknown>): AppException {
    return new AppException(code, message, status, { carrier: this.code, ...details });
  }
}

/** Địa chỉ theo mẫu Ahamove: "Số nhà Đường, Phường, Tỉnh/Thành, Việt Nam". */
export function ahamoveAddress(r: Pick<CarrierRecipient, 'address'>): string {
  const base = r.address.trim();
  return /việt nam$/i.test(base) ? base : `${base}, Việt Nam`;
}

/**
 * Body lỗi Ahamove (tài liệu chỉ ghi mã + mô tả, không ghi dạng JSON) → mã dạng CHỮ_HOA
 * đầu tiên tìm thấy ở các khoá code/title/message/error + câu mô tả.
 */
export function readAhamoveError(body: unknown): { code: string | null; text: string | null } {
  if (typeof body === 'string') {
    const code = /\b[A-Z][A-Z_]{3,}\b/.exec(body)?.[0] ?? null;
    return { code, text: body.trim() ? body.trim().slice(0, 300) : null };
  }
  if (typeof body !== 'object' || body === null) return { code: null, text: null };
  const record = body as Record<string, unknown>;
  const strings = ['code', 'title', 'error', 'message', 'description']
    .map((k) => record[k])
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  const code = strings.find((s) => /^[A-Z][A-Z_]+$/.test(s.trim()))?.trim() ?? null;
  const text = strings.find((s) => s.trim() !== code) ?? null;
  return { code, text };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);
}
