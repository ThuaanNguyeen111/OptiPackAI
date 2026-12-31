import { GroupFulfillmentStatus } from '../order-groups/enums/group-fulfillment-status.enum';
import { mapGhnStatus } from './carrier-status.util';
import { DeliveryFailureReason } from './enums/delivery-failure-reason.enum';
import { ShipmentStatus } from './enums/shipment-status.enum';

/**
 * Kiện giao thất bại đã về kho còn nguyên: giao lại nguyên kiện hay nhập lại kho. Hàm thuần, không đụng DB.
 *
 * Phí (Việt chốt 31/12/2026): mỗi lần giao hỏng do khách thì khách trả thêm một lượt phí giao,
 * bằng phí giao lúc đặt; do hãng hoặc shop thì shop trả. Không thu của khách phí chuyến về.
 */

export type FeePayer = 'customer' | 'shop';

const CUSTOMER_REASONS: readonly DeliveryFailureReason[] = [
  DeliveryFailureReason.CUSTOMER_UNREACHABLE,
  DeliveryFailureReason.CUSTOMER_RESCHEDULED,
  DeliveryFailureReason.CUSTOMER_REFUSED,
  DeliveryFailureReason.WRONG_ADDRESS,
];

export function redeliveryPayer(reason: DeliveryFailureReason): FeePayer {
  return CUSTOMER_REASONS.includes(reason) ? 'customer' : 'shop';
}

/** Kiện đã về kho đang ở đâu: chờ chọn cách xử lý, hoặc đã chọn nhập lại kho. null = còn trên đường. */
export const PARCEL_BACK_STATES = ['waiting', 'restock'] as const;
export type ParcelBackState = (typeof PARCEL_BACK_STATES)[number];

interface ParcelLike {
  carrier_status?: string | null;
  lost_confirmed_at?: Date | null;
  back_state?: ParcelBackState | null;
}

/** Kiện nằm trong kho chứ không còn trên đường. */
export function parcelIsBack(p: ParcelLike): boolean {
  return p.back_state === 'waiting' || p.back_state === 'restock';
}

/**
 * Nhóm đơn kết thúc thế nào khi mọi kiện đã ngã ngũ. Còn kiện trên đường hoặc chờ chọn cách
 * xử lý → null (nhóm vẫn "đã giao vận"). Khách nhận được ít nhất một kiện thì nhóm là "đã giao".
 */
export function groupOutcomeOf(parcels: readonly ParcelLike[]): GroupFulfillmentStatus.DELIVERED | GroupFulfillmentStatus.RETURNED | null {
  const rest = parcels.filter((p) => !p.lost_confirmed_at);
  if (rest.length === 0) return null;
  const delivered = (p: ParcelLike): boolean => !parcelIsBack(p) && mapGhnStatus(p.carrier_status ?? '') === ShipmentStatus.DELIVERED;
  if (rest.some((p) => p.back_state === 'waiting' || (!parcelIsBack(p) && !delivered(p)))) return null;
  return rest.some(delivered) ? GroupFulfillmentStatus.DELIVERED : GroupFulfillmentStatus.RETURNED;
}

export interface CollectInput {
  /** Phần tiền đơn shipper thu ở kiện này (hàng và phí giao lúc đặt); đơn đã trả trước = 0. */
  shareVnd: number;
  /** Phí các lần giao lại trước khách phải trả, cộng dồn. */
  extraVnd: number;
  /** Phí của lượt giao sắp tạo. */
  feeVnd: number;
  reason: DeliveryFailureReason;
}

/** Tiền shipper thu của khách ở lần giao sắp tới. */
export function collectTotal(input: CollectInput): { payer: FeePayer; addedVnd: number; totalVnd: number } {
  const payer = redeliveryPayer(input.reason);
  const addedVnd = payer === 'customer' ? input.feeVnd : 0;
  return { payer, addedVnd, totalVnd: input.shareVnd + input.extraVnd + addedVnd };
}

/** Phần tiền đơn trong `cod_amount`, đã bỏ phí giao lại. */
export function shareOfCod(p: { cod_amount?: number | null; extra_fee_vnd?: number | null }): number {
  return Math.max(0, (p.cod_amount ?? 0) - (p.extra_fee_vnd ?? 0));
}
