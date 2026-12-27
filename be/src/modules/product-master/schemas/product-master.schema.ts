import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { PRODUCT_CATEGORY_VALUES, ProductCategory } from '../../../common/enums/product-category.enum';
import { OUTER_REQUIREMENTS, type OuterRequirement } from '../../../common/enums/outer-requirement.enum';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { MarketplacePlatform } from '../../marketplace-integration/enums/platform.enum';

/**
 * Rule #1 (Database Design Standards, CLAUDE.md) — sub-schema riêng
 * cho kích thước, KHÔNG dùng type: Object.
 */
@Schema({ _id: false })
export class PackageDimension {
  @Prop({ type: Number, min: 0.0001 }) package_length_cm?: number;
  @Prop({ type: Number, min: 0.0001 }) package_width_cm?: number;
  @Prop({ type: Number, min: 0.0001 }) package_height_cm?: number;
  @Prop({ type: Number, min: 0.0001 }) package_weight_kg?: number;
}
export const PackageDimensionSchema = SchemaFactory.createForClass(PackageDimension);

/**
 * ===================================================================
 * product_master — module MỚI HOÀN TOÀN, không đụng gì tới
 * marketplace-integration/ hay orders/ hiện có (chỉ ĐỌC LazadaAdapter
 * đã export sẵn, xem product-master.service.ts).
 * ===================================================================
 */
@Schema({
  collection: 'product_master',
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class ProductMaster {
  @Prop({ type: Boolean, default: false })
  is_demo?: boolean;

  @Prop({ type: String })
  product_name?: string;

  @Prop({ type: String, enum: MarketplacePlatform, required: true })
  platform!: MarketplacePlatform;

  @Prop({ type: String, required: true })
  shop_id!: string; // String, khớp đúng kiểu Order.shop_id đã có (không phải ObjectId)

  @Prop({ type: String, required: true })
  seller_sku!: string;

  /** Hồ sơ số đo đã chuẩn hóa/đo lại bởi kho và dùng cho engine. */
  @Prop({ type: PackageDimensionSchema })
  dimension?: PackageDimension;

  /** Số đo package khai báo từ sàn; sync chỉ cập nhật field này. */
  @Prop({ type: PackageDimensionSchema })
  marketplace_dimension?: PackageDimension;

  /** Chỉ có giá trị sau khi kho xác nhận quy cách bảo vệ. */
  @Prop({ type: Boolean })
  is_fragile?: boolean; // phục vụ BR-06, PackableItem.is_fragile

  @Prop({ type: String, enum: ['needs_measurement', 'ready'], default: 'needs_measurement' })
  packaging_profile_status!: 'needs_measurement' | 'ready';

  /**
   * BỔ SUNG (21/09/2026, Bước 0 engine 3D) — quy cách xếp do kho xác nhận.
   * `upright_only`: chỉ xoay quanh trục đứng (VD hộp giày giữ mặt trên).
   * `max_stack_load_kg`: null = KHÔNG cho đặt vật nào lên trên món này.
   * Hàng dễ vỡ có khai: chỉ quần áo được nằm lên, trong mức tải này.
   */
  @Prop({ type: String, enum: ['any', 'upright_only'] })
  orientation_rule?: 'any' | 'upright_only';

  @Prop({ type: Number, min: 0, default: null })
  max_stack_load_kg?: number | null;

  /**
   * BỔ SUNG (21/09/2026) — loại sản phẩm (hình 3D + lời hướng dẫn) và túi
   * zip bọc từng món. Khi có túi, `dimension` là số đo gói SAU KHI đã cho
   * vào túi (và gập đôi nếu `zip_bag_folded`) — kho tự đo, không suy ra.
   */
  @Prop({ type: String, enum: PRODUCT_CATEGORY_VALUES })
  product_category?: ProductCategory;

  @Prop({ type: String, default: null })
  zip_bag_code?: string | null;

  @Prop({ type: Boolean, default: false })
  zip_bag_folded?: boolean;

  /**
   * (22/09/2026) Hàng mềm (trong túi zip hoặc không có hộp cứng) được gập
   * đôi THÊM khi cần để vừa thùng nhỏ hơn — engine tự tính số đo gập. Không
   * áp cho giày (hộp cứng).
   */
  @Prop({ type: Boolean, default: false })
  can_fold_in_half?: boolean;

  /**
   * (13/11/2026) GSM của vải (g/m², 1 lớp) — tính độ dày gói quần áo khi kho bỏ trống
   * height_cm (PACKAGING_STANDARD §5.2). null = dùng GSM mặc định theo loại.
   */
  @Prop({ type: Number, min: 20, max: 1500, default: null })
  fabric_gsm?: number | null;

  /**
   * AOFP-224 (31/10/2026) — lớp vận chuyển kho chốt cho SKU (túi niêm phong được /
   * bắt buộc thùng). null = theo loại sản phẩm (DEFAULT_OUTER_REQUIREMENT). Hàng
   * dễ vỡ luôn vào thùng dù đặt gì. Xem docs/PACKAGING_STANDARD.md §4.1.
   */
  @Prop({ type: String, enum: [...OUTER_REQUIREMENTS, null], default: null })
  outer_requirement?: OuterRequirement | null;

  /**
   * AOFP-763 — hàng có hộp hãng (kho bật tay, không theo giá). Luôn đóng kiện riêng, không đóng chung đồ khác vì dễ móp / trầy hộp;
   * hộp hãng bọc thùng ngoài, chèn xốp góc, dán băng keo chống bóc. Xem docs/PACKAGING_STANDARD.md §12.
   */
  @Prop({ type: Boolean, default: false })
  has_brand_box?: boolean;

  /**
   * AOFP-763 — hàng mềm (gấu bông, gối ôm) ép được bao nhiêu % THỂ TÍCH khi đóng: 1–60, null = không ép.
   * Bộ giải thu đều ba chiều (mỗi cạnh × ∛(1 − %/100)). Xem docs/PACKAGING_STANDARD.md §13.
   */
  @Prop({ type: Number, min: 1, max: 60, default: null })
  compressible_pct?: number | null;

  /** AOFP-763 — có cạnh sắc / nhô góc (móc treo, phụ kiện kim loại): bọc xốp hơi riêng từng món. */
  @Prop({ type: Boolean, default: false })
  has_sharp_edges?: boolean;

  /**
   * AOFP-352 — mô hình 3D trong thư viện `product_models` (chỉ quyết định dáng hiển thị, kích thước vẫn là
   * `dimension`). Bắt buộc khi hồ sơ `ready` — xem docs/specs/PRODUCT_3D_MODELS.md.
   */
  @Prop({ type: SchemaTypes.ObjectId, default: null, index: true })
  model_id?: Types.ObjectId | null;

  @Prop({ type: SchemaTypes.ObjectId, default: null })
  profile_confirmed_by?: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  profile_confirmed_at?: Date | null;

  @Prop({ type: Date, required: true })
  last_synced_at!: Date; // mốc cho chiến lược cache 1 lần/ngày

  /**
   * 22/10/2026 — trạng thái SKU trên sàn (`Status` của GetProducts): 'inactive' = sàn đã
   * ngừng bán / xoá biến thể. null = sàn không báo (dữ liệu cũ). SKU inactive hoặc Admin
   * đánh dấu `retired` bị ẩn khỏi "SKU chưa gán", "Chưa đo", "SKU chưa nối", đẩy tồn.
   */
  @Prop({ type: String, enum: ['active', 'inactive'], default: null })
  marketplace_status?: 'active' | 'inactive' | null;

  /**
   * 21/12/2026 — lần đồng bộ TOÀN BỘ catalog gần nhất không còn thấy SKU này trên sàn
   * (Lazada / Tiki xoá hẳn sản phẩm thì GetProducts không trả nữa, khác AURELLE trả
   * `inactive`). Khi đó `marketplace_status` = 'inactive'; sàn trả lại SKU thì về null.
   */
  @Prop({ type: Date, default: null })
  missing_on_marketplace_at?: Date | null;

  @Prop({ type: Boolean, default: false })
  retired?: boolean;

  @Prop({ type: Date, default: null })
  retired_at?: Date | null;

  created_at?: Date;
  updated_at?: Date;
}

export type ProductMasterDocument = HydratedDocument<ProductMaster>;
export const ProductMasterSchema = SchemaFactory.createForClass(ProductMaster);

/**
 * Rule #5 (unique constraint ở tầng DB) — có `platform` trong key,
 * KHÁC thiết kế nháp ban đầu (chỉ {shop_id, seller_sku}) — sửa sau khi
 * rà kiến trúc đa sàn: seller_sku là chuỗi seller TỰ ĐẶT, không đảm
 * bảo duy nhất giữa các sàn khác nhau (trùng ngẫu nhiên Lazada/TikTok
 * hoàn toàn có thể xảy ra).
 */
ProductMasterSchema.index({ platform: 1, shop_id: 1, seller_sku: 1 }, { unique: true });

// Phục vụ: GET /product-master?status=needs_measurement (ProductMasterController.list)
// — ESR: lọc bằng status trước, rồi sắp theo seller_sku.
ProductMasterSchema.index({ packaging_profile_status: 1, seller_sku: 1 });

/**
 * 22/10/2026 — điều kiện "SKU sàn còn dùng": sàn không báo ngừng bán và Admin chưa đánh
 * dấu ngừng dùng. Ghép vào bộ lọc các danh sách vận hành (chưa gán ô, chưa đo, chưa nối, đẩy tồn).
 */
export const ACTIVE_SELLER_SKU_FILTER = {
  marketplace_status: { $ne: 'inactive' },
  retired: { $ne: true },
} as const;
