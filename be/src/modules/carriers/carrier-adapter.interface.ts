import {
  CalculateFeeInput,
  CancelShipmentResult,
  CarrierCode,
  CarrierFeeBreakdown,
  CarrierLabel,
  CarrierOrderCharges,
  CarrierOrderDetail,
  CarrierPickShift,
  CarrierService,
  CarrierTripEstimate,
  CreateShipmentInput,
  CreateShipmentResult,
  CreateTripResult,
} from './carrier.types';

/** Token DI cho adapter đang dùng — chọn theo CARRIER_MODE trong carriers.module.ts. */
export const CARRIER_ADAPTER = Symbol('CARRIER_ADAPTER');

/**
 * Hợp đồng mà MỌI hãng vận chuyển phải cài đặt. Lỗi từ hãng ném ra dạng
 * AppException với mã CARRIER_* (xem carriers.errors.ts) — service phía trên
 * không phải tự đọc mã lỗi riêng của từng hãng.
 */
export interface CarrierAdapter {
  readonly code: CarrierCode;
  calculateFee(input: CalculateFeeInput): Promise<CarrierFeeBreakdown>;
  getAvailableServices(toDistrictId: number): Promise<CarrierService[]>;
  previewShipment(input: CreateShipmentInput): Promise<CreateShipmentResult>;
  createShipment(input: CreateShipmentInput): Promise<CreateShipmentResult>;
  cancelShipment(
    carrierOrderCode: string,
    reasonCode?: string,
  ): Promise<CancelShipmentResult>;
  getShipmentDetail(carrierOrderCode: string): Promise<CarrierOrderDetail>;
  getShipmentDetailByClientCode(
    clientOrderCode: string,
  ): Promise<CarrierOrderDetail | null>;
  createLabel(carrierOrderCodes: string[]): Promise<CarrierLabel>;
  /** 25/12/2026 — phí hãng đã tính thật của vận đơn; hãng không cho tra thì không cài. */
  getOrderCharges?(carrierOrderCode: string): Promise<CarrierOrderCharges>;
  /** AOFP-771 — ca lấy hàng; hãng không có khái niệm ca (Ahamove gọi xe ngay) thì không cài. */
  listPickShifts?(): Promise<CarrierPickShift[]>;
  /** AOFP-771 — đổi ca của đơn đã đặt, giữ nguyên mã vận đơn. */
  updatePickShift?(carrierOrderCode: string, pickShiftId: number): Promise<void>;
  /** AOFP-769 — một đơn nhiều điểm giao; hãng không nhận đơn nhiều điểm (GHN) thì không cài. */
  estimateTrip?(stops: CreateShipmentInput[]): Promise<CarrierTripEstimate>;
  createTrip?(stops: CreateShipmentInput[], note?: string): Promise<CreateTripResult>;
}
