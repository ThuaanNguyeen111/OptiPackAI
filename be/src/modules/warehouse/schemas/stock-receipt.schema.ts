import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  OCR_STATUSES,
  ReceiptOcrCheckSchema,
  ReceiptOcrSnapshotSchema,
  type OcrStatus,
  type ReceiptOcrCheck,
  type ReceiptOcrSnapshot,
} from '../../receipt-ocr/schemas/receipt-ocr-scan.schema';

@Schema({ _id: false })
export class StockReceiptLine {
  @Prop({ type: SchemaTypes.ObjectId, required: true }) assignment_id!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, required: true }) bin_location_id!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, required: true }) lot_id!: Types.ObjectId;
  @Prop({ type: String, required: true }) platform!: string;
  @Prop({ type: String, required: true }) shop_id!: string;
  @Prop({ type: String, required: true }) seller_sku!: string;
  @Prop({ type: String, default: null }) master_sku!: string | null;
  @Prop({ type: Number, required: true, min: 1 }) quantity!: number;
  /** Giá nhập 1 cái ghi lúc lập phiếu. Phiếu cũ không có. Chỉ Admin, Chủ cửa hàng được xem. */
  @Prop({ type: Number, default: null, min: 1 }) unit_cost_vnd?: number | null;
  /** Giá của lần nhập trước, chỉ ghi khi khác giá lần này. null = giá không đổi hoặc chưa từng có giá để so. */
  @Prop({ type: Number, default: null, min: 1 }) previous_unit_cost_vnd?: number | null;
}
export const StockReceiptLineSchema = SchemaFactory.createForClass(StockReceiptLine);

/** 11/12/2026 — phiếu "Từ chối nhận": số nhân viên đếm được (chỉ lưu làm bằng chứng, KHÔNG cộng tồn). */
@Schema({ _id: false })
export class RejectedReceiptLine {
  @Prop({ type: String, required: true }) label!: string; // SKU / tên hàng nhân viên ghi
  @Prop({ type: Number, required: true, min: 0 }) quantity!: number; // số đếm được
  @Prop({ type: Number, default: null }) ocr_line_index!: number | null;
  @Prop({ type: Number, default: null }) ocr_quantity!: number | null; // số in trên phiếu (AI đọc)
}
export const RejectedReceiptLineSchema = SchemaFactory.createForClass(RejectedReceiptLine);

/**
 * ===================================================================
 * stock_receipts — PHIẾU NHẬP KHO (1 phiếu = 1 lô hàng, nhiều SKU) — 15/10/2026
 * ===================================================================
 * Không có route sửa/xoá phiếu. 09/12/2026: bỏ kiểm kê; phiếu nhập sai thì Admin / Store Owner HUỶ phiếu
 * (status = cancelled, trừ đúng lô của phiếu — chỉ khi chưa xuất cái nào) rồi nhân viên lập lại.
 * Mỗi dòng sinh 1 lô (`stock_lots`) cùng `lot_code` + `received_at` của phiếu.
 * ===================================================================
 */
@Schema({ collection: 'stock_receipts', timestamps: { createdAt: 'created_at', updatedAt: false } })
export class StockReceipt {
  @Prop({ type: String, required: true, unique: true }) receipt_code!: string;
  @Prop({ type: SchemaTypes.ObjectId, required: true, ref: 'Warehouse' }) warehouse_id!: Types.ObjectId;
  @Prop({ type: String, required: true }) lot_code!: string;
  @Prop({ type: Date, required: true }) received_at!: Date;
  @Prop({ type: String, default: null }) supplier!: string | null;
  @Prop({ type: String, default: null }) note!: string | null;
  @Prop({ type: [StockReceiptLineSchema], default: [] }) lines!: StockReceiptLine[];
  // 11/12/2026 — phiếu "Từ chối nhận" = 0 (không cộng tồn).
  @Prop({ type: Number, required: true, min: 0 }) total_quantity!: number;
  @Prop({ type: String, required: true }) created_by!: string;
  // 11/11/2026 — ảnh phiếu NCC (minh chứng) + đối chiếu OCR. Phiếu cũ / nhập nhanh: [] + not_checked.
  @Prop({ type: [String], default: [] }) document_photo_urls!: string[];
  @Prop({ type: String, enum: OCR_STATUSES, default: 'not_checked' }) ocr_status!: OcrStatus;
  @Prop({ type: SchemaTypes.ObjectId, default: null }) ocr_scan_id!: Types.ObjectId | null;
  @Prop({ type: ReceiptOcrSnapshotSchema, default: null }) ocr!: ReceiptOcrSnapshot | null;
  @Prop({ type: [ReceiptOcrCheckSchema], default: [] }) ocr_checks!: ReceiptOcrCheck[];
  // 19/11/2026 (AOFP-311) — ảnh phiếu rất giống ảnh đã dùng (pHash ≤ 5 bit); không chặn, chỉ gắn cờ.
  @Prop({ type: Boolean, default: false }) photo_suspect!: boolean;
  // AOFP-328 — chống tạo phiếu trùng khi app gửi lại; khớp một phần (ocr_status=partial); nhập không ảnh (chỉ Admin).
  @Prop({ type: String, default: null }) client_event_id!: string | null;
  @Prop({ type: [Number], default: [] }) ocr_extra_line_indexes!: number[];
  @Prop({ type: String, default: null }) ocr_partial_reason!: string | null;
  @Prop({ type: String, default: null }) no_photo_reason!: string | null;
  // 07/12/2026 (10.3) — lý do Admin chọn ngày nhập cũ hơn 30 ngày (null = ngày nhập trong 30 ngày)
  @Prop({ type: String, default: null }) backdate_reason!: string | null;
  // 07/12/2026 (10.4) — AI không đọc được phiếu (đã thử, có mã lần thử) → nhập tay, cờ "Chưa đối chiếu AI".
  @Prop({ type: Boolean, default: false }) ai_unverified!: boolean;
  // 07/12/2026 (10.4 a) — lý do số phiếu gõ khác số AI đọc
  @Prop({ type: String, default: null }) document_no_mismatch_reason!: string | null;
  // 07/12/2026 (10.4) — Store Owner / Admin bấm "Đã kiểm" (không bắt buộc): phiếu ra khỏi danh sách cần xem lại.
  @Prop({ type: Date, default: null }) reviewed_at!: Date | null;
  @Prop({ type: String, default: null }) reviewed_by!: string | null;
  // 06/12/2026 — số phiếu NCC: nhân viên nhập, bỏ trống thì lấy số AI đọc được. Trùng (cùng NCC) → 409.
  @Prop({ type: String, default: null }) supplier_document_no!: string | null;
  // Khoá chống trùng = NCC + số phiếu đã chuẩn hoá (bỏ dấu, khoảng trắng, ký tự ngăn cách, chữ HOA).
  @Prop({ type: String, default: null }) supplier_document_key!: string | null;
  // Không có số phiếu → vẫn lưu, gắn cờ để Store Owner/Admin xem lại.
  @Prop({ type: Boolean, default: false }) document_no_missing!: boolean;
  // Số nhân viên nhập khác số AI đọc trên ảnh phiếu → gắn cờ.
  @Prop({ type: Boolean, default: false }) document_no_mismatch!: boolean;
  // Mã các ô bị xếp vượt sức chứa (hàng mềm, đã xác nhận force, tối đa +30%).
  @Prop({ type: [String], default: [] }) over_capacity_bins!: string[];
  // 09/12/2026 — xử lý phiếu "Chưa xác minh ảnh": Duyệt (reviewed_at) / Yêu cầu chụp lại / Huỷ phiếu.
  // 11/12/2026 — thêm `rejected` ("Từ chối nhận"): hàng giao không khớp phiếu, KHÔNG cộng tồn; số phiếu NCC giữ khoá.
  @Prop({ type: String, enum: ['active', 'cancelled', 'rejected'], default: 'active' }) status!: 'active' | 'cancelled' | 'rejected';
  @Prop({ type: Date, default: null }) rejected_at!: Date | null;
  @Prop({ type: String, default: null }) rejected_by!: string | null;
  @Prop({ type: String, default: null }) reject_reason!: string | null;
  @Prop({ type: [RejectedReceiptLineSchema], default: [] }) rejected_lines?: RejectedReceiptLine[]; // phiếu cũ (trước 11/12/2026) không có
  // 11/12/2026 — "AI đọc sai": nhận theo số đếm tay dù khác số AI đọc; báo Admin.
  @Prop({ type: Boolean, default: false }) ai_misread!: boolean;
  @Prop({ type: String, default: null }) ai_misread_note!: string | null;
  // 11/12/2026 — mã lô trùng mã lô của phiếu đã bị "Từ chối nhận" (chỉ cảnh báo, không chặn) → mã phiếu đó.
  @Prop({ type: String, default: null }) rejected_lot_receipt_code!: string | null;
  @Prop({ type: Date, default: null }) cancelled_at!: Date | null;
  @Prop({ type: String, default: null }) cancelled_by!: string | null;
  @Prop({ type: String, default: null }) cancel_reason!: string | null;
  @Prop({ type: Date, default: null }) retake_requested_at!: Date | null;
  @Prop({ type: String, default: null }) retake_requested_by!: string | null;
  @Prop({ type: String, default: null }) retake_note!: string | null;
  @Prop({ type: Date, default: null }) retake_submitted_at!: Date | null;
  /** Ảnh phiếu cũ đã bị thay khi nhân viên chụp lại (giữ làm lịch sử). */
  @Prop({ type: [String], default: [] }) previous_photo_urls!: string[];
  created_at?: Date;
}

export type StockReceiptDocument = HydratedDocument<StockReceipt>;
export const StockReceiptSchema = SchemaFactory.createForClass(StockReceipt);
// 11/12/2026 — phiếu nhập mới có mã lô trùng phiếu đã "Từ chối nhận" → cảnh báo.
StockReceiptSchema.index({ lot_code: 1, status: 1 });
// GET .../receipts — danh sách phiếu của kho, mới nhất trước.
StockReceiptSchema.index({ warehouse_id: 1, received_at: -1 });
// 11/11/2026 — GET .../receipts?ocr_status=mismatch (danh sách phiếu lệch).
StockReceiptSchema.index({ warehouse_id: 1, ocr_status: 1, received_at: -1 });
// 13/11/2026 — GET /history: cửa sổ created_at mọi kho, sắp mới → cũ + đếm tổng.
StockReceiptSchema.index({ created_at: -1 });
// AOFP-328 — gửi lại cùng client_event_id → trả phiếu cũ (phiếu không mã không bị ràng buộc).
StockReceiptSchema.index({ client_event_id: 1 }, { unique: true, partialFilterExpression: { client_event_id: { $type: 'string' } } });
// 06/12/2026 — 1 tờ phiếu NCC chỉ nhập 1 lần (phiếu cũ không có số → không bị ràng buộc).
StockReceiptSchema.index({ supplier_document_key: 1 }, { unique: true, partialFilterExpression: { supplier_document_key: { $type: 'string' } } });
