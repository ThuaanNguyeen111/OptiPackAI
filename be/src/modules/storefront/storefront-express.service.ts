import { BadRequestException, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  StorefrontOrder,
  StorefrontOrderDocument,
  StorefrontSetting,
  StorefrontSettingDocument,
  StorefrontShipment,
  StorefrontShipmentDocument,
  StorefrontProductVariant,
  StorefrontProductVariantDocument,
} from './schemas/storefront.schema';
import { DEFAULT_EXPRESS_WARDS } from './express-delivery-wards';
import {
  EXPRESS_SHIPPING_FEE,
  deliveryOptionsFor,
  expressUnavailableReason,
  fitsExpressPromise,
  isExpressLate,
  type DeliveryOptionView,
  type ExpressUnavailableReason,
} from './express-delivery.policy';
import { AhamoveAdapter } from '../carriers/adapters/ahamove.adapter';
import { CARRIER_ADAPTER, type CarrierAdapter } from '../carriers/carrier-adapter.interface';
import { estimateParcel, type EstimatedParcel, type EstimateItem } from './estimate-parcel.util';
import { AppException } from '../../common/exceptions/app-exception';
import { CARRIER_ERROR_CODES } from '../carriers/carriers.errors';
import { SF_ERROR_CODES, sfError } from './storefront.errors';

const SETTINGS_ID = 'express_delivery';
const DAY_MS = 24 * 60 * 60 * 1000;
/** 01/12/2026 — giữ báo giá của hãng theo địa chỉ 10 phút (khách đổi qua lại phường không gọi lại). */
const QUOTE_TTL_MS = 10 * 60 * 1000;
const STANDARD_CACHE_MAX = 500;
/** Hỏa tốc: cước xe máy tính theo quãng đường nên chỉ cần 1 kiện ước tính cố định. */
const ESTIMATE_PARCEL = { weight_g: 1000, length_cm: 30, width_cm: 20, height_cm: 10 };
/** Lỗi Ahamove nghĩa là "không giao hỏa tốc tới địa chỉ này" (khác lỗi mạng / cấu hình). */
const NOT_SERVED: readonly string[] = [
  CARRIER_ERROR_CODES.ROUTE_NOT_SUPPORTED,
  CARRIER_ERROR_CODES.INVALID_ADDRESS,
  CARRIER_ERROR_CODES.OUTSIDE_SERVICE_HOURS,
];

/** 01/12/2026 — báo giá hỏa tốc cho 1 địa chỉ. `listFeeVnd` = số khách trả. */
export interface ExpressQuote {
  listFeeVnd: number;
  reason: ExpressUnavailableReason | null;
  /** Cước Ahamove ước tính; null = không báo giá được, đang dùng mức cố định. */
  carrierFeeVnd: number | null;
}

export interface ExpressAddress {
  province?: string;
  ward?: string;
  street?: string;
  phone?: string;
  name?: string;
}

/** Cân, kích thước của 1 biến thể trong giỏ. */
export function estimateItemOf(
  variant: Pick<StorefrontProductVariant, 'weight_kg' | 'length_cm' | 'width_cm' | 'height_cm'>,
  quantity: number,
): EstimateItem {
  return { quantity, weightKg: variant.weight_kg ?? null, lengthCm: variant.length_cm ?? null, widthCm: variant.width_cm ?? null, heightCm: variant.height_cm ?? null };
}

export interface ExpressOrderRow {
  id: string;
  orderNumber: string;
  publicOrderId: number | null;
  recipientName: string;
  phone: string;
  ward: string;
  placedAt: Date | null;
  promisedDeliveryAt: Date | null;
  status: string;
  fulfillmentStatus: string;
  trackingStage: string | null;
  deliveredAt: Date | null;
  shipperName: string | null;
  shipperPhone: string | null;
  isLate: boolean;
}

/**
 * 29/10/2026 — Giao hỏa tốc phía website: danh sách phường (Admin sửa), báo các cách giao cho
 * trang thanh toán, danh sách đơn hỏa tốc cho Admin (kèm nhãn "Trễ").
 */
@Injectable()
export class StorefrontExpressService {
  private readonly logger = new Logger(StorefrontExpressService.name);
  private readonly standardCache = new Map<string, { at: number; feeVnd: number }>();
  private readonly quoteCache = new Map<string, { at: number; quote: ExpressQuote }>();

  constructor(
    @InjectModel(StorefrontSetting.name) private readonly settingModel: Model<StorefrontSettingDocument>,
    @InjectModel(StorefrontOrder.name) private readonly orderModel: Model<StorefrontOrderDocument>,
    @InjectModel(StorefrontShipment.name) private readonly shipmentModel: Model<StorefrontShipmentDocument>,
    // 01/12/2026 — báo giá hỏa tốc từ Ahamove. Optional: spec cũ dựng service bằng new → mức cố định.
    @Optional() private readonly ahamove?: AhamoveAdapter,
    // 25/12/2026 — báo giá giao thường (GHN) ngay ở trang thanh toán.
    @Optional() @Inject(CARRIER_ADAPTER) private readonly standardCarrier?: CarrierAdapter,
    @Optional() @InjectModel(StorefrontProductVariant.name) private readonly variantModel?: Model<StorefrontProductVariantDocument>,
  ) {}

  /**
   * 01/12/2026 — hỏa tốc cho 1 địa chỉ: vùng + giờ (danh sách phường) rồi hỏi Ahamove cước và thời
   * gian chạy từ kho. Không giao được / quá xa (> 3 giờ tính cả 1 giờ đóng gói) → `reason`.
   * Ahamove lỗi mạng / chưa cấu hình → mức cố định 45.000đ (không chặn khách đặt hàng).
   */
  async expressQuote(address: ExpressAddress, now: Date = new Date()): Promise<ExpressQuote> {
    const { wards } = await this.wards();
    const reason = expressUnavailableReason(address.province, address.ward, now, wards);
    if (reason) return { listFeeVnd: EXPRESS_SHIPPING_FEE, reason, carrierFeeVnd: null };
    if (!this.ahamove) return { listFeeVnd: EXPRESS_SHIPPING_FEE, reason: null, carrierFeeVnd: null };
    const street = address.street?.trim() ?? '';
    const key = [street, address.ward ?? '', address.province ?? ''].map((v) => v.trim().toLowerCase()).join('|');
    const cached = this.quoteCache.get(key);
    if (cached && now.getTime() - cached.at < QUOTE_TTL_MS) return cached.quote;
    let quote: ExpressQuote;
    try {
      const preview = await this.ahamove.previewShipment({
        client_order_code: 'AURELLE-QUOTE',
        recipient: {
          name: address.name?.trim() ? address.name.trim() : 'Khách hàng',
          phone: address.phone?.trim() ? address.phone.trim() : '0900000000',
          address: [street, address.ward, address.province].filter((v): v is string => !!v?.trim()).join(', '),
          ward_name: address.ward ?? '',
          province_name: address.province ?? '',
        },
        parcel: ESTIMATE_PARCEL,
        items: [],
        content: 'Báo giá hỏa tốc',
        cod_amount: 0,
      });
      const durationMs = preview.expected_delivery_at ? preview.expected_delivery_at.getTime() - Date.now() : null;
      quote = {
        listFeeVnd: Math.round(preview.fee.total),
        reason: fitsExpressPromise(durationMs) ? null : 'too_far',
        carrierFeeVnd: preview.fee.total,
      };
    } catch (error: unknown) {
      if (error instanceof AppException && NOT_SERVED.includes(error.errorCode)) {
        quote = { listFeeVnd: EXPRESS_SHIPPING_FEE, reason: 'outside_area', carrierFeeVnd: null };
      } else {
        this.logger.warn(`Không báo giá được Ahamove (${error instanceof Error ? error.message : String(error)}) — dùng phí hỏa tốc cố định.`);
        return { listFeeVnd: EXPRESS_SHIPPING_FEE, reason: null, carrierFeeVnd: null }; // không lưu: lần sau hỏi lại
      }
    }
    this.quoteCache.set(key, { at: now.getTime(), quote });
    return quote;
  }

  /**
   * 25/12/2026 — giá GHN cho giỏ hàng: cùng thông tin sẽ gửi khi tạo vận đơn (phường, tỉnh, cân nặng, tiền
   * thu hộ, giá trị hàng). Chỉ gửi phường + tỉnh: GHN tính phí theo phường, và số nhà gõ sai không làm hỏng
   * báo giá. null = chưa đủ địa chỉ hoặc GHN lỗi → nơi gọi dùng mức dự phòng, không chặn khách đặt hàng.
   */
  async standardQuote(address: ExpressAddress, parcel: EstimatedParcel, subtotal: number, now: Date = new Date()): Promise<number | null> {
    const ward = address.ward?.trim();
    const province = address.province?.trim();
    if (!this.standardCarrier || !ward || !province) return null;
    const key = ['ghn', ward.toLowerCase(), province.toLowerCase(), parcel.weight_g, parcel.length_cm, parcel.width_cm, parcel.height_cm, subtotal].join('|');
    const cached = this.standardCache.get(key);
    if (cached && now.getTime() - cached.at < QUOTE_TTL_MS) return cached.feeVnd;
    try {
      const preview = await this.standardCarrier.previewShipment({
        client_order_code: 'WEB-QUOTE',
        recipient: { name: 'Khách hàng', phone: '0900000000', address: `${ward}, ${province}`, ward_name: ward, province_name: province },
        parcel,
        items: [],
        content: 'Báo giá giao thường',
        cod_amount: subtotal,
        insurance_value: subtotal,
      });
      const feeVnd = Math.round(preview.fee.total);
      if (feeVnd <= 0) return null;
      if (this.standardCache.size >= STANDARD_CACHE_MAX) this.standardCache.clear();
      this.standardCache.set(key, { at: now.getTime(), feeVnd });
      return feeVnd;
    } catch (error: unknown) {
      this.logger.warn(`Không báo giá được giao thường (${error instanceof Error ? error.message : String(error)}) — dùng mức dự phòng.`);
      return null; // không lưu: lần sau hỏi lại
    }
  }

  /** `items` = "variantId:số lượng" cách nhau bằng dấu phẩy. */
  private async itemsOf(raw: string | undefined): Promise<EstimateItem[]> {
    const lines = (raw ?? '').split(',').flatMap((part) => {
      const [id = '', quantity = ''] = part.split(':');
      return Types.ObjectId.isValid(id) && Number(quantity) > 0 ? [{ id, quantity: Number(quantity) }] : [];
    });
    if (lines.length === 0 || !this.variantModel) return [];
    const variants = await this.variantModel.find({ _id: { $in: lines.map((l) => new Types.ObjectId(l.id)) } });
    return lines.flatMap((l) => {
      const variant = variants.find((v) => v._id.toString() === l.id);
      return variant ? [estimateItemOf(variant, l.quantity)] : [];
    });
  }

  /** Phường được giao hỏa tốc: Admin đã lưu thì dùng bản đó, chưa thì danh sách mặc định. */
  async wards(): Promise<{ wards: string[]; isDefault: boolean }> {
    const doc = await this.settingModel.findById(SETTINGS_ID).lean();
    if (doc?.express_wards?.length) return { wards: doc.express_wards, isDefault: false };
    return { wards: [...DEFAULT_EXPRESS_WARDS], isDefault: true };
  }

  async updateWards(input: string[]): Promise<{ wards: string[]; isDefault: boolean }> {
    const wards = [...new Set(input.map((w) => w.trim().replace(/\s+/g, ' ')).filter(Boolean))];
    if (wards.length === 0) {
      throw new BadRequestException(sfError(SF_ERROR_CODES.EXPRESS_WARDS_INVALID, 'Danh sách phường giao hỏa tốc không được rỗng.'));
    }
    await this.settingModel.updateOne({ _id: SETTINGS_ID }, { $set: { express_wards: wards } }, { upsert: true });
    return { wards, isDefault: false };
  }

  /** Quay về danh sách mặc định (xoá bản Admin đã lưu). */
  async resetWards(): Promise<{ wards: string[]; isDefault: boolean }> {
    await this.settingModel.deleteOne({ _id: SETTINGS_ID });
    return { wards: [...DEFAULT_EXPRESS_WARDS], isDefault: true };
  }

  async options(
    query: { province?: string; ward?: string; street?: string; subtotal?: number; items?: string },
    now: Date = new Date(),
  ): Promise<{ options: DeliveryOptionView[] }> {
    const { wards } = await this.wards();
    const address = { province: query.province, ward: query.ward, street: query.street };
    const [express, standardFeeVnd] = await Promise.all([
      this.expressQuote(address, now),
      this.itemsOf(query.items).then((items) => this.standardQuote(address, estimateParcel(items), query.subtotal ?? 0, now)),
    ]);
    return deliveryOptionsFor({ province: query.province, ward: query.ward, at: now, wards, express, standardFeeVnd });
  }

  /** Đơn hỏa tốc đặt trong `days` ngày gần nhất (mới → cũ), kèm shipper và nhãn trễ. */
  async listExpressOrders(days = 7, now: Date = new Date()): Promise<ExpressOrderRow[]> {
    const span = Math.min(Math.max(Math.floor(days), 1), 90);
    const orders = await this.orderModel
      .find({ delivery_option: 'express', created_at: { $gte: new Date(now.getTime() - span * DAY_MS) } })
      .sort({ created_at: -1 })
      .limit(500)
      .lean();
    const shipments = await this.shipmentModel
      .find({ order_id: { $in: orders.map((o) => o._id) } })
      .select('order_id shipper_name shipper_phone delivered_at')
      .lean();
    const byOrder = new Map(shipments.map((s) => [String(s.order_id), s]));
    return orders.map((o) => {
      const shipment = byOrder.get(String(o._id));
      const deliveredAt = shipment?.delivered_at ?? (o.fulfillment_status === 'delivered' ? o.fulfillment_updated_at : null);
      return {
        id: String(o._id),
        orderNumber: o.order_number,
        publicOrderId: o.public_order_id,
        recipientName: o.shipping_address_snapshot.recipient_name,
        phone: o.shipping_address_snapshot.phone,
        ward: o.shipping_address_snapshot.ward,
        placedAt: o.placed_at ?? o.created_at ?? null,
        promisedDeliveryAt: o.promised_delivery_at,
        status: o.status,
        fulfillmentStatus: o.fulfillment_status,
        trackingStage: o.tracking_stage,
        deliveredAt,
        shipperName: shipment?.shipper_name ?? null,
        shipperPhone: shipment?.shipper_phone ?? null,
        isLate: isExpressLate({ delivery_option: o.delivery_option, promised_delivery_at: o.promised_delivery_at, status: o.status, delivered_at: deliveredAt }, now),
      };
    });
  }
}
