import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, SchemaTypes, Types } from 'mongoose';
import { MarketplacePlatform } from '../../marketplace-integration/enums/platform.enum';
import {
  OrderStatus,
  UNFULFILLED_ORDER_STATUSES,
} from '../enums/order-status.enum';

export type OrderDocument = Order & Document;

/**
 * ===================================================================
 * SUBDOCUMENT — ĐỊA CHỈ NGƯỜI NHẬN (embedded, không tách collection)
 * ===================================================================
 * QUYẾT ĐỊNH EMBED (không phải THAM CHIẾU sang collection riêng):
 * địa chỉ luôn được ĐỌC/GHI CÙNG với đơn hàng, không bao giờ cần query
 * độc lập kiểu "tìm tất cả địa chỉ có thành phố X" tách khỏi đơn hàng —
 * embed tránh 1 lần $lookup không cần thiết mỗi khi đọc đơn (đúng
 * nguyên tắc MongoDB: embed khi dữ liệu con luôn đi cùng cha, tham
 * chiếu khi dữ liệu con có vòng đời/tần suất truy vấn riêng — giống
 * cách marketplace_shops KHÔNG bị nhét vào orders vì lý do ngược lại,
 * xem giải thích trong marketplace-shop.schema.ts).
 * ===================================================================
 */
@Schema({ _id: false })
class RecipientAddress {
  @Prop({ type: String, required: true, trim: true })
  full_name!: string;

  // SĐT GỐC (giữ nguyên định dạng sàn trả về) — hiển thị cho nhân viên,
  // KHÔNG dùng trường này để so khớp consolidation (dùng consolidation_key).
  @Prop({ type: String, required: true, trim: true })
  phone!: string;

  @Prop({ type: String, required: true, trim: true })
  address_line1!: string;

  @Prop({ type: String, trim: true })
  address_line2?: string;

  @Prop({ type: String, required: true, trim: true })
  city!: string;

  @Prop({ type: String, trim: true })
  postal_code?: string;

  // (C1 — GHN) — địa chỉ có cấu trúc để đổi sang mã của đơn vị vận
  // chuyển. Tên hành chính nguyên văn từ sàn (chưa chuẩn hoá). Đơn cũ trước
  // 08/10 không có 3 field này (khai optional cho trung thực, Rule DB #23 cần
  // `type:` tường minh vì là union). Không index: không dùng để lọc/sắp xếp.
  @Prop({ type: String, default: null, trim: true })
  province_name?: string | null;

  @Prop({ type: String, default: null, trim: true })
  district_name?: string | null; // null khi địa chỉ chỉ còn 2 cấp (sau 07/2025)

  @Prop({ type: String, default: null, trim: true })
  ward_name?: string | null;

  @Prop({ type: String, required: true, trim: true, default: 'VN' })
  country!: string;
}

/**
 * ===================================================================
 * SUBDOCUMENT — SẢN PHẨM TRONG ĐƠN (embedded array)
 * ===================================================================
 * QUYẾT ĐỊNH EMBED: 1 đơn thường chỉ có vài đến vài chục item — mảng
 * BOUNDED (có giới hạn hợp lý), luôn đọc/ghi cùng đơn cha, không có
 * use case "tìm item theo SKU xuyên suốt mọi đơn" ở giai đoạn hiện tại
 * đủ tần suất để cần tách collection riêng + index riêng. Nếu sau này
 * Package 3 (AI packaging) cần truy vấn item xuyên đơn ở tần suất cao
 * (vd tính tổng nhu cầu đóng gói theo SKU), ĐÓ là lúc cân nhắc tách —
 * KHÔNG tách trước khi có nhu cầu thật (tránh over-engineering).
 * ===================================================================
 */
@Schema({ _id: false })
class OrderItem {
  // ID item TRÊN SÀN — dùng để đối chiếu ngược khi sàn có update riêng
  // từng item (vd 1 item trong đơn bị hủy nhưng các item khác vẫn giao).
  @Prop({ type: String, required: true })
  platform_order_item_id!: string;

  @Prop({ type: String, required: true })
  sku!: string;

  @Prop({ type: String, required: true, trim: true })
  name!: string;

  @Prop({ type: String, trim: true })
  variation?: string;

  @Prop({ type: Number, required: true, min: 1 })
  quantity!: number;

  // Lưu dạng NUMBER (đã parseFloat từ string gốc của Lazada) — KHÔNG
  // lưu string, để có thể $sum/$avg trực tiếp trong aggregation pipeline
  // (Package 5 - analytics sẽ cần) mà không phải convert lại mỗi lần.
  @Prop({ type: Number, required: true, min: 0 })
  unit_price!: number;

  @Prop({ type: String, enum: OrderStatus, required: true })
  status!: OrderStatus;
}

/** xem `Order.marketplace_meta`. */
@Schema({ _id: false })
export class MarketplaceMeta {
  @Prop({ type: String, default: null })
  fulfillment_type!: string | null;

  @Prop({ type: String, default: null })
  warehouse_code!: string | null;

  @Prop({ type: String, enum: ['pending', 'confirmed', 'canceled', 'not_required'], default: 'not_required' })
  confirmation_status!: 'pending' | 'confirmed' | 'canceled' | 'not_required';

  @Prop({ type: Date, default: null })
  confirm_sla_at!: Date | null;
}
const MarketplaceMetaSchema = SchemaFactory.createForClass(MarketplaceMeta);

/**
 * ===================================================================
 * COLLECTION `orders` — CHUẨN HÓA ĐƠN HÀNG TỪ MỌI SÀN VỀ 1 HÌNH DẠNG
 * ===================================================================
 * PHẠM VI HIỆN TẠI: chỉ Lazada ghi dữ liệu vào collection này (đúng
 * quyết định thu hẹp scope tạm thời — xem marketplace-integration.module.ts).
 * Field `platform` vẫn khai đủ enum 3 sàn (không chỉ literal 'lazada')
 * để KHÔNG phải migrate schema khi mở lại TikTok/Tiki — chỉ cần
 * service mới ghi platform tương ứng, schema không đổi gì.
 *
 * QUAN HỆ VỚI `marketplace_shops`: lưu CẢ 2 — `marketplace_shop` (ObjectId
 * ref, cho populate/join khi cần đầy đủ thông tin shop) VÀ `platform` +
 * `shop_id` denormalized ngay trên chính document Order (cho phép lọc/
 * đếm đơn theo shop mà KHÔNG cần $lookup — đây là truy vấn NÓNG NHẤT
 * của dashboard vận hành, denormalize có chủ đích để đổi lấy tốc độ,
 * chấp nhận trả giá bằng việc phải giữ đồng bộ nếu sau này cho phép
 * đổi platform/shop_id của 1 MarketplaceShop đã tồn tại — thực tế
 * KHÔNG xảy ra vì 2 field đó immutable sau khi connect).
 * ===================================================================
 */
@Schema({
  collection: 'orders',
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class Order {
  @Prop({ type: Boolean, default: false })
  is_demo?: boolean;

  // Marketplace orders point to a MarketplaceShop. Storefront orders do
  // not have an OAuth-connected marketplace shop, so this reference is
  // intentionally nullable for the canonical storefront source.
  @Prop({ type: SchemaTypes.ObjectId, ref: 'MarketplaceShop', default: null })
  marketplace_shop!: Types.ObjectId | null;

  // Denormalized — xem giải thích ở JSDoc class phía trên.
  @Prop({ type: String, enum: MarketplacePlatform, required: true })
  platform!: MarketplacePlatform;

  @Prop({ type: String, required: true })
  shop_id!: string;

  // ID đơn TRÊN SÀN (order_id của Lazada) — lưu STRING dù Lazada trả
  // number, để nhất quán kiểu dữ liệu khi sàn khác dùng ID dạng string.
  @Prop({ type: String, required: true })
  platform_order_id!: string;

  @Prop({ type: String })
  platform_order_number?: string;

  @Prop({ type: String, enum: OrderStatus, required: true })
  status!: OrderStatus;

  // Trạng thái GỐC chưa dịch, giữ lại để debug khi mapLazadaStatus()
  // gặp giá trị lạ chưa từng thấy (Lazada có thể thêm status mới không
  // báo trước) — KHÔNG dùng trường này cho business logic, chỉ để audit.
  @Prop({ type: [String], default: [] })
  raw_statuses!: string[];

  // Luồng "chờ seller xác nhận hủy đơn"
  // (O6): buyer yêu cầu hủy, seller có hạn `cancel_trigger_time` để phản
  // hồi trước khi Lazada TỰ ĐỘNG hủy đơn. Field đã có sẵn trong response
  // GetOrders/GetOrder. Dùng để bắn Notification cho Store Owner + Admin (xem
  // orders.service.ts, chỗ gọi notificationsService.notify()).
  @Prop({ type: Boolean, default: false })
  need_cancel_confirm!: boolean;

  @Prop({ type: Boolean, default: false })
  is_cancel_pending!: boolean;

  /**
   * Cách giao khách chọn trên sàn. Chỉ AURELLE có (`delivery_option` của Open API):
   * `express` = giao hỏa tốc qua Ahamove (trước là shop tự giao), hẹn khách `promised_delivery_at` (giờ đặt + 3 giờ).
   * Lazada và đơn cũ = `standard` (đơn Lazada vẫn đánh dấu hỏa tốc tay ở cấp nhóm như trước).
   */
  @Prop({ type: String, enum: ['standard', 'express'], default: 'standard' })
  delivery_option!: 'standard' | 'express';

  @Prop({ type: Date, default: null })
  promised_delivery_at!: Date | null;

  @Prop({ type: Date, default: null })
  cancel_trigger_time!: Date | null;

  @Prop({ type: String, default: null })
  reverse_order_id!: string | null;

  /**
   * Thông tin vận hành riêng của sàn, đọc lại MỖI lần đồng bộ (sàn là nguồn sự
   * thật). Hiện chỉ Tiki: `fulfillment_type` (dropship...), `warehouse_code` (kho Tiki của đơn —
   * tra `seller_inventory_id` khi xác nhận), `confirmation_status` (shop đã báo đủ hàng chưa:
   * pending | confirmed | canceled | not_required), `confirm_sla_at` (hạn báo đủ hàng).
   * Lazada/AURELLE: null.
   */
  @Prop({ type: MarketplaceMetaSchema, default: null })
  marketplace_meta!: MarketplaceMeta | null;

  /** OptiPack tự ghi khi gọi "xác nhận đủ hàng" lên sàn (không do đồng bộ ghi đè). */
  @Prop({ type: Date, default: null })
  marketplace_confirm_attempted_at!: Date | null;

  @Prop({ type: String, default: null })
  marketplace_confirm_error!: string | null;

  /** Đã báo Store Owner "sắp hết hạn xác nhận đủ hàng" (chỉ báo 1 lần). */
  @Prop({ type: Date, default: null })
  marketplace_confirm_warned_at!: Date | null;

  @Prop({ type: RecipientAddress, required: true })
  recipient!: RecipientAddress;

  // Xem giải thích đầy đủ trong utils/consolidation-key.util.ts.
  @Prop({ type: String, required: true })
  consolidation_key!: string;

  // Khoá theo QUY TẮC GỘP BỔ SUNG do Admin tạo ("<rule_id>:<sha256>", mỗi quy tắc
  // tối đa 1 khoá, ≤ 10 quy tắc). Gộp được khi trùng consolidation_key HOẶC trùng 1 khoá ở đây.
  // Xem utils/consolidation-rule.util.ts. Đơn cũ không có trường → coi như [].
  @Prop({ type: [String], default: [] })
  consolidation_keys?: string[];

  @Prop({ type: [OrderItem], required: true, default: [] })
  items!: OrderItem[];

  @Prop({ type: Number, required: true, min: 0 })
  total_amount!: number;

  // Financial breakdown is populated by sources that expose it (currently
  // Storefront). Marketplace orders may leave these fields null.
  @Prop({ type: Number, default: null, min: 0 })
  subtotal_amount!: number | null;

  @Prop({ type: Number, default: null, min: 0 })
  discount_amount!: number | null;

  @Prop({ type: Number, default: null, min: 0 })
  shipping_fee!: number | null;

  // Tiền phần kho giao thiếu (chọn "Giao phần có sẵn"); 0 = giao đủ. Tiền hãng thu
  // hộ và doanh thu đã giao = total_amount − giá trị này (phí ship giữ nguyên).
  @Prop({ type: Number, default: 0, min: 0 })
  short_shipped_amount?: number;

  // Chỉ AURELLE: khách trả lời đề nghị giao thiếu trên website. pending = chưa trả lời,
  // accepted = đồng ý nhận phần có sẵn (hủy đơn thì status = canceled như mọi đơn hủy). null = không có đề nghị.
  @Prop({ type: String, enum: ['pending', 'accepted', null], default: null })
  short_ship_decision?: 'pending' | 'accepted' | null;

  @Prop({ type: String, required: true, default: 'VND' })
  currency!: string;

  // Cách khách trả tiền do sàn gửi (VD 'COD'); null = sàn không gửi. Quyết định
  // tiền hãng thu hộ khi tạo vận đơn (shipping/utils/cod.util.ts).
  @Prop({ type: String, default: null })
  payment_method?: string | null;

  // true = đơn NÀY đã bị gộp vào 1 gói hàng chung với đơn khác cùng
  // consolidation_key — khi true, `consolidated_group_id` bắt buộc có giá trị.
  @Prop({ type: Boolean, required: true, default: false })
  is_consolidated!: boolean;

  // ID DÙNG CHUNG cho mọi đơn thuộc cùng 1 gói hàng — KHÔNG tách
  // collection `fulfillment_groups` riêng ở giai đoạn này (chưa có nhu
  // cầu truy vấn "danh sách gói hàng" độc lập khỏi orders); truy vấn
  // "các đơn trong cùng gói X" chỉ đơn giản là
  // `Order.find({ consolidated_group_id: X })`. Khi Package 4
  // (fulfillment) cần thêm thuộc tính riêng cho gói hàng (vd 1 nhãn vận
  // đơn chung, 1 trạng thái đóng gói chung), ĐÓ là lúc tách collection
  // riêng — field này migrate thẳng thành FK sang collection mới,
  // không cần đổi giá trị đã lưu.
  @Prop({ type: SchemaTypes.ObjectId, default: null })
  consolidated_group_id!: Types.ObjectId | null;

  // Lần cuối service polling ghi/cập nhật document này — KHÁC với
  // updated_at (Mongoose tự set updated_at cho MỌI lần save, kể cả
  // sửa tay qua Mongo Compass) — field này CHỈ service polling ghi,
  // dùng để debug "lần sync gần nhất lấy dữ liệu tới đâu".
  @Prop({ type: Date, required: true })
  synced_at!: Date;

  @Prop({ type: Boolean, default: true })
  is_active!: boolean;

  // Đơn THAY THẾ do đổi hàng (không phải đơn từ sàn). Đơn cũ không có field = đơn từ sàn.
  @Prop({ type: String, enum: ['marketplace', 'replacement'], default: 'marketplace' })
  origin?: 'marketplace' | 'replacement';

  @Prop({ type: SchemaTypes.ObjectId, default: null })
  source_return_id?: Types.ObjectId | null;

  // Đơn GỬI LẠI (RES-…, origin = replacement) vì hãng làm mất kiện: trỏ về đơn khách đặt.
  // Gửi lại mà mất tiếp thì vẫn trỏ về đơn gốc, không trỏ về lần gửi lại trước.
  @Prop({ type: SchemaTypes.ObjectId, default: null })
  resend_root_order_id?: Types.ObjectId | null;

  // Tiền của các kiện đã mất (đã chuyển sang đơn gửi lại hoặc khách không nhận nữa). Chỉ dùng cho
  // doanh thu; KHÔNG trừ khi chia tiền thu hộ, vì kiện mất đã đặt với hãng theo số tiền cũ.
  @Prop({ type: Number, default: 0, min: 0 })
  lost_amount?: number;

  // 31/12/2026 — đơn mới tạo sau khi giao thất bại (GL-…): phần của `total_amount` là phí các lần giao
  // hỏng do khách, không phải tiền hàng hay phí giao lúc đặt.
  @Prop({ type: Number, default: 0, min: 0 })
  redelivery_fee_amount?: number;
  /** Đơn GL-… thay cho kiện số mấy của đơn gốc. */
  @Prop({ type: Number })
  redelivery_parcel_no?: number;

  // Chỉ website tự xây: khách trả lời có muốn gửi lại kiện mất không (đồng bộ từ Open API).
  @Prop({
    type: [{ _id: false, loss_id: { type: String, required: true }, decision: { type: String, enum: ['resend', 'decline'], required: true } }],
    default: undefined,
  })
  lost_decisions?: { loss_id: string; decision: 'resend' | 'decline' }[];

  // KHÔNG có @Prop — Mongoose tự sinh 2 field này qua option `timestamps`
  // ở @Schema() phía trên. Khai báo type-only (đúng convention đã dùng ở
  // user.schema.ts) để TypeScript biết kiểu, tránh phải cast/`.get()`
  // (nguồn gốc `any`) mỗi lần đọc created_at ở service/controller.
  created_at?: Date;
  updated_at?: Date;

  /**
   * Đơn đã hủy nhưng nhóm đơn CHƯA xử lý xong (nhả giữ chỗ, tháo kiện, hủy nhóm).
   * Ghi cùng transaction với việc hủy đơn; xoá khi xử lý nhóm xong. Cron 5 phút quét lại.
   * Không có default → vắng mặt ở đơn bình thường.
   */
  @Prop({ type: Boolean })
  group_resync_pending?: boolean;
}

export const OrderSchema = SchemaFactory.createForClass(Order);

// Các đơn gửi lại của một đơn gốc (hãng làm mất kiện).
OrderSchema.index({ resend_root_order_id: 1 }, { partialFilterExpression: { resend_root_order_id: { $type: 'objectId' } } });
// Chỉ index đơn đang chờ xử lý nhóm (rất ít) cho cron quét lại.
OrderSchema.index({ group_resync_pending: 1 }, { partialFilterExpression: { group_resync_pending: true } });

/**
 * (a) UNIQUE compound index — 1 đơn trên 1 sàn chỉ tồn tại ĐÚNG 1 bản
 *     ghi. Đây cũng chính là điều kiện `findOneAndUpdate(..., {upsert:true})`
 *     mà orders.service.ts dùng khi polling — 2 lần poll trùng cửa sổ
 *     thời gian sẽ GHI ĐÈ thay vì tạo bản ghi trùng lặp (idempotent).
 */
OrderSchema.index(
  { platform: 1, shop_id: 1, platform_order_id: 1 },
  { unique: true },
);

/**
 * (b) TRUY VẤN NÓNG NHẤT của dashboard vận hành: "danh sách đơn của
 *     shop X, lọc theo trạng thái, sắp xếp theo ngày tạo mới nhất".
 *     Thứ tự field tuân thủ nguyên tắc ESR (Equality → Sort → Range)
 *     của MongoDB — 2 field lọc bằng (equality) đứng trước, field sort
 *     đứng cuối, để Mongo dùng ĐÚNG 1 index vừa lọc vừa sort mà KHÔNG
 *     cần bước SORT_KEY_GENERATOR (in-memory sort) tốn thêm bộ nhớ.
 */
OrderSchema.index({ shop_id: 1, status: 1, created_at: -1 });
// Tổng quan gộp đơn nhận theo khoảng ngày (mọi shop): $match created_at.
OrderSchema.index({ created_at: 1 });

/**
 * (c) PARTIAL INDEX cho bước consolidation — CHỈ index đơn đang ở
 *     trạng thái CHƯA fulfill (UNFULFILLED_ORDER_STATUSES). Đơn đã
 *     DELIVERED/CANCELED/RETURNED/SHIPPED KHÔNG BAO GIỜ là ứng viên
 *     consolidation nên loại khỏi index — index nhỏ hơn đáng kể khi dữ
 *     liệu lịch sử lớn dần (giống partial index đã áp dụng cho
 *     access_token_expires_at ở marketplace-shop.schema.ts).
 */
OrderSchema.index(
  { consolidation_key: 1 },
  { partialFilterExpression: { status: { $in: UNFULFILLED_ORDER_STATUSES } } },
);
// multikey, cùng điều kiện partial: mỗi nhánh $or của tryConsolidate dùng 1 IXSCAN.
OrderSchema.index(
  { consolidation_keys: 1 },
  { partialFilterExpression: { status: { $in: UNFULFILLED_ORDER_STATUSES } } },
);

/**
 * (d) Tra cứu theo nhóm (`find({ consolidated_group_id })`, đếm đơn của nhóm, lấy hàng, đóng gói).
 *     Bỏ partial `is_consolidated: true`. Nhóm 1 đơn vẫn có
 *     `consolidated_group_id` nhưng `is_consolidated = false`, và mọi truy vấn theo nhóm
 *     không lọc `is_consolidated` → planner không dùng được index partial, quét cả bảng.
 *     Index thường: gần như mọi đơn đều thuộc 1 nhóm (backfill 15 phút), nên partial cũng
 *     không nhỏ hơn bao nhiêu. DB cũ: chạy scripts/rebuild-orders-group-index.ts --apply
 *     (cùng tên index `consolidated_group_id_1`, khác tuỳ chọn → MongoDB không tự thay).
 */
OrderSchema.index({ consolidated_group_id: 1 });
