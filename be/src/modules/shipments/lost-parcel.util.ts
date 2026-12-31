import { ShipmentStatus } from './enums/shipment-status.enum';
import { aggregateCarrierStatus, carrierParcelHasOrder, mapGhnStatus } from './carrier-status.util';
import { parcelIsBack, type ParcelBackState } from './redelivery.util';

/**
 * Hãng làm mất / hỏng kiện: hàm thuần, không đụng DB.
 *
 * Kiện đã được Điều phối xác nhận mất không còn được tính vào trạng thái vận đơn: các kiện còn lại
 * giao xong thì vận đơn giao xong, mất hết thì vận đơn kết thúc ở "mất hàng".
 */

/** Hãng báo các trạng thái này thì hàng không tới tay khách nữa. `exception` còn đi tiếp được nên không tính. */
export const LOST_CARRIER_STATUSES: readonly string[] = ['lost', 'damage', 'scrap'];

interface ParcelLike {
  order_id?: unknown;
  order_ids?: readonly unknown[] | null;
  carrier_status?: string | null;
  lost_confirmed_at?: Date | null;
  back_state?: ParcelBackState | null;
}

/** Mã phần mất của một đơn trong một kiện; website và OptiPack dùng chung mã này. */
export function lossIdOf(shipmentCode: string, parcelNo: number, orderId: unknown): string {
  return `${shipmentCode}.${String(parcelNo)}.${String(orderId)}`;
}

/** Kiện này Điều phối xác nhận mất được không. */
export function canConfirmLost(p: ParcelLike): boolean {
  return !p.lost_confirmed_at && LOST_CARRIER_STATUSES.includes(p.carrier_status ?? '');
}

export function withoutLost<T extends ParcelLike>(parcels: readonly T[]): T[] {
  return parcels.filter((p) => !p.lost_confirmed_at);
}

/**
 * Trạng thái vận đơn khi bỏ các kiện đã xác nhận mất; mất hết → `lost`. Kiện đã về kho không còn
 * trên đường nên vận đơn đi theo các kiện còn lại; không còn kiện nào đang đi → `returned_to_warehouse`.
 */
export function shipmentStatusWithoutLost(parcels: readonly ParcelLike[]): ShipmentStatus | null {
  if (parcels.length === 0) return null;
  const rest = withoutLost(parcels);
  if (rest.length === 0) return ShipmentStatus.LOST;
  const onTheWay = rest.filter((p) => !parcelIsBack(p));
  if (onTheWay.length === 0) return ShipmentStatus.RETURNED_TO_WAREHOUSE;
  const status = aggregateCarrierStatus(onTheWay.map((p) => p.carrier_status ?? null));
  return status === ShipmentStatus.DELIVERED && onTheWay.length < rest.length ? ShipmentStatus.RETURNED_TO_WAREHOUSE : status;
}

/**
 * Trạng thái báo khách của một đơn: theo các kiện còn trên đường tới khách. Kiện đang quay về
 * không kéo cả đơn thành "đang hoàn" khi kiện khác của đơn vẫn được giao.
 */
export function customerStatusOfOrder(parcels: readonly ParcelLike[], orderId: string): ShipmentStatus | null {
  const own = withoutLost(parcels).filter((p) => carrierParcelHasOrder(p, orderId));
  const toCustomer = own.filter((p) => mapGhnStatus(p.carrier_status ?? '') !== ShipmentStatus.RETURNING_TO_WAREHOUSE);
  return aggregateCarrierStatus((toCustomer.length > 0 ? toCustomer : own).map((p) => p.carrier_status ?? null));
}

/** open = chưa ngã ngũ; refused = mất và khách không nhận nữa. */
export type OrderPartState = 'open' | 'received' | 'returning' | 'returned' | 'refused';

export interface SkuQuantity {
  sku: string;
  quantity: number;
}

export interface OrderPart {
  state: OrderPartState;
  items: SkuQuantity[];
  /** Tiền của đơn nằm ở phần này (đơn COD: hãng thu ở kiện này). */
  amount: number;
  /** Phí các lần giao hỏng khách trả thêm ở phần này. */
  extra?: number;
}

export interface OrderOutcome {
  status: 'delivered' | 'shipped_back' | 'returned' | 'lost_canceled';
  /** Chỉ có khi khách nhận được một phần: số nhận được theo SKU (kể cả 0) và số tiền đã trả. */
  partial?: { received: SkuQuantity[]; collected: number; reason: string | null };
}

/**
 * Kết cục của một đơn khi mọi phần đã ngã ngũ; còn phần nào đang đi / chờ khách trả lời → null.
 * `sent` = hàng đã xuất kho lần đầu cho đơn; `parts` gồm cả các lần gửi lại.
 */
export function settleOrder(sent: SkuQuantity[], parts: OrderPart[]): OrderOutcome | null {
  if (parts.length === 0 || parts.some((p) => p.state === 'open')) return null;
  // Đã nhận một phần mà phần kia còn quay về: chưa kết luận được, về kho rồi còn có thể giao lại.
  if (parts.some((p) => p.state === 'received') && parts.some((p) => p.state === 'returning')) return null;
  const received = new Map<string, number>();
  let collected = 0;
  for (const part of parts) {
    if (part.state !== 'received') continue;
    collected += part.amount;
    for (const i of part.items) received.set(i.sku, (received.get(i.sku) ?? 0) + i.quantity);
  }
  if (received.size === 0) {
    if (parts.some((p) => p.state === 'returning')) return { status: 'shipped_back' };
    return { status: parts.some((p) => p.state === 'returned') ? 'returned' : 'lost_canceled' };
  }
  const expected = new Map<string, number>();
  for (const i of sent) expected.set(i.sku, (expected.get(i.sku) ?? 0) + i.quantity);
  if ([...expected].every(([sku, quantity]) => (received.get(sku) ?? 0) >= quantity)) return { status: 'delivered' };
  return {
    status: 'delivered',
    partial: {
      received: [...expected.keys()].map((sku) => ({ sku, quantity: received.get(sku) ?? 0 })),
      collected,
      reason: parts.some((p) => p.state === 'refused')
        ? 'Phần còn lại bị hãng vận chuyển làm mất và bạn không nhận gửi lại.'
        : parts.some((p) => p.state === 'returned' || p.state === 'returning')
          ? 'Phần còn lại giao không thành công và đã quay về cửa hàng.'
          : 'Phần còn lại shop không còn đủ hàng để gửi lại.',
    },
  };
}
