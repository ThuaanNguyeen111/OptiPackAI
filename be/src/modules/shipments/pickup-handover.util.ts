import { mapGhnStatus } from './carrier-status.util';
import { ShipmentStatus } from './enums/shipment-status.enum';

/** AOFP-771 — lý do một kiện chưa bàn giao được cho hãng khi tài xế tới. */
export const HANDOVER_MISSING_REASONS = ['not_found', 'label_damaged', 'carrier_refused'] as const;
export type HandoverMissingReason = (typeof HANDOVER_MISSING_REASONS)[number];

export const HANDOVER_MISSING_LABELS: Record<HandoverMissingReason, string> = {
  not_found: 'không tìm thấy',
  label_damaged: 'hỏng nhãn',
  carrier_refused: 'hãng từ chối',
};

export interface HandoverParcelState {
  carrier_order_code?: string | null;
  carrier_status?: string | null;
  handed_over_at?: Date | null;
}

/** Kiện đã có mã hãng, chưa huỷ và hãng chưa báo đã lấy. */
export function parcelAtShop(parcel: HandoverParcelState): boolean {
  if (!parcel.carrier_order_code || parcel.carrier_status === 'cancel') return false;
  return mapGhnStatus(parcel.carrier_status ?? 'ready_to_pick') === ShipmentStatus.AWAITING_PICKUP;
}

/** Còn ở kho và chưa ghi nhận bàn giao — chỉ những kiện này bàn giao, đổi ca hay báo quá ca được. */
export function parcelAwaitingHandover(parcel: HandoverParcelState): boolean {
  return parcelAtShop(parcel) && !parcel.handed_over_at;
}
