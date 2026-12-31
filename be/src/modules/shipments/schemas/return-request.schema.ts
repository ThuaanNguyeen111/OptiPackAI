import { MarketplacePlatform } from '../../marketplace-integration/enums/platform.enum';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { InspectionResult, ReturnReason, ReturnStatus, ReturnType } from '../enums/return.enums';
import { RETURN_BOX_STATES, type ReturnBoxState } from '../return-cost.util';
import { DeliveryFailureReason } from '../enums/delivery-failure-reason.enum';
import type { FeePayer } from '../redelivery.util';

@Schema({ _id: false })
export class ReturnItem {
  @Prop({ required: true }) seller_sku!: string;
  @Prop({ required: true, min: 1 }) quantity!: number;
  @Prop({ type: String, enum: ReturnReason, required: true }) reason_code!: ReturnReason;
}
const ReturnItemSchema = SchemaFactory.createForClass(ReturnItem);

@Schema({ _id: false })
export class InspectionLine {
  @Prop({ required: true }) seller_sku!: string;
  @Prop({ required: true, min: 1 }) quantity!: number;
  @Prop({ type: String, enum: InspectionResult, required: true }) result!: InspectionResult;
  @Prop({ type: SchemaTypes.ObjectId, default: null }) warehouse_id!: Types.ObjectId | null;
  @Prop({ type: SchemaTypes.ObjectId, default: null }) bin_location_id!: Types.ObjectId | null;
  @Prop({ type: String, default: null }) note!: string | null;
  // Chỉ dòng "quarantine": pending -> restocked / discarded. Dòng cũ không có field = pending.
  @Prop({ type: String, enum: ['pending', 'restocked', 'discarded', null], default: null }) disposition?: 'pending' | 'restocked' | 'discarded' | null;
  @Prop({ type: Date, default: null }) disposed_at?: Date | null;
  @Prop({ type: String, default: null }) disposed_by?: string | null;
  @Prop({ type: String, default: null }) disposition_note?: string | null;
}
const InspectionLineSchema = SchemaFactory.createForClass(InspectionLine);

@Schema({ _id: false })
export class PackagingInspectionRecord {
  @Prop({ required: true }) material_code!: string;
  @Prop({ required: true }) quantity!: number;
  @Prop({ type: String, enum: ['A', 'B', 'C'], required: true }) grade!: 'A' | 'B' | 'C';
  @Prop({ type: Number, default: 0 }) reuse_cycle_seen!: number;
  @Prop({ type: Boolean, default: false }) old_label_removed!: boolean;
  @Prop({ type: Boolean, required: true }) recovered_to_reuse!: boolean;
  @Prop({ required: true }) outcome!: string;
}
const PackagingInspectionRecordSchema = SchemaFactory.createForClass(PackagingInspectionRecord);

/**
 * G3 (27/09/2026) — phiếu trả/hoàn hàng (RMA). Bản gọn: tạo bằng nút bấm
 * (giả lập khách) hoặc tự động khi kiện giao thất bại về kho. Không gọi API
 * reverse-order của Lazada. Hoàn tiền là việc của sàn — hệ thống chỉ quản lý HÀNG.
 */
@Schema({ _id: false })
export class ReturnRefundItem {
  @Prop({ required: true }) seller_sku!: string;
  @Prop({ type: Number, required: true, min: 0 }) quantity!: number;
}
export const ReturnRefundItemSchema = SchemaFactory.createForClass(ReturnRefundItem);

/** 25/12/2026 — phí ship chuyến về đã biết chắc: hãng tính thật, hoặc Admin / Chủ cửa hàng nhập. */
@Schema({ _id: false })
export class ReturnShippingFee {
  @Prop({ type: Number, required: true, min: 0 }) amount_vnd!: number;
  @Prop({ type: String, enum: ['carrier', 'manual'], required: true }) source!: 'carrier' | 'manual';
  @Prop({ type: Date, required: true }) at!: Date;
  /** null = hệ thống lấy từ hãng. */
  @Prop({ type: String, default: null }) by!: string | null;
}
const ReturnShippingFeeSchema = SchemaFactory.createForClass(ReturnShippingFee);

/** Mỗi lần phí đổi giữ lại 1 dòng. null = quay về số ước tính. */
@Schema({ _id: false })
export class ReturnShippingFeeChange {
  @Prop({ type: Number, default: null }) from_vnd!: number | null;
  @Prop({ type: Number, default: null }) to_vnd!: number | null;
  @Prop({ type: String, enum: ['carrier', 'manual'], required: true }) source!: 'carrier' | 'manual';
  @Prop({ type: String, default: null }) note!: string | null;
  @Prop({ type: String, default: null }) by!: string | null;
  @Prop({ type: Date, required: true }) at!: Date;
}
const ReturnShippingFeeChangeSchema = SchemaFactory.createForClass(ReturnShippingFeeChange);

/** 31/12/2026 — lần giao hỏng sinh ra phiếu này, chụp lại vì kiện đổi mã hãng khi giao lại. */
@Schema({ _id: false })
export class ReturnTrip {
  @Prop({ type: Number, required: true }) no!: number;
  @Prop({ type: String, default: null }) carrier_order_code!: string | null;
  /** Lý do dùng để tính ai trả phí: theo hãng báo, người xử lý chọn lại được sau khi gọi khách. */
  @Prop({ type: String, enum: DeliveryFailureReason, required: true }) reason_code!: DeliveryFailureReason;
  /** Lý do hãng báo, không sửa. */
  @Prop({ type: String, enum: DeliveryFailureReason, required: true }) carrier_reason_code!: DeliveryFailureReason;
  @Prop({ type: Date, default: null }) failed_at!: Date | null;
  /** Hãng thu cho chuyến này; null = không có số. */
  @Prop({ type: Number, default: null }) outbound_fee_vnd!: number | null;
  /** Phí của lượt giao kế tiếp và ai trả, chốt lúc giao lại. null = chưa / không giao lại. */
  @Prop({ type: Number, default: null }) fee_vnd!: number | null;
  @Prop({ type: String, enum: ['customer', 'shop', null], default: null }) payer!: FeePayer | null;
}
const ReturnTripSchema = SchemaFactory.createForClass(ReturnTrip);

@Schema({ collection: 'return_requests', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } })
export class ReturnRequest {
  @Prop({ required: true, unique: true }) rma_code!: string;
  @Prop({ type: SchemaTypes.ObjectId, required: true, ref: 'OrderGroup', index: true }) order_group_id!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, default: null, ref: 'Shipment' }) shipment_id!: Types.ObjectId | null;
  @Prop({ type: String, enum: ReturnType, required: true }) type!: ReturnType;
  @Prop({ type: String, enum: ['simulated', 'failed_delivery', 'marketplace'], required: true }) source!: 'simulated' | 'failed_delivery' | 'marketplace';
  // 20/10/2026 — phiếu do KHÁCH gửi trên sàn (AURELLE): id yêu cầu bên sàn (chống tạo trùng) + đơn gốc của khách.
  @Prop({ type: String, default: null }) external_ref!: string | null;
  @Prop({ type: SchemaTypes.ObjectId, default: null, ref: 'Order' }) source_order_id!: Types.ObjectId | null;
  @Prop({ type: String, enum: ReturnStatus, required: true, index: true }) status!: ReturnStatus;
  @Prop({ type: String, enum: MarketplacePlatform, required: true }) platform!: MarketplacePlatform;
  @Prop({ required: true }) shop_id!: string;
  @Prop({ type: [ReturnItemSchema], default: [] }) items!: ReturnItem[];
  // Đổi hàng: hàng khách muốn đổi SANG (giao bằng đơn thay thế).
  @Prop({ type: [{ seller_sku: String, quantity: Number, _id: false }], default: [] }) exchange_items!: { seller_sku: string; quantity: number }[];
  @Prop({ type: String, enum: ['none', 'created', 'failed'], default: 'none' }) replacement_status!: 'none' | 'created' | 'failed';
  @Prop({ type: SchemaTypes.ObjectId, default: null }) replacement_order_id!: Types.ObjectId | null;
  @Prop({ type: SchemaTypes.ObjectId, default: null }) replacement_group_id!: Types.ObjectId | null;
  @Prop({ type: String, default: null }) replacement_error!: string | null;
  @Prop({ type: [InspectionLineSchema], default: [] }) inspection!: InspectionLine[];
  /** Số lượng được hoàn tiền của từng món, chốt lúc kho kiểm. null = hoàn theo số trả (phiếu cũ, phiếu không kiểm hàng). */
  @Prop({ type: [ReturnRefundItemSchema], default: null }) refund_items?: ReturnRefundItem[] | null;
  @Prop({ type: [PackagingInspectionRecordSchema], default: [] }) packaging_inspection!: PackagingInspectionRecord[]; // G4
  /** 25/12/2026 — khách gửi hàng về bằng gì (kho ghi lúc kiểm). null = phiếu cũ, kho chưa ghi. */
  @Prop({ type: String, enum: [...RETURN_BOX_STATES, null], default: null }) box_state?: ReturnBoxState | null;
  /** 25/12/2026 — phí ship chuyến về đã biết chắc; null = tính theo ước tính (return-cost.util.ts). */
  @Prop({ type: ReturnShippingFeeSchema, default: null }) return_shipping_fee?: ReturnShippingFee | null;
  @Prop({ type: [ReturnShippingFeeChangeSchema], default: [] }) return_shipping_fee_history?: ReturnShippingFeeChange[];
  @Prop({ type: String, default: null }) customer_note!: string | null;
  @Prop({ type: String, default: null }) decision_note!: string | null;
  @Prop({ required: true }) created_by!: string;
  @Prop({ type: String, default: null }) decided_by!: string | null;
  @Prop({ type: String, default: null }) received_by!: string | null;
  @Prop({ type: String, default: null }) inspected_by!: string | null;
  /** 10/11/2026 — ảnh hàng hoàn lúc kiểm (URL Cloudinary, POST /proof-photos). */
  @Prop({ type: [String], default: [] }) inspection_photo_urls?: string[];
  @Prop({ type: Date, default: null }) closed_at!: Date | null;
  // ---- 31/12/2026: kiện giao thất bại đã về kho (mỗi kiện một phiếu; phiếu cũ không có) ----
  @Prop({ type: Number, default: null }) parcel_no?: number | null;
  @Prop({ type: ReturnTripSchema, default: null }) trip?: ReturnTrip | null;
  /** redelivered = giao lại nguyên kiện, restocked = nhập lại kho. null = chưa chọn, hoặc phiếu loại khác. */
  @Prop({ type: String, enum: ['redelivered', 'restocked', null], default: null }) outcome?: 'redelivered' | 'restocked' | null;
  /** Lúc chọn cách xử lý kiện. */
  @Prop({ type: Date, default: null }) decided_at?: Date | null;
  /** Đã nhắc phiếu chờ quá lâu (nhắc một lần). */
  @Prop({ type: Date, default: null }) waiting_reminded_at?: Date | null;
  /** Sau khi nhập kho: created = đã tạo đơn mới cho khách, declined = khép lại vì không có hàng. */
  @Prop({ type: String, enum: ['created', 'declined', null], default: null }) renew_status?: 'created' | 'declined' | null;
  @Prop({ type: [String], default: undefined }) renew_order_codes?: string[];
  @Prop({ type: SchemaTypes.ObjectId, default: null }) renew_group_id?: Types.ObjectId | null;
  // Giữ hạn trả hàng theo ngày giao gốc dù tiến độ hoàn làm đổi updated_at của nhóm.
  @Prop({ type: Date, default: null }) delivered_at_snapshot!: Date | null;
  created_at?: Date;
  updated_at?: Date;
}

export type ReturnRequestDocument = HydratedDocument<ReturnRequest>;
export const ReturnRequestSchema = SchemaFactory.createForClass(ReturnRequest);

/**
 * 21/10/2026 — Phiếu MỞ: chặn ở tầng DB (trước đây chỉ kiểm trong code, 2 lần gọi đồng thời
 * tạo được 2 phiếu → hàng nhập lại kệ 2 lần). Phiếu của khách trên sàn: 1 phiếu mở / ĐƠN
 * (`source_order_id`), nên 2 đơn trong cùng nhóm gộp trả song song được. Phiếu giả lập
 * không gắn đơn (`source_order_id` null): 1 phiếu mở / nhóm. Phiếu hoàn do giao thất bại
 * không thuộc index (hệ thống tạo theo từng lần kho nhận kiện).
 */
ReturnRequestSchema.index(
  { order_group_id: 1, source_order_id: 1 },
  {
    unique: true,
    name: 'uniq_open_return_per_order',
    partialFilterExpression: {
      status: { $in: ['requested', 'awaiting_receipt', 'received'] },
      source: { $in: ['simulated', 'marketplace'] },
    },
  },
);

// Mỗi yêu cầu trả hàng của sàn chỉ ra 1 phiếu (webhook + cron kéo bù chạy đồng thời vẫn an toàn).
ReturnRequestSchema.index(
  { platform: 1, external_ref: 1 },
  { unique: true, partialFilterExpression: { external_ref: { $type: 'string' } } },
);

// Mỗi kiện chỉ có 1 phiếu chờ quyết định (2 người cùng bấm nhận kiện).
ReturnRequestSchema.index(
  { shipment_id: 1, parcel_no: 1 },
  { unique: true, name: 'uniq_waiting_parcel', partialFilterExpression: { status: 'waiting_decision' } },
);

// 13/11/2026 — GET /history: phiếu tạo trong cửa sổ + dòng hàng cách ly xử lý trong cửa sổ (lấy + đếm).
ReturnRequestSchema.index({ created_at: -1 });
ReturnRequestSchema.index({ 'inspection.disposed_at': -1 });
