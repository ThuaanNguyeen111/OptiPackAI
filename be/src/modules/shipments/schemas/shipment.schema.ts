import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { ShipmentStatus } from '../enums/shipment-status.enum';
import { DeliveryFailureReason } from '../enums/delivery-failure-reason.enum';
import { PARCEL_BACK_STATES, type ParcelBackState } from '../redelivery.util';

/** C4 (14/10/2026) — chi tiết phí hãng báo cho 1 kiện (VND). */
@Schema({ _id: false })
export class CarrierParcelFee {
  @Prop({ type: Number, default: 0 }) total!: number;
  @Prop({ type: Number, default: 0 }) service_fee!: number;
  @Prop({ type: Number, default: 0 }) insurance_fee!: number;
  @Prop({ type: Number, default: 0 }) cod_fee!: number;
  @Prop({ type: Number, default: 0 }) remote_area_fee!: number;
  @Prop({ type: Number, default: 0 }) other_fee!: number;
}
export const CarrierParcelFeeSchema = SchemaFactory.createForClass(CarrierParcelFee);

/**
 * Phần của MỘT đơn trong kiện hãng làm mất: hàng, tiền chưa thu và việc khách muốn nhận lại hay không.
 * waiting = chờ khách trả lời; resending = đã tạo đơn gửi lại; declined = khách không nhận nữa.
 */
@Schema({ _id: false })
export class ParcelLoss {
  @Prop({ type: String, required: true }) loss_id!: string; // mã dùng chung với website
  @Prop({ type: SchemaTypes.ObjectId, required: true }) order_id!: Types.ObjectId;
  @Prop({ type: [{ _id: false, sku: { type: String, required: true }, quantity: { type: Number, required: true } }], default: [] })
  items!: { sku: string; quantity: number }[];
  /** Phần tiền của đơn nằm ở kiện này (đơn COD: số hãng chưa thu được). */
  @Prop({ type: Number, default: 0 }) amount!: number;
  /** Lúc xác nhận mất, kho còn đủ hàng để gửi lại ngay không. */
  @Prop({ type: Boolean, default: true }) in_stock!: boolean;
  @Prop({ type: String, enum: ['waiting', 'resending', 'declined'], default: 'waiting' }) state!: 'waiting' | 'resending' | 'declined';
  @Prop({ type: Date, default: null }) decided_at!: Date | null;
  /** 'customer' = khách tự chọn trên website; còn lại = id người ghi thay khách. */
  @Prop({ type: String, default: null }) decided_by!: string | null;
  @Prop({ type: String, default: null }) resend_order_code!: string | null;
  @Prop({ type: SchemaTypes.ObjectId, default: null }) resend_group_id!: Types.ObjectId | null;
}
export const ParcelLossSchema = SchemaFactory.createForClass(ParcelLoss);

/** C4 — địa chỉ ĐÃ GỬI hãng (sau khi Coordinator sửa / bổ sung cho đơn bị che). */
@Schema({ _id: false })
export class CarrierToLocation {
  @Prop({ type: String, default: null }) street!: string | null; // '' = cố ý bỏ số nhà
  @Prop({ type: String, default: null }) ward_name!: string | null;
  @Prop({ type: String, default: null }) province_name!: string | null;
  @Prop({ type: String, default: null }) phone!: string | null;
}
export const CarrierToLocationSchema = SchemaFactory.createForClass(CarrierToLocation);

/** 31/12/2026 — chuyến giao trước của kiện, chụp lại lúc giao lại. */
@Schema({ _id: false })
export class PreviousTrip {
  @Prop({ type: String, default: null }) carrier_order_code!: string | null;
  @Prop({ type: String, default: null }) client_order_code!: string | null;
  @Prop({ type: CarrierParcelFeeSchema, default: null }) fee!: CarrierParcelFee | null;
  @Prop({ type: Number, default: 0 }) cod_amount!: number;
  @Prop({ type: Number, default: 0 }) extra_fee_vnd!: number;
  @Prop({ type: String, enum: [...Object.values(DeliveryFailureReason), null], default: null }) last_failure_reason!: DeliveryFailureReason | null;
  @Prop({ type: Date, default: null }) last_failed_at!: Date | null;
  @Prop({ type: CarrierToLocationSchema, default: null }) to_location!: CarrierToLocation | null;
}
export const PreviousTripSchema = SchemaFactory.createForClass(PreviousTrip);

/**
 * C4 (14/10/2026) — 1 kiện = 1 vận đơn ở hãng (GHN chỉ nhận 1 bộ cân/kích thước mỗi đơn).
 * `client_order_code` = mã gửi hãng để chống tạo trùng (gửi lại cùng mã → hãng trả đơn cũ).
 */
@Schema({ _id: false })
export class CarrierParcel {
  @Prop({ type: Number, required: true }) parcel_no!: number; // số kiện trong kế hoạch đóng gói
  /** AOFP-771 — lúc đưa kiện cho tài xế (chỉ ghi ở nhà mình) và người ghi. */
  @Prop({ type: Date, default: null }) handed_over_at?: Date | null;
  @Prop({ type: String, default: null }) handed_over_by?: string | null;
  /** AOFP-771 — vì sao kiện chưa bàn giao khi tài xế đã tới (not_found / label_damaged / carrier_refused). */
  @Prop({ type: String, default: null }) handover_missing_reason?: string | null;
  @Prop({ type: SchemaTypes.ObjectId, required: true }) order_id!: Types.ObjectId; // đơn chủ của kiện
  /** AOFP-224 — mọi đơn có hàng trong kiện (kiện gộp cùng người nhận); vận đơn cũ không có = [order_id]. */
  @Prop({ type: [SchemaTypes.ObjectId], default: [] }) order_ids?: Types.ObjectId[];
  @Prop({ type: String, default: null }) platform_order_id!: string | null;
  @Prop({ type: String, required: true }) client_order_code!: string;
  @Prop({ type: String, default: null }) carrier_order_code!: string | null; // null = chưa tạo được ở hãng
  @Prop({ type: String, default: null }) sort_code!: string | null;
  @Prop({ type: Number, default: null }) weight_g!: number | null;
  @Prop({ type: Number, default: null }) length_cm!: number | null;
  @Prop({ type: Number, default: null }) width_cm!: number | null;
  @Prop({ type: Number, default: null }) height_cm!: number | null;
  @Prop({ type: CarrierParcelFeeSchema, default: null }) fee!: CarrierParcelFee | null;
  @Prop({ type: Date, default: null }) expected_delivery_at!: Date | null;
  @Prop({ type: String, default: null }) carrier_status!: string | null; // trạng thái gốc của hãng
  @Prop({ type: Date, default: null }) carrier_status_at!: Date | null;
  @Prop({ type: String, default: null }) booking_error!: string | null;
  @Prop({ type: Number, default: 0 }) cod_amount?: number; // AOFP-319 — tiền hãng thu hộ ở kiện này
  /** Điều phối xác nhận hãng đã làm mất / hỏng kiện: từ lúc này hãng báo gì thêm cũng chỉ ghi sổ. */
  @Prop({ type: Date, default: null }) lost_confirmed_at?: Date | null;
  @Prop({ type: String, default: null }) lost_confirmed_by?: string | null;
  @Prop({ type: String, default: null }) lost_note?: string | null;
  @Prop({ type: [ParcelLossSchema], default: [] }) losses?: ParcelLoss[];
  /** 25/12/2026 — tiền hãng bồi thường THỰC NHẬN cho kiện mất / hỏng; null = chưa có. */
  @Prop({ type: Number, default: null, min: 0 }) compensation_vnd?: number | null;
  @Prop({ type: String, default: null }) compensation_note?: string | null;
  @Prop({ type: String, default: null }) compensation_by?: string | null;
  @Prop({ type: Date, default: null }) compensation_at?: Date | null;
  /** Mỗi lần nhập / sửa tiền bồi thường giữ lại 1 dòng. */
  @Prop({
    type: [{ _id: false, from_vnd: { type: Number, default: null }, to_vnd: { type: Number, default: null }, note: { type: String, default: null }, by: { type: String, required: true }, at: { type: Date, required: true } }],
    default: undefined,
  })
  compensation_history?: { from_vnd: number | null; to_vnd: number | null; note: string | null; by: string; at: Date }[];

  // ---- 31/12/2026: giao lại nguyên kiện sau khi giao thất bại ----
  /** Lần giao thứ mấy của kiện (vận đơn cũ không có = 1). */
  @Prop({ type: Number, default: 1 }) trip_no?: number;
  /** Kiện đã về kho: waiting = chờ chọn giao lại hay nhập kho, restock = nhập kho. null = còn trên đường. */
  @Prop({ type: String, enum: [...PARCEL_BACK_STATES, null], default: null }) back_state?: ParcelBackState | null;
  /** Phí giao lại khách phải trả, cộng dồn mọi lần. ĐÃ nằm trong `cod_amount`. */
  @Prop({ type: Number, default: 0 }) extra_fee_vnd?: number;
  /** Phí hãng đã thu cho các chuyến trước (`fee` chỉ là chuyến hiện tại). */
  @Prop({ type: Number, default: 0 }) past_fee_vnd?: number;
  /** Lý do lần giao thất bại gần nhất của RIÊNG kiện này. */
  @Prop({ type: String, enum: [...Object.values(DeliveryFailureReason), null], default: null }) last_failure_reason?: DeliveryFailureReason | null;
  @Prop({ type: Date, default: null }) last_failed_at?: Date | null;
  /** Địa chỉ sửa lúc giao lại, chỉ cho kiện này. null = theo vận đơn. */
  @Prop({ type: CarrierToLocationSchema, default: null }) to_location?: CarrierToLocation | null;
  /** Khách hẹn nhận lúc nào, gửi kèm cho hãng. */
  @Prop({ type: String, default: null }) delivery_note?: string | null;
  /** Đã nhập kho rồi tạo đơn mới cho khách. */
  @Prop({ type: Date, default: null }) renewed_at?: Date | null;
  /** Chuyến trước, để dán đè nhãn cũ và để quay lại khi hủy lần giao lại. */
  @Prop({ type: PreviousTripSchema, default: null }) previous?: PreviousTrip | null;
}
export const CarrierParcelSchema = SchemaFactory.createForClass(CarrierParcel);

/**
 * G1 (27/09/2026) — vận đơn (bản gọn: chỉ bấm nút đổi trạng thái).
 * Mở rộng sau (GPS, ảnh bằng chứng, chuyến giao nhiều điểm) chỉ THÊM field,
 * không phải đổi cấu trúc — xem CLAUDE.md "PHẦN II".
 */
/** AOFP-771 — ca hãng tới lấy đã hẹn (chụp lại lúc đặt vì mã ca của hãng đổi theo ngày). */
@Schema({ _id: false })
export class PickupShift {
  @Prop({ type: Number, required: true }) shift_id!: number;
  @Prop({ type: String, required: true }) title!: string;
  @Prop({ type: Date, required: true }) from!: Date;
  @Prop({ type: Date, required: true }) to!: Date;
}
export const PickupShiftSchema = SchemaFactory.createForClass(PickupShift);

@Schema({ collection: 'shipments', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } })
export class Shipment {
  @Prop({ required: true, unique: true })
  shipment_code!: string; // VD SHP-260927-8F3A1C

  @Prop({ type: SchemaTypes.ObjectId, required: true, ref: 'OrderGroup' })
  order_group_id!: Types.ObjectId;

  @Prop({ type: String, required: true, default: 'forward' })
  direction!: 'forward'; // G3 sẽ thêm 'reverse' (đi lấy hàng trả)

  @Prop({ type: String, enum: ShipmentStatus, required: true, index: true })
  status!: ShipmentStatus;

  @Prop({ type: Number, required: true, default: 1 })
  attempt_count!: number; // lần giao hiện tại (1-based)

  @Prop({ type: Number, required: true, default: 2 })
  max_attempts!: number;

  @Prop({ type: String, enum: DeliveryFailureReason, default: null })
  last_failure_reason!: DeliveryFailureReason | null;

  @Prop({ type: Date, default: null })
  delivered_at!: Date | null;

  @Prop({ type: Date, default: null })
  returned_at!: Date | null;

  // Không cho "Giao lại" trước thời điểm này (khoảng cách tối thiểu / giờ khách hẹn).
  @Prop({ type: Date, default: null })
  next_attempt_not_before?: Date | null; // tùy chọn ở tầng TYPE: vận đơn cũ không có field

  // Hạn giao (tính theo giờ làm việc từ lúc bắt đầu giao) + cờ trễ hạn do tác vụ định kỳ gắn.
  @Prop({ type: Date, default: null })
  due_at?: Date | null; // vận đơn cũ không có -> không bị quét quá hạn

  @Prop({ type: Boolean, default: false, index: true })
  is_overdue?: boolean;

  @Prop({ type: String, required: true })
  created_by!: string;

  // ---- Gộp từ thi_dev (04/10/2026): hãng, cước, ETA, giao chung chuyến ----
  // Mã chuyến chung cho các vận đơn tạo cùng lúc (POST /shipments/batch).
  @Prop({ type: String, default: null })
  trip_code!: string | null;

  // Mã vận đơn in trên nhãn — bằng shipment_code (giữ field riêng cho tài liệu in).
  @Prop({ type: String, default: null })
  tracking_code!: string | null;

  @Prop({ type: String, default: null })
  note!: string | null;

  @Prop({ type: String, default: null })
  carrier_code!: string | null;

  @Prop({ type: String, default: null })
  carrier_name!: string | null;

  @Prop({ type: String, default: null })
  service_code!: string | null;

  @Prop({ type: String, default: null })
  service_name!: string | null;

  @Prop({ type: Number, default: null })
  parcel_count!: number | null;

  @Prop({ type: Number, default: null })
  chargeable_weight_g!: number | null;

  @Prop({ type: Number, default: null })
  estimated_cost_vnd!: number | null;

  // true = cước tính từ bảng cước MẪU (is_sample) — không phải cước thật.
  @Prop({ type: Boolean, default: null })
  is_sample_rate!: boolean | null;

  @Prop({ type: Date, default: null })
  eta_from!: Date | null;

  @Prop({ type: Date, default: null })
  eta_to!: Date | null;

  @Prop({ type: Date, default: null })
  pickup_at!: Date | null;

  /** AOFP-771 — null = không hẹn theo ca (vận đơn cũ, hãng không có ca, hoặc hãng tự xếp). */
  @Prop({ type: PickupShiftSchema, default: null })
  pickup_shift!: PickupShift | null;

  /** AOFP-771 — lúc đã báo "qua ca mà hãng chưa lấy" (chỉ báo 1 lần cho mỗi ca). */
  @Prop({ type: Date, default: null })
  pickup_missed_at!: Date | null;

  /** AOFP-771 — lúc đã báo "bàn giao quá 2 giờ mà hãng chưa lấy" (một lần). */
  @Prop({ type: Date, default: null })
  handover_unconfirmed_at!: Date | null;

  // ---------------------------------------------------------------------------
  // C4/C5 (14/10/2026) — giao qua HÃNG THẬT (GHN). Vận đơn cũ (G1 / hãng mẫu)
  // không có các field này → đọc như `carrier_kind = null` = không do hãng quản lý.
  // ---------------------------------------------------------------------------

  /** 'live' = gọi API hãng (GHN / Ahamove / mock); null/'table' = hãng mẫu (bảng cước), Tiki tới lấy, hoặc vận đơn tự giao cũ (trước 01/12/2026). */
  @Prop({ type: String, default: null, enum: ['table', 'live', null] })
  carrier_kind?: 'table' | 'live' | null;

  /** Adapter đã dùng khi tạo vận đơn ('ghn' | 'mock'). */
  @Prop({ type: String, default: null })
  carrier_adapter?: string | null;

  /** Lần đặt vận đơn ở hãng (tăng khi tạo lại sau khi huỷ) — nằm trong client_order_code. */
  @Prop({ type: Number, default: 1 })
  booking_round?: number;

  @Prop({ type: [CarrierParcelSchema], default: [] })
  carrier_parcels?: CarrierParcel[];

  @Prop({ type: CarrierToLocationSchema, default: null })
  to_location?: CarrierToLocation | null;

  /** Trạng thái gốc mới nhất hãng báo (cấp vận đơn). */
  @Prop({ type: String, default: null })
  carrier_status?: string | null;

  /** Lỗi lần tạo vận đơn ở hãng gần nhất (null = mọi kiện đã có mã hãng). */
  @Prop({ type: String, default: null })
  carrier_booking_error?: string | null;

  /** Sự cố hãng báo (lost / damage / exception / scrap) — cần người xử lý. */
  @Prop({ type: String, default: null })
  carrier_incident?: string | null;

  @Prop({ type: Date, default: null })
  picked_up_at?: Date | null;

  /** Hãng báo đã hoàn về shop (`returned`) — kho vẫn phải quét nhận để tạo phiếu hoàn. */
  @Prop({ type: Date, default: null })
  carrier_returned_at?: Date | null;

  @Prop({ type: Date, default: null })
  cancelled_at?: Date | null;

  /**
   * Người giao gửi sang AURELLE để khách liên hệ. 01/12/2026 — bỏ shop tự giao: là TÀI XẾ của hãng
   * (Ahamove báo qua webhook / đồng bộ), không còn gán shipper là nhân viên shop (`shipper_id` đã bỏ).
   */
  @Prop({ type: String, default: null })
  shipper_name?: string | null;

  @Prop({ type: String, default: null })
  shipper_phone?: string | null;

  created_at?: Date;
  updated_at?: Date;
}

export type ShipmentDocument = HydratedDocument<Shipment>;
export const ShipmentSchema = SchemaFactory.createForClass(Shipment);
// AOFP-771 — cron quét vận đơn chờ lấy đã qua ca.
ShipmentSchema.index({ status: 1, 'pickup_shift.to': 1 });
// AOFP-771 — màn Lịch bàn giao theo ngày.
ShipmentSchema.index({ pickup_at: 1, status: 1 });
// 1 nhóm đơn chỉ có 1 vận đơn chiều đi — chặn tạo trùng ở tầng DB (2 người bấm cùng lúc).
ShipmentSchema.index({ order_group_id: 1, direction: 1 }, { unique: true });
ShipmentSchema.index({ status: 1, updated_at: -1 });
// Bảng kê chuyến (documents/manifest/:tripCode) + lọc theo hãng.
ShipmentSchema.index({ trip_code: 1 }, { partialFilterExpression: { trip_code: { $type: 'string' } } });
ShipmentSchema.index({ carrier_code: 1, created_at: -1 });
// Kiện mất còn chờ khách trả lời / chờ tạo đơn gửi lại (rất ít) — cron quét.
ShipmentSchema.index(
  { 'carrier_parcels.losses.loss_id': 1 },
  { partialFilterExpression: { 'carrier_parcels.losses.loss_id': { $type: 'string' } } },
);
// C5 — webhook GHN tìm vận đơn theo mã hãng của từng kiện.
ShipmentSchema.index(
  { 'carrier_parcels.carrier_order_code': 1 },
  { partialFilterExpression: { 'carrier_parcels.carrier_order_code': { $type: 'string' } } },
);
