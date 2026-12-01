import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** Ba ngăn tồn của một vật tư: mới, tái sử dụng (hạng A), nội bộ (hạng B). */
export const STOCK_POOLS = ['qty_new', 'qty_reused', 'qty_internal'] as const;
export type StockPool = (typeof STOCK_POOLS)[number];

/**
 * AOFP-373 — tồn vật tư tại MỘT kho. Danh mục (`packaging_materials`) giữ chung cho mọi kho;
 * `packaging_materials.qty_*` là tổng các dòng này, chỉ `PackagingStockLedger` được ghi cả hai.
 */
@Schema({ collection: 'packaging_stocks', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } })
export class PackagingStock {
  @Prop({ required: true }) material_code!: string;
  @Prop({ type: SchemaTypes.ObjectId, required: true }) warehouse_id!: Types.ObjectId;
  @Prop({ type: Number, default: 0, min: 0 }) qty_new!: number;
  @Prop({ type: Number, default: 0, min: 0 }) qty_reused!: number;
  @Prop({ type: Number, default: 0, min: 0 }) qty_internal!: number;
}

export type PackagingStockDocument = HydratedDocument<PackagingStock>;
export const PackagingStockSchema = SchemaFactory.createForClass(PackagingStock);
PackagingStockSchema.index({ material_code: 1, warehouse_id: 1 }, { unique: true });
PackagingStockSchema.index({ warehouse_id: 1 });
