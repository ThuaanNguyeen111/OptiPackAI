import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { LotAllocation, LotAllocationSchema } from './stock-lot.schema';

export const MOVEMENT_TYPES = [
  'assign_initial', // tồn ban đầu khi gán SKU vào ô
  'receive', // nhập thêm hàng (restock)
  'pick', // nhân viên quét lấy hàng cho đơn
  'adjust', // điều chỉnh kiểm kê (delta có thể = 0: kiểm kê khớp)
  'transfer_out', // chuyển đi ô khác
  'transfer_in', // nhận từ ô khác
  'return_restock', // G3 — hàng trả/hoàn đạt kiểm tra, nhập lại
  'pick_cancel', // (04/10/2026) hủy lượt lấy hàng (decide-partial từ chối) — trả hàng đã quét về đúng ô
  'pack_replace', // (05/10/2026) lấy món thay từ kệ lúc đóng gói (món cũ hỏng/thiếu/sai)
  'cancel_unpack', // (05/10/2026) tháo kiện của đơn hủy sau khi đóng — trả hàng về đúng ô
  'cancel_return', // (05/10/2026) đơn hủy trước khi đóng — hàng đã lấy tự trả về đúng ô
  'reject_return', // (09/10/2026) kế hoạch bị từ chối, trả về lấy hàng — món lấy nhầm (còn tốt) về đúng ô
  'receipt_cancel', // (09/12/2026) Admin / Store Owner huỷ phiếu nhập — trừ đúng lô của phiếu (chưa xuất cái nào)
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export enum StockAdjustReason {
  COUNT_CORRECTION = 'count_correction', // đếm sai lần trước
  DAMAGED = 'damaged',
  LOST = 'lost',
  FOUND = 'found', // tìm thấy hàng thừa
  OTHER = 'other', // bắt buộc ghi chú
}

/**
 * K3 (27/09/2026) — SỔ CÁI BIẾN ĐỘNG KHO. APPEND-ONLY: code không có đường
 * nào sửa/xóa dòng sổ cái. Mọi thay đổi quantity_on_hand PHẢI ghi 1 dòng ở
 * đây, cùng transaction với thay đổi đó -> luôn trả lời được "vì sao ô này
 * còn 12 cái, ai đổi, lúc nào". Trước K3: chỉ lấy hàng có nhật ký (pick_events).
 */
@Schema({ collection: 'inventory_movements', timestamps: false })
export class InventoryMovement {
  @Prop({ type: SchemaTypes.ObjectId, required: true, ref: 'Warehouse' })
  warehouse_id!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true, ref: 'SkuBinAssignment' })
  assignment_id!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true, ref: 'BinLocation' })
  bin_location_id!: Types.ObjectId;

  @Prop({ required: true }) platform!: string;
  @Prop({ required: true }) shop_id!: string;
  @Prop({ required: true }) seller_sku!: string;
  @Prop({ type: String, default: null }) master_sku!: string | null; // K4b

  @Prop({ type: String, enum: MOVEMENT_TYPES, required: true })
  type!: MovementType;

  @Prop({ type: Number, required: true }) delta!: number; // + nhập, - xuất
  @Prop({ type: Number, required: true }) quantity_before!: number;
  @Prop({ type: Number, required: true }) quantity_after!: number;

  @Prop({ type: String, default: null }) reason_code!: string | null;
  @Prop({ type: String, default: null }) note!: string | null;

  // Liên kết chứng từ: order_group (pick), transfer (cặp out/in), return_request (G3)
  @Prop({ type: String, default: null }) ref_type!: string | null;
  @Prop({ type: String, default: null }) ref_id!: string | null;

  // 15/10/2026 — lô hàng bị ảnh hưởng (FIFO theo ngày nhập). Dòng cũ không có = rỗng.
  @Prop({ type: [LotAllocationSchema], default: [] }) lot_allocations!: LotAllocation[];

  // 08/11/2026 — mã thao tác do app sinh (UUID) cho nhập thêm / kiểm kê / chuyển ô.
  // App gửi lại cùng mã (hàng đợi ngoại tuyến, mạng chập chờn) → trả kết quả cũ, không
  // cộng/trừ tồn lần 2. Chuyển ô chỉ ghi mã trên dòng transfer_out. Null = không gửi mã.
  @Prop({ type: String, default: null }) client_event_id!: string | null;

  @Prop({ type: String, required: true }) actor_id!: string;
  @Prop({ type: Date, required: true }) created_at!: Date;
}

export type InventoryMovementDocument = HydratedDocument<InventoryMovement>;
export const InventoryMovementSchema = SchemaFactory.createForClass(InventoryMovement);
InventoryMovementSchema.index({ assignment_id: 1, created_at: -1 });
InventoryMovementSchema.index({ warehouse_id: 1, seller_sku: 1, created_at: -1 });
// 10/10/2026 — kiểm tra "ô/khu đã từng có nhập–xuất chưa" trước khi xoá hẳn
// (DELETE .../permanent): lọc theo bin_location_id $in, không có warehouse_id đứng đầu.
InventoryMovementSchema.index({ bin_location_id: 1 });
// 13/11/2026 — GET /history: lọc type $in + cửa sổ created_at, sắp mới → cũ, countDocuments cùng bộ lọc.
InventoryMovementSchema.index({ type: 1, created_at: -1 });
// 08/11/2026 — chống ghi trùng: unique CÓ ĐIỀU KIỆN (chỉ dòng có mã), dòng cũ/không mã không bị ràng buộc.
InventoryMovementSchema.index(
  { client_event_id: 1 },
  { unique: true, partialFilterExpression: { client_event_id: { $type: 'string' } } },
);
// 10/10/2026 — kiểm tra "SKU nội bộ đã từng có nhập–xuất chưa" (DELETE /master-skus/:code/permanent).
InventoryMovementSchema.index(
  { master_sku: 1 },
  { partialFilterExpression: { master_sku: { $type: 'string' } } },
);
