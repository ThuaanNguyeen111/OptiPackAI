import { HttpStatus, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { mapWithConcurrency } from '../../common/utils/concurrency.util';
import { CARRIER_ADAPTER } from '../carriers/carrier-adapter.interface';
import type { CarrierAdapter } from '../carriers/carrier-adapter.interface';
import type {
  CarrierOrderCharges,
  CarrierParcel,
  CarrierPickShift,
  CarrierRecipient,
  CreateShipmentInput,
  CreateShipmentResult,
  CreateTripResult,
} from '../carriers/carrier.types';
import { openPickShifts } from '../carriers/utils/pick-shift.util';
import { buildCarrierRecipient } from '../carriers/utils/recipient-address.util';
import { CARRIER_ERROR_CODES } from '../carriers/carriers.errors';
import type { DemoRecipientValue } from '../carriers/utils/demo-recipient.util';
import { DemoRecipientService } from '../carriers/demo-recipient.service';
import { CarrierRegistry } from '../carriers/carrier-registry';
import { isStorefrontPlatform } from '../marketplace-integration/enums/platform.enum';
import { isMaskedValue } from '../orders/utils/vn-administrative-area.util';
import { notInParcelStatuses } from '../orders/order-sync-policy';
import { Order, OrderDocument } from '../orders/schemas/order.schema';
import type { ParcelInput, ParcelQuote, ServiceQuote } from './utils/shipping-cost.util';
import { volumetricWeightG } from './utils/shipping-cost.util';
import { mmToCm } from '../../common/utils/units';
import { chargesPerParcel, type ParcelCharge } from './utils/cod.util';

/** Số kiện hỏi hãng cùng lúc (tránh chạm giới hạn tần suất GHN). */
export const QUOTE_CONCURRENCY = 4;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Địa chỉ Coordinator sửa / bổ sung khi gửi hãng (đơn Lazada bị che). Rỗng = lấy từ đơn. */
export interface ToLocationInput {
  street?: string | null; // '' = cố ý bỏ số nhà
  ward_name?: string | null;
  province_name?: string | null;
  phone?: string | null;
}

/** Hãng + dịch vụ kiểu 'live' (rút gọn từ shipping_carriers). */
export interface LiveServiceRef {
  carrierCode: string;
  carrierName: string;
  volumetricDivisor: number;
  serviceCode: string;
  serviceName: string;
  serviceTypeId: number | null;
}

export interface ResolvedRecipient {
  recipient: CarrierRecipient;
  /** Giá trị hệ thống tự bổ sung (tỉnh mặc định, SĐT demo) — hiện cho Coordinator thấy. */
  assumptions: string[];
  /** 28/10/2026 — true khi địa chỉ là địa chỉ MÔ PHỎNG (đơn bị che, môi trường demo). */
  isDemo?: boolean;
  /** Số nhà gửi hãng lấy từ địa chỉ mô phỏng (không phải Coordinator nhập) → được tự bỏ khi GHN báo lệch phường. */
  demoStreetUsed?: boolean;
  /** Bản mô phỏng đã dùng (null khi địa chỉ thật). */
  demo?: DemoRecipientValue | null;
}

/** 28/10/2026 — địa chỉ gửi hãng của 1 đơn, để màn Giao hàng điền sẵn (GET /shipping/recipients/:groupId). */
export interface RecipientPreview {
  orderId: string;
  platformOrderId: string;
  platform: string;
  name: string;
  phone: string | null;
  street: string | null;
  wardName: string | null;
  provinceName: string | null;
  address: string | null;
  isDemo: boolean;
  demoSeq: number | null;
  assumptions: string[];
  /** Mã lỗi khi chưa dựng được địa chỉ (VD CARRIER_ADDRESS_INCOMPLETE) — Coordinator nhập tay. */
  errorCode: string | null;
  errorMessage: string | null;
}

/** Chuỗi có nội dung và không bị sàn che (`*`) → trả lại; ngược lại null. */
const usableText = (value: string | null | undefined): string | null => {
  const text = value?.trim();
  return text && !isMaskedValue(text) ? text : null;
};

export interface ParcelBookingInput {
  clientOrderCode: string;
  parcel: ParcelInput;
  service: LiveServiceRef;
  toLocation?: ToLocationInput | null;
  note?: string | null;
  /** Tiền thu hộ, giá trị khai và món của kiện này — lấy từ `chargesFor()`. */
  charge: ParcelCharge;
  /** AOFP-771 — ca lấy hàng; mọi kiện của một vận đơn gửi cùng ca. */
  pickShiftId?: number;
}

export interface ParcelBookingResult {
  carrierParcel: CarrierParcel;
  result: CreateShipmentResult;
  assumptions: string[];
}

/** AOFP-769 — một nhóm đơn trong chuyến hỏa tốc; mỗi kiện của nhóm là một điểm giao. */
export interface TripGroupInput {
  parcels: ParcelInput[];
  /** Mã kiện gửi hãng, cùng thứ tự `parcels`; xem trước thì bỏ trống. */
  clientOrderCodes?: string[];
}

export interface TripGroupQuote {
  quote: ServiceQuote;
  charges: ParcelCharge[];
  /** Tới điểm cuối của nhóm sau bao lâu kể từ lúc tài xế rời kho (giây). */
  arriveAfterS: number;
  /** Nhóm này làm chuyến dài thêm bao nhiêu giây so với khi chưa có nó; null = nhóm đầu chuyến. */
  extraS: number | null;
}

const VN_PHONE = /^0\d{9,10}$/;

/** Các trường tiền của đơn (không trải cả document Mongoose). */
const pickMoney = (o: OrderDocument): Pick<OrderDocument, 'platform' | 'payment_method' | 'total_amount' | 'short_shipped_amount'> => ({
  platform: o.platform,
  payment_method: o.payment_method,
  total_amount: o.total_amount,
  short_shipped_amount: o.short_shipped_amount,
});

/**
 * ===================================================================
 * C4 (14/10/2026) — cầu nối module `shipping` (báo giá theo kiện của Thi) với
 * module `carriers` (adapter GHN/mock của Thuận)
 * ===================================================================
 * - Báo giá hãng 'live' = gọi Preview CHO TỪNG KIỆN (kích thước thùng thật, cân
 *   thật/ước tính) → trả đúng khuôn `ServiceQuote` của shipping, để màn hình báo giá,
 *   chọn đề xuất, ghi cước lên kiện (`persistCosts`) dùng lại nguyên vẹn.
 * - Tạo vận đơn = gọi Create Order cho từng kiện (1 kiện = 1 đơn GHN).
 * - Đơn bị che (Lazada): bỏ phần `***`; thiếu tỉnh → `CARRIER_DEFAULT_PROVINCE`;
 *   SĐT bị che/sai → `CARRIER_DEMO_RECIPIENT_PHONE` (chỉ dùng ở môi trường demo).
 *   Mỗi giá trị tự bổ sung đều trả về trong `assumptions`.
 * Không ghi DB — ShipmentsService lo lưu kết quả.
 * ===================================================================
 */
@Injectable()
export class LiveCarrierService {
  private readonly logger = new Logger(LiveCarrierService.name);

  constructor(
    @Inject(CARRIER_ADAPTER) private readonly adapter: CarrierAdapter,
    @InjectModel(Order.name) private readonly orderModel: Model<OrderDocument>,
    private readonly configService: ConfigService,
    // 28/10/2026 — địa chỉ mô phỏng (chỉ đọc DB); optional để test cũ dựng service không cần.
    @Optional() private readonly demoRecipients?: DemoRecipientService,
    // 01/12/2026 — Ahamove (hỏa tốc) có adapter riêng; optional: test cũ chỉ có 1 adapter.
    @Optional() private readonly registry?: CarrierRegistry,
  ) {}

  /** 'ghn' | 'mock' | 'ahamove' — ghi lên vận đơn để biết đơn được tạo ở đâu. */
  adapterCodeFor(carrierCode: string | null | undefined): string {
    return this.adapterFor(carrierCode).code;
  }

  /** 01/12/2026 — adapter của hãng (mã trong shipping_carriers): AHAMOVE → Ahamove, còn lại → mặc định. */
  adapterFor(carrierCode: string | null | undefined): CarrierAdapter {
    return this.registry ? this.registry.forCarrier(carrierCode) : this.adapter;
  }

  private defaultProvince(): string | null {
    const v = this.configService.get<string>('carrier.defaultProvince')?.trim();
    if (!v) return null;
    return v;
  }

  private demoPhone(): string | null {
    const v = this.configService.get<string>('carrier.demoRecipientPhone')?.trim();
    if (!v) return null;
    return v;
  }

  /** 28/10/2026 — địa chỉ mô phỏng của đơn (tính lại từ dữ liệu, KHÔNG ghi DB), null nếu không dùng. */
  async demoRecipientOf(order: OrderDocument): Promise<DemoRecipientValue | null> {
    return this.demoRecipients ? this.demoRecipients.resolve(order) : null;
  }

  /** Báo giá / tạo vận đơn / xem trước đều đi qua đây: tính địa chỉ mô phỏng nếu cần rồi dựng địa chỉ. */
  async prepareRecipient(order: OrderDocument, toLocation?: ToLocationInput | null): Promise<ResolvedRecipient> {
    const demo = await this.demoRecipientOf(order);
    return this.resolveRecipient(order, toLocation, demo);
  }

  /**
   * GHN báo "To address conflict" (số nhà nằm ở phường khác) với địa chỉ MÔ PHỎNG → tự gửi lại
   * chỉ phường + tỉnh (dạng GHN đã nhận, kiểm 10/10/2026). Địa chỉ thật hoặc số nhà Coordinator
   * nhập thì KHÔNG tự bỏ — báo lỗi như cũ để người dùng sửa.
   */
  private async withDemoStreetFallback<T>(
    resolved: ResolvedRecipient,
    call: (recipient: CarrierRecipient) => Promise<T>,
  ): Promise<{ value: T; assumptions: string[] }> {
    try {
      return { value: await call(resolved.recipient), assumptions: resolved.assumptions };
    } catch (error: unknown) {
      const conflict = error instanceof AppException && error.errorCode === CARRIER_ERROR_CODES.ADDRESS_CONFLICT;
      if (!conflict || !resolved.demoStreetUsed) throw error;
      const r = resolved.recipient;
      const withoutStreet: CarrierRecipient = { ...r, address: [r.ward_name, r.province_name].join(', ') };
      return {
        value: await call(withoutStreet),
        assumptions: [
          ...resolved.assumptions,
          `GHN báo số nhà mô phỏng không thuộc ${r.ward_name} — đã gửi lại chỉ phường + tỉnh.`,
        ],
      };
    }
  }

  /** 25/12/2026 — tiền ship khách trả của các đơn website: tổng đơn trừ tiền hàng. null = có đơn sàn khác. */
  async customerShippingOf(orderIds: readonly string[]): Promise<number | null> {
    const ids = [...new Set(orderIds)].filter((id) => Types.ObjectId.isValid(id));
    const orders = await this.orderModel.find({ _id: { $in: ids } }).select('platform total_amount items.unit_price items.quantity').lean();
    if (orders.length === 0 || orders.some((o) => !isStorefrontPlatform(o.platform))) return null;
    return orders.reduce((sum, o) => sum + Math.max(0, o.total_amount - o.items.reduce((goods, i) => goods + i.unit_price * i.quantity, 0)), 0);
  }

  async loadOrder(orderId: string): Promise<OrderDocument> {
    const order = Types.ObjectId.isValid(orderId) ? await this.orderModel.findById(orderId) : null;
    if (!order) {
      throw new AppException('ORD_NOT_FOUND', `Không tìm thấy đơn ${orderId} của kiện.`, HttpStatus.NOT_FOUND, { orderId });
    }
    return order;
  }

  /** Địa chỉ gửi hãng cho 1 đơn: ưu tiên giá trị Coordinator nhập → dữ liệu đơn → mặc định demo. */
  resolveRecipient(
    order: OrderDocument,
    toLocation?: ToLocationInput | null,
    demo?: DemoRecipientValue | null,
  ): ResolvedRecipient {
    if (demo) return this.resolveDemoRecipient(order, demo, toLocation);
    const assumptions: string[] = [];
    const r = order.recipient;
    const usable = (v: string | null | undefined): boolean => !!v?.trim() && !isMaskedValue(v);
    let province = toLocation?.province_name ?? undefined;
    if (!usable(province) && !usable(r.province_name)) {
      const fallback = this.defaultProvince();
      if (fallback) {
        province = fallback;
        assumptions.push(`Đơn không có tỉnh (bị che) — dùng tỉnh mặc định "${fallback}" (CARRIER_DEFAULT_PROVINCE).`);
      }
    }
    const recipient = buildCarrierRecipient(
      {
        full_name: r.full_name,
        phone: r.phone,
        address_line1: r.address_line1,
        province_name: r.province_name ?? null,
        district_name: r.district_name ?? null,
        // Lazada: phường mới nằm ở `city` khi ward_name bị che.
        ward_name: usable(r.ward_name) ? r.ward_name : r.city,
      },
      {
        ...(toLocation?.street !== undefined && toLocation.street !== null ? { street: toLocation.street } : {}),
        ...(toLocation?.ward_name ? { ward_name: toLocation.ward_name } : {}),
        ...(province ? { province_name: province } : {}),
      },
    );
    const overridePhone = toLocation?.phone?.trim();
    if (overridePhone) {
      recipient.phone = overridePhone;
    } else if (!VN_PHONE.test(recipient.phone.replace(/\s+/g, ''))) {
      const demo = this.demoPhone();
      if (demo) {
        recipient.phone = demo;
        assumptions.push(`SĐT người nhận bị che/không hợp lệ — dùng SĐT demo ${demo} (CARRIER_DEMO_RECIPIENT_PHONE).`);
      }
    }
    if (!recipient.name.trim() || isMaskedValue(recipient.name)) {
      // GHN nhận tên có dấu *, nhưng nhãn in rõ ràng hơn khi ghi chú nguồn.
      recipient.name = recipient.name.trim() ? recipient.name : 'Khách hàng';
    }
    return { recipient, assumptions };
  }

  /**
   * 28/10/2026 — dựng địa chỉ từ bản MÔ PHỎNG (cả bộ: số nhà + phường + tỉnh + SĐT, không trộn
   * với phường thật của sàn để tránh GHN báo lệch). Giá trị Coordinator nhập vẫn được ưu tiên.
   * Tên người nhận giữ nguyên tên (bị che) của sàn.
   */
  private resolveDemoRecipient(
    order: OrderDocument,
    demo: DemoRecipientValue,
    toLocation?: ToLocationInput | null,
  ): ResolvedRecipient {
    const streetOverride = toLocation?.street !== undefined && toLocation.street !== null;
    const recipient = buildCarrierRecipient(
      {
        full_name: order.recipient.full_name,
        phone: demo.phone,
        address_line1: demo.street,
        province_name: demo.province_name,
        district_name: null,
        ward_name: demo.ward_name,
      },
      {
        ...(streetOverride ? { street: toLocation.street ?? '' } : {}),
        ...(toLocation?.ward_name ? { ward_name: toLocation.ward_name } : {}),
        ...(toLocation?.province_name ? { province_name: toLocation.province_name } : {}),
      },
    );
    const overridePhone = toLocation?.phone?.trim();
    if (overridePhone) recipient.phone = overridePhone;
    if (!recipient.name.trim()) recipient.name = 'Khách hàng';
    return {
      recipient,
      assumptions: [
        `Đơn bị che địa chỉ — dùng địa chỉ mô phỏng #${String(demo.seq)}: ${demo.street}, ${demo.ward_name}, ${demo.province_name}, SĐT ${demo.phone} (chỉ môi trường demo).`,
      ],
      isDemo: true,
      demoStreetUsed: !streetOverride,
      demo,
    };
  }

  /** 28/10/2026 — các đơn còn giao được của nhóm (bỏ đơn đã hủy/không đóng được), cũ trước. */
  async previewRecipientsForGroup(groupId: Types.ObjectId): Promise<RecipientPreview[]> {
    const orders = await this.orderModel
      .find({ consolidated_group_id: groupId, status: { $nin: notInParcelStatuses() } })
      .sort({ created_at: 1 });
    return this.previewRecipients(orders);
  }

  /** 28/10/2026 — địa chỉ gửi hãng của từng đơn trong nhóm, để màn Giao hàng điền sẵn. */
  async previewRecipients(orders: OrderDocument[]): Promise<RecipientPreview[]> {
    const out: RecipientPreview[] = [];
    for (const order of orders) {
      const base = {
        orderId: String(order._id),
        platformOrderId: order.platform_order_id,
        platform: order.platform,
      };
      try {
        const resolved = await this.prepareRecipient(order);
        const r = resolved.recipient;
        const demo = resolved.demo ?? null;
        out.push({
          ...base,
          name: r.name,
          phone: r.phone,
          street: demo ? demo.street : usableText(order.recipient.address_line1),
          wardName: r.ward_name,
          provinceName: r.province_name,
          address: r.address,
          isDemo: resolved.isDemo === true,
          demoSeq: demo?.seq ?? null,
          assumptions: resolved.assumptions,
          errorCode: null,
          errorMessage: null,
        });
      } catch (error: unknown) {
        if (!(error instanceof AppException)) throw error;
        out.push({
          ...base,
          name: order.recipient.full_name,
          phone: null,
          street: null,
          wardName: null,
          provinceName: null,
          address: null,
          isDemo: false,
          demoSeq: null,
          assumptions: [],
          errorCode: error.errorCode,
          errorMessage: error.message,
        });
      }
    }
    return out;
  }

  /**
   * Kiện của kế hoạch đóng gói → kích thước/cân gửi hãng. Ranh giới đổi đơn vị phía hãng:
   * GHN nhận cân g (lấy thẳng từ *_g) và cạnh cm số nguyên (mm của kế hoạch → cm, làm tròn lên).
   */
  toCarrierParcel(p: ParcelInput): CarrierParcel {
    const cm = (mm: number): number => Math.max(1, Math.ceil(mmToCm(mm)));
    return {
      weight_g: Math.max(1, Math.ceil(p.actualG)),
      length_cm: cm(p.outer.length_mm),
      width_cm: cm(p.outer.width_mm),
      height_cm: cm(p.outer.height_mm),
    };
  }

  /**
   * Tiền thu hộ + giá trị khai + món của từng kiện (cùng thứ tự `parcels`). Báo giá và tạo
   * vận đơn dùng CHUNG hàm này. `bookedCod[i]` = tiền kiện i đang thu ở hãng; null = kiện chưa có mã.
   */
  async chargesFor(
    parcels: Pick<ParcelInput, 'orderId' | 'orderIds' | 'parcelNo' | 'contents'>[],
    bookedCod: (number | null)[] = [],
    known = new Map<string, OrderDocument>(),
  ): Promise<ParcelCharge[]> {
    const lines = parcels.map((p) => ({
      parcelNo: p.parcelNo,
      orderIds: p.orderIds?.length ? p.orderIds : [p.orderId ?? ''],
      contents: p.contents ?? [],
    }));
    const ids = [...new Set(lines.flatMap((l) => l.orderIds))];
    const orders = new Map(await Promise.all(ids.map(async (id) => [id, known.get(id) ?? (await this.loadOrder(id))] as const)));
    return chargesPerParcel(
      lines,
      new Map([...orders].map(([id, o]) => {
        // Món của kiện từng giao thất bại, thất lạc vẫn tính tiền: kiện đó có thể đang được giao lại.
        const packable = o.items.filter((i) => !notInParcelStatuses().includes(i.status));
        return [id, { ...pickMoney(o), items: packable }];
      })),
      bookedCod,
    );
  }

  /**
   * Báo giá 1 dịch vụ hãng cho các kiện (Preview — KHÔNG tạo vận đơn). Lỗi của bất kỳ
   * kiện nào ném ra nguyên AppException của adapter (VD CARRIER_ADDRESS_CONFLICT).
   */
  async quoteParcels(service: LiveServiceRef, parcels: ParcelInput[], toLocation?: ToLocationInput | null): Promise<ServiceQuote> {
    // (14/10/2026) Đọc mỗi đơn 1 lần rồi hỏi hãng SONG SONG (tối đa QUOTE_CONCURRENCY kiện
    // cùng lúc) — trước đây tuần tự từng kiện, nhóm nhiều kiện vượt timeout 12 s của FE.
    const orderIds = [...new Set(parcels.map((p) => p.orderId ?? ''))];
    const loaded = await Promise.all(orderIds.map((id) => this.loadOrder(id)));
    const orders = new Map<string, OrderDocument>();
    orderIds.forEach((id, i) => {
      const o = loaded[i];
      if (o) orders.set(id, o);
    });
    // 28/10/2026 — dựng địa chỉ MỖI ĐƠN 1 lần (địa chỉ mô phỏng cần đọc DB) trước khi hỏi
    // hãng song song, để các kiện cùng đơn không đọc lại nhiều lần.
    const recipients = new Map<string, ResolvedRecipient>();
    for (const [id, order] of orders) recipients.set(id, await this.prepareRecipient(order, toLocation));
    const assumptions = new Set<string>();
    const charges = await this.chargesFor(parcels, [], orders);
    const results = await mapWithConcurrency(parcels, QUOTE_CONCURRENCY, async (p, idx) => {
      const order = orders.get(p.orderId ?? '') ?? (await this.loadOrder(p.orderId ?? ''));
      const resolved = recipients.get(p.orderId ?? '') ?? (await this.prepareRecipient(order, toLocation));
      const carrierParcel = this.toCarrierParcel(p);
      const { value: preview, assumptions: a } = await this.withDemoStreetFallback(resolved, (recipient) =>
        this.adapterFor(service.carrierCode).previewShipment({
          client_order_code: `Q-${order.platform_order_id}-${String(p.cartonIndex)}`.slice(0, 50),
          recipient,
          parcel: carrierParcel,
          items: charges[idx]?.items ?? [],
          content: `Đơn ${order.platform_order_id}`.slice(0, 200),
          cod_amount: charges[idx]?.codAmount ?? 0,
          insurance_value: charges[idx]?.goodsValue ?? 0,
          ...(service.serviceTypeId !== null ? { service_type_id: service.serviceTypeId } : {}),
        }),
      );
      const volumetricG = volumetricWeightG(p.outer, service.volumetricDivisor);
      const quote: ParcelQuote = {
        orderId: p.orderId,
        ...(p.orderIds ? { orderIds: p.orderIds } : {}),
        cartonIndex: p.cartonIndex,
        ...(p.parcelNo !== undefined ? { parcelNo: p.parcelNo } : {}),
        actualG: p.actualG,
        volumetricG,
        chargeableG: Math.max(Math.ceil(p.actualG), volumetricG),
        costVnd: preview.fee.total,
      };
      return { quote, assumptions: a, eta: preview.expected_delivery_at?.getTime() ?? 0 };
    });
    const quoted = results.map((r) => r.quote);
    for (const r of results) for (const x of r.assumptions) assumptions.add(x);
    const latestEta = results.reduce((m, r) => Math.max(m, r.eta), 0);
    const etaDays = latestEta > 0 ? Math.max(1, Math.ceil((latestEta - Date.now()) / DAY_MS)) : 2;
    return {
      carrierCode: service.carrierCode,
      carrierName: service.carrierName,
      serviceCode: service.serviceCode,
      serviceName: service.serviceName,
      etaMinDays: etaDays,
      etaMaxDays: etaDays,
      parcels: quoted,
      totalChargeableG: quoted.reduce((s, q) => s + q.chargeableG, 0),
      totalCostVnd: quoted.reduce((s, q) => s + q.costVnd, 0),
      isSample: false,
      isLive: true,
      unavailableReason: null,
      assumptions: [...assumptions],
    };
  }

  /** Tạo vận đơn ở hãng cho 1 kiện (gọi lại cùng clientOrderCode an toàn — hãng trả đơn cũ). */
  /** AOFP-771 — ca còn nhận được của hãng; hãng không có ca trả mảng rỗng. */
  async listPickShifts(carrierCode: string): Promise<CarrierPickShift[]> {
    const adapter = this.adapterFor(carrierCode);
    if (typeof adapter.listPickShifts !== 'function') return [];
    return openPickShifts(await adapter.listPickShifts(), new Date());
  }

  /** 25/12/2026 — phí hãng đã tính cho 1 vận đơn; null = hãng không cho tra. */
  async orderCharges(carrierCode: string, carrierOrderCode: string): Promise<CarrierOrderCharges | null> {
    const adapter = this.adapterFor(carrierCode);
    return typeof adapter.getOrderCharges === 'function' ? adapter.getOrderCharges(carrierOrderCode) : null;
  }

  /** Các điểm giao gửi hãng của một nhóm (mỗi kiện một điểm). */
  private async tripStops(group: TripGroupInput): Promise<{ stops: CreateShipmentInput[]; charges: ParcelCharge[]; assumptions: string[] }> {
    const charges = await this.chargesFor(group.parcels);
    const assumptions: string[] = [];
    const stops: CreateShipmentInput[] = [];
    for (const [i, p] of group.parcels.entries()) {
      const order = await this.loadOrder(p.orderId ?? '');
      const resolved = await this.prepareRecipient(order);
      assumptions.push(...resolved.assumptions);
      stops.push({
        client_order_code: group.clientOrderCodes?.[i] ?? `Q-${order.platform_order_id}-${String(p.cartonIndex)}`.slice(0, 50),
        recipient: resolved.recipient,
        parcel: this.toCarrierParcel(p),
        items: charges[i]?.items ?? [],
        content: `Đơn ${order.platform_order_id}`.slice(0, 200),
        cod_amount: charges[i]?.codAmount ?? 0,
        insurance_value: charges[i]?.goodsValue ?? 0,
      });
    }
    return { stops, charges, assumptions: [...new Set(assumptions)] };
  }

  /**
   * AOFP-769 — ước tính một chuyến ghé các nhóm theo đúng thứ tự gửi vào. Hỏi hãng lộ trình kho → nhóm 1,
   * kho → nhóm 1 → nhóm 2, …: hiệu hai lần liền nhau là số phút nhóm đó làm chuyến dài thêm, nên không cần
   * toạ độ hay dịch vụ bản đồ riêng. Cước cả chuyến chia đều cho các kiện (phần lẻ dồn vào kiện đầu).
   */
  async quoteTrip(service: LiveServiceRef, groups: TripGroupInput[]): Promise<{ groups: TripGroupQuote[]; totalVnd: number }> {
    const adapter = this.adapterFor(service.carrierCode);
    if (!adapter.estimateTrip) throw this.tripNotSupported(service.carrierName);
    const estimateTrip = adapter.estimateTrip.bind(adapter);
    const built = await Promise.all(groups.map((g) => this.tripStops(g)));
    const legs = await mapWithConcurrency(groups, QUOTE_CONCURRENCY, (_, i) => estimateTrip(built.slice(0, i + 1).flatMap((b) => b.stops)));
    const totalVnd = legs.at(-1)?.total_vnd ?? 0;
    const pointCount = built.reduce((sum, b) => sum + b.stops.length, 0);
    const share = pointCount > 0 ? Math.floor(totalVnd / pointCount) : 0;
    let remainder = totalVnd - share * pointCount;
    const out = groups.map((g, i): TripGroupQuote => {
      const parcels = g.parcels.map((p): ParcelQuote => {
        const volumetricG = volumetricWeightG(p.outer, service.volumetricDivisor);
        const costVnd = share + remainder;
        remainder = 0;
        return {
          orderId: p.orderId,
          ...(p.orderIds ? { orderIds: p.orderIds } : {}),
          cartonIndex: p.cartonIndex,
          ...(p.parcelNo !== undefined ? { parcelNo: p.parcelNo } : {}),
          actualG: p.actualG,
          volumetricG,
          chargeableG: Math.max(Math.ceil(p.actualG), volumetricG),
          costVnd,
        };
      });
      const arriveAfterS = legs[i]?.duration_s ?? 0;
      return {
        arriveAfterS,
        extraS: i === 0 ? null : arriveAfterS - (legs[i - 1]?.duration_s ?? 0),
        charges: built[i]?.charges ?? [],
        quote: {
          carrierCode: service.carrierCode,
          carrierName: service.carrierName,
          serviceCode: service.serviceCode,
          serviceName: service.serviceName,
          etaMinDays: 1,
          etaMaxDays: 1,
          parcels,
          totalChargeableG: parcels.reduce((sum, q) => sum + q.chargeableG, 0),
          totalCostVnd: parcels.reduce((sum, q) => sum + q.costVnd, 0),
          isSample: false,
          isLive: true,
          unavailableReason: null,
          assumptions: built[i]?.assumptions ?? [],
        },
      };
    });
    return { groups: out, totalVnd };
  }

  /** AOFP-769 — đặt một đơn hãng cho cả chuyến. Mã điểm giao trả về phẳng theo thứ tự nhóm, rồi kiện. */
  async bookTrip(service: LiveServiceRef, groups: TripGroupInput[], note?: string | null): Promise<CreateTripResult> {
    const adapter = this.adapterFor(service.carrierCode);
    if (!adapter.createTrip) throw this.tripNotSupported(service.carrierName);
    const built = await Promise.all(groups.map((g) => this.tripStops(g)));
    const result = await adapter.createTrip(built.flatMap((b) => b.stops), note ?? undefined);
    this.logger.log(`Đã tạo chuyến ${this.adapterCodeFor(service.carrierCode)} ${result.trip_order_code}: ${String(result.stop_order_codes.length)} điểm giao.`);
    return result;
  }

  private tripNotSupported(carrierName: string): AppException {
    return new AppException(CARRIER_ERROR_CODES.NOT_SUPPORTED, `${carrierName} không nhận đơn nhiều điểm giao.`, HttpStatus.BAD_REQUEST);
  }

  async bookParcel(input: ParcelBookingInput): Promise<ParcelBookingResult> {
    const order = await this.loadOrder(input.parcel.orderId ?? '');
    const resolved = await this.prepareRecipient(order, input.toLocation);
    const carrierParcel = this.toCarrierParcel(input.parcel);
    const { value: result, assumptions } = await this.withDemoStreetFallback(resolved, (recipient) =>
      this.adapterFor(input.service.carrierCode).createShipment({
        client_order_code: input.clientOrderCode,
        recipient,
        parcel: carrierParcel,
        items: input.charge.items,
        content: `Đơn ${order.platform_order_id}`.slice(0, 200),
        cod_amount: input.charge.codAmount,
        insurance_value: input.charge.goodsValue,
        ...(input.note ? { note: input.note.slice(0, 500) } : {}),
        ...(input.service.serviceTypeId !== null ? { service_type_id: input.service.serviceTypeId } : {}),
        ...(input.pickShiftId !== undefined ? { pick_shift_id: input.pickShiftId } : {}),
      }),
    );
    this.logger.log(`Đã tạo vận đơn hãng ${this.adapterCodeFor(input.service.carrierCode)} ${result.carrier_order_code} cho ${input.clientOrderCode}.`);
    return { carrierParcel, result, assumptions };
  }
}
