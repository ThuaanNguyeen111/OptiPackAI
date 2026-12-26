import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export const STOCK_LOT_SOURCES = [
  'receipt', // nhập theo phiếu nhập (lô hàng)
  'initial', // tồn ban đầu khi gán SKU vào ô
  'opening', // tồn có TRƯỚC khi có lô (dữ liệu cũ) — tự tạo khi cần
  'count_found', // kiểm kê đếm thấy nhiều hơn
  'return', // hàng hoàn/trả kệ không rõ lô gốc
  'transfer', // chuyển từ ô khác — GIỮ nguyên ngày + mã lô gốc
] as const;
export type StockLotSource = (typeof STOCK_LOT_SOURCES)[number];

/**
 * Giá nhập của lô đến từ đâu:
 * - entered: người nhập kho ghi trên phiếu.
 * - estimated: bổ sung sau cho lô cũ, hoặc suy từ lô khác cùng mã. Màn hình phải ghi là ước tính.
 */
export const UNIT_COST_SOURCES = ['entered', 'estimated'] as const;
export type UnitCostSource = (typeof UNIT_COST_SOURCES)[number];

/** Giá nhập 1 cái (đồng). null = CHƯA CÓ giá, không phải hàng giá 0. */
export interface LotUnitCost {
  unit_cost_vnd: number | null;
  unit_cost_source: UnitCostSource | null;
}

/**
 * Lô đã trừ/cộng cho 1 thao tác — lưu trên pick_events và inventory_movements để
 * trả hàng về đúng lô và truy vết. `quantity` luôn dương. Giá nhập chụp lại lúc đó chỉ
 * dùng khi không còn tìm thấy lô: bình thường đọc giá đang ghi ở lô, để sửa giá thì số tự đúng.
 */
@Schema({ _id: false })
export class LotAllocation {
  @Prop({ type: SchemaTypes.ObjectId, required: true }) lot_id!: Types.ObjectId;
  @Prop({ type: String, required: true }) lot_code!: string;
  @Prop({ type: Date, required: true }) received_at!: Date;
  @Prop({ type: Number, required: true, min: 0 }) quantity!: number;
  /** Lượt ghi trước khi có giá nhập không có 2 field này. */
  @Prop({ type: Number, default: null }) unit_cost_vnd?: number | null;
  @Prop({ type: String, enum: [...UNIT_COST_SOURCES, null], default: null }) unit_cost_source?: UnitCostSource | null;
}
export const LotAllocationSchema = SchemaFactory.createForClass(LotAllocation);

/** Một lần đổi giá nhập của lô. */
@Schema({ _id: false })
export class LotCostChange {
  @Prop({ type: Number, default: null }) from_vnd!: number | null;
  @Prop({ type: Number, default: null }) to_vnd!: number | null;
  @Prop({ type: String, enum: [...UNIT_COST_SOURCES, null], default: null }) from_source!: UnitCostSource | null;
  @Prop({ type: String, required: true }) reason!: string;
  @Prop({ type: Boolean, default: false }) auto!: boolean;
  @Prop({ type: String, required: true }) by!: string;
  @Prop({ type: Date, required: true }) at!: Date;
}
export const LotCostChangeSchema = SchemaFactory.createForClass(LotCostChange);

/** Lô gốc và giá bình quân của hàng một nhóm đã lấy, theo 1 SKU. */
export interface PickedLots {
  cost: LotUnitCost;
  lots: LotAllocation[];
}

/**
 * ===================================================================
 * stock_lots — LÔ HÀNG trên 1 dòng tồn (SKU × ô)
 * ===================================================================
 * Lấy hàng/đóng gói trừ LÔ CŨ NHẤT trước, "cũ" = NGÀY NHẬP KHO
 * (`received_at`) — FIFO. Hệ thống tự trừ, nhân viên không quét mã lô.
 *
 * `sku_bin_assignments.quantity_on_hand` VẪN là tổng tồn của ô (giữ chỗ K5, sức
 * chứa, Picking List đọc như cũ). Bất biến: Σ quantity_remaining các lô của 1
 * dòng tồn = quantity_on_hand. Dòng tồn có từ trước khi có lô được tự bù bằng lô
 * `opening` (xem stock-lot.ledger.ts) hoặc script backfill-stock-lots.ts.
 * Lô về 0 KHÔNG bị xoá — còn dùng để truy vết lô nào đã xuất cho đơn nào.
 * ===================================================================
 */
@Schema({ collection: 'stock_lots', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } })
export class StockLot {
  @Prop({ type: SchemaTypes.ObjectId, required: true, ref: 'Warehouse' })
  warehouse_id!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true, ref: 'SkuBinAssignment' })
  assignment_id!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true, ref: 'BinLocation' })
  bin_location_id!: Types.ObjectId;

  @Prop({ type: String, required: true }) platform!: string;
  @Prop({ type: String, required: true }) shop_id!: string;
  @Prop({ type: String, required: true }) seller_sku!: string;
  @Prop({ type: String, default: null }) master_sku!: string | null;

  /** Mã lô: mặc định = mã phiếu nhập; chuyển ô giữ nguyên mã. */
  @Prop({ type: String, required: true }) lot_code!: string;

  /** Ngày nhập kho — khoá FIFO. */
  @Prop({ type: Date, required: true }) received_at!: Date;

  @Prop({ type: Number, required: true, min: 0 }) quantity_received!: number;
  @Prop({ type: Number, required: true, min: 0 }) quantity_remaining!: number;

  @Prop({ type: String, enum: STOCK_LOT_SOURCES, required: true })
  source!: StockLotSource;

  @Prop({ type: SchemaTypes.ObjectId, default: null, ref: 'StockReceipt' })
  receipt_id!: Types.ObjectId | null;

  @Prop({ type: String, default: null }) note!: string | null;

  /** Giá nhập 1 cái. Lô cũ không có field này = chưa có giá. Chỉ Admin, Chủ cửa hàng được xem. */
  @Prop({ type: Number, default: null, min: 1 }) unit_cost_vnd?: number | null;
  @Prop({ type: String, enum: [...UNIT_COST_SOURCES, null], default: null }) unit_cost_source?: UnitCostSource | null;

  /**
   * Lô chuyển ô: lô gốc mà nó tách ra. null = chính nó là lô gốc. Mã lô do nhân viên gõ nên có
   * thể trùng giữa hai phiếu; sửa giá phải đi theo id này, không dò theo mã.
   */
  @Prop({ type: SchemaTypes.ObjectId, default: null, ref: 'StockLot' }) root_lot_id?: Types.ObjectId | null;

  /** Các lần đổi giá, cũ trước. `auto` = đổi theo lô gốc của hàng hoàn, không phải người sửa trực tiếp. */
  @Prop({ type: [LotCostChangeSchema], default: [] }) cost_history?: LotCostChange[];

  /**
   * Chỉ lô hàng hoàn (`return`): các lô mà nhóm đơn đã lấy cho SKU này, kèm số lượng đã lấy.
   * Không biết cái được trả thuộc lô nào nên giá là bình quân của cả danh sách. Rỗng = không rõ lô gốc.
   */
  @Prop({ type: [LotAllocationSchema], default: [] }) origin_lots?: LotAllocation[];

  created_at?: Date;
  updated_at?: Date;
}

export type StockLotDocument = HydratedDocument<StockLot>;
export const StockLotSchema = SchemaFactory.createForClass(StockLot);
// FIFO: các lô của 1 dòng tồn theo ngày nhập tăng dần.
StockLotSchema.index({ assignment_id: 1, received_at: 1, _id: 1 });
// Tra lô theo mã trong kho (màn "Tồn theo lô").
StockLotSchema.index({ warehouse_id: 1, lot_code: 1 });
// Xem tồn theo SKU nội bộ / SKU sàn.
StockLotSchema.index({ master_sku: 1, received_at: 1 }, { partialFilterExpression: { master_sku: { $type: 'string' } } });
StockLotSchema.index({ warehouse_id: 1, seller_sku: 1, received_at: 1 });
// Sửa giá: tìm lô tách ra từ lô gốc, lô cùng phiếu nhập, lô hàng hoàn lấy giá từ lô này.
StockLotSchema.index({ root_lot_id: 1 }, { partialFilterExpression: { root_lot_id: { $type: 'objectId' } } });
StockLotSchema.index({ receipt_id: 1 }, { partialFilterExpression: { receipt_id: { $type: 'objectId' } } });
StockLotSchema.index({ 'origin_lots.lot_id': 1 });
