import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { User, UserDocument } from '../users/schemas/user.schema';
import { OrderGroup, OrderGroupDocument } from '../order-groups/schemas/order-group.schema';
import { PackingPlan, PackingPlanDocument } from './schemas/packing-plan.schema';
import { PACKING_ERROR_CODES } from './packing.errors';
import { splitParcelCostByCategory } from './utils/category-cost.util';
import { isLiveParcel, packagingCostOf } from './utils/parcels.util';
import { orderIdsOf } from './utils/shared-parcel.util';

export interface PackingStaffStats {
  staffId: string;
  name: string | null;
  groups: number;
  parcels: number;
  avgPackMinutes: number | null;
  heldParcels: number;
  quickPackGroups: number;
}

export interface PackingReport {
  from: Date;
  to: Date;
  groups: number;
  orders: number;
  parcels: number;
  /** Duyệt xong → bắt đầu đóng (phút, trung bình; chỉ nhóm có bấm bắt đầu/quét). */
  avgWaitMinutes: number | null;
  /** Bắt đầu đóng → đóng xong (phút, trung bình). */
  avgPackMinutes: number | null;
  /** Kiện từng bị giữ vì lệch cân / kiện đã niêm phong. */
  heldRate: number | null;
  /** Kiện được chấp nhận dù lệch (người khác xem lại). */
  acceptedDespiteDeviation: number;
  /** Kế hoạch duyệt nguyên vẹn (không chỉnh tay) / kế hoạch đã đóng. */
  approvedIntactRate: number | null;
  /** Đơn có số kiện đúng bằng cận dưới (tối thiểu chứng minh được) / đơn. */
  minimalParcelRate: number | null;
  /** Nhóm đóng bằng quét kiểm từng món / nhóm có ghi chế độ đóng. */
  scanRate: number | null;
  /** (13/11/2026) Kiện có ảnh niêm phong / kiện đã niêm phong — xem trước khi bật bắt buộc ảnh. */
  sealPhotoRate: number | null;
  packagingCostVnd: number;
  issues: { damaged: number; missing: number; wrongItem: number };
  byStaff: PackingStaffStats[];
  /** AOFP-763 — tiền bao bì theo loại hàng; tổng `packagingCostVnd` các dòng bằng đúng `packagingCostVnd` của kỳ. */
  byCategory: PackingCategoryStats[];
}

export interface PackingCategoryStats {
  /** Mã `ProductCategory`, hoặc `unknown` khi kế hoạch cũ không ghi loại. */
  category: string;
  /** Đơn có ít nhất một món loại này. */
  orders: number;
  /** Kiện có ít nhất một món loại này. */
  parcels: number;
  /** Phần tiền bao bì của loại này (kiện nhiều loại chia theo tỷ lệ thể tích món). */
  packagingCostVnd: number;
  avgPerOrderVnd: number | null;
  /** Kiện loại này đi túi niêm phong / kiện loại này. */
  mailerRate: number | null;
}

const MINUTE = 60_000;
/** Dữ liệu mẫu trình diễn (is_demo) không tính vào số liệu vận hành. */
export const NOT_DEMO = { is_demo: { $ne: true } } as const;
/** Điều kiện `order_group_id` của báo cáo: chỉ các nhóm này, hoặc trừ các nhóm này. */
export type GroupScope = { $in: Types.ObjectId[] } | { $nin: Types.ObjectId[] };
/** Chỉ các trường báo cáo dùng: đọc đủ mọi kế hoạch trong khoảng, không kéo theo tọa độ xếp và hướng dẫn. */
const PLAN_FIELDS = [
  'orders.order_id', 'orders.status', 'orders.lower_bound_parcels', 'adjustments.kind',
  'approved_at', 'packing_started_at', 'packed_at', 'packed_by', 'pack_mode',
  'parcels.status', 'parcels.order_id', 'parcels.order_ids', 'parcels.box.price_vnd', 'parcels.materials_cost_vnd', 'parcels.zip_bags',
  // AOFP-763 — chia tiền theo loại hàng: chỉ cần cỡ + SKU của món, không kéo toạ độ.
  'parcels.box.kind', 'parcels.placements.sku', 'parcels.placements.dx', 'parcels.placements.dy', 'parcels.placements.dz', 'parcels.placements.order_id',
  'item_profiles.sku', 'item_profiles.product_category',
  'parcels.seal_photo_urls', 'parcels.weighings.is_abnormal', 'parcels.is_abnormal', 'parcels.reviews.action',
].join(' ');

const average = (values: number[]): number | null =>
  values.length === 0 ? null : Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 10) / 10;
const ratio = (part: number, whole: number): number | null =>
  whole === 0 ? null : Math.round((part / whole) * 1000) / 1000;

/**
 * Báo cáo hiệu suất đóng gói (05/10/2026). Đọc kế hoạch `packed` trong khoảng
 * ngày (chỉ mục {status, packed_at}) rồi tính trong bộ nhớ — đủ cho quy mô
 * hiện tại; khi dữ liệu lớn nên chuyển sang bảng tổng hợp chạy định kỳ (Rule #10).
 */
@Injectable()
export class PackingReportService {
  constructor(
    @InjectModel(PackingPlan.name) private readonly planModel: Model<PackingPlanDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(OrderGroup.name) private readonly groupModel: Model<OrderGroupDocument>,
  ) {}

  /**
   * @param groupScope điều kiện nhóm (Bảng điều khiển lọc theo sàn). Không truyền = mọi nhóm trừ nhóm mẫu.
   */
  async summary(fromIso?: string, toIso?: string, staffId?: string, groupScope?: GroupScope): Promise<PackingReport> {
    const to = toIso ? new Date(toIso) : new Date();
    const from = fromIso ? new Date(fromIso) : new Date(to.getTime() - 30 * 24 * 60 * MINUTE);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) {
      throw new AppException(
        PACKING_ERROR_CODES.INVALID_DATE_RANGE,
        'Khoảng ngày không hợp lệ (from phải trước to, định dạng ISO).',
        HttpStatus.BAD_REQUEST,
        { from: fromIso ?? null, to: toIso ?? null },
      );
    }
    const filter: Record<string, unknown> = { status: 'packed', packed_at: { $gte: from, $lt: to } };
    if (staffId) {
      if (!Types.ObjectId.isValid(staffId)) {
        throw new AppException(PACKING_ERROR_CODES.INVALID_ID, 'Mã không hợp lệ.', HttpStatus.BAD_REQUEST);
      }
      filter.packed_by = new Types.ObjectId(staffId);
    }
    const scope = groupScope ?? { $nin: await this.groupModel.distinct('_id', { is_demo: true }) };
    filter.order_group_id = scope;
    const plans = await this.planModel
      .find(filter)
      .select(PLAN_FIELDS)
      .lean();

    const waits: number[] = [];
    const durations: number[] = [];
    let parcels = 0;
    let sealedCount = 0;
    let withPhoto = 0;
    let heldEver = 0;
    let accepted = 0;
    let intact = 0;
    let orders = 0;
    let minimal = 0;
    let scanGroups = 0;
    let modeGroups = 0;
    let cost = 0;
    const issues = { damaged: 0, missing: 0, wrongItem: 0 };
    const staff = new Map<string, { groups: number; parcels: number; durations: number[]; held: number; quick: number }>();
    const categories = new Map<string, { orders: Set<string>; parcels: number; mailers: number; cost: number }>();

    for (const plan of plans) {
      const live = plan.parcels.filter(isLiveParcel);
      parcels += live.length;
      if (plan.approved_at && plan.packing_started_at)
        waits.push((plan.packing_started_at.getTime() - plan.approved_at.getTime()) / MINUTE);
      const duration =
        plan.packing_started_at && plan.packed_at
          ? (plan.packed_at.getTime() - plan.packing_started_at.getTime()) / MINUTE
          : null;
      if (duration !== null) durations.push(duration);
      let held = 0;
      for (const p of live) {
        sealedCount += 1;
        if (p.seal_photo_urls?.length) withPhoto += 1;
        if (p.weighings.some((w) => w.is_abnormal) || p.is_abnormal) held += 1;
        if (p.reviews.some((r) => r.action === 'accept')) accepted += 1;
        cost += packagingCostOf(p);
        // Kế hoạch cũ đọc thô từ DB có thể chưa có item_profiles.
        const profiles = (plan.item_profiles as PackingPlan['item_profiles'] | undefined) ?? [];
        for (const share of splitParcelCostByCategory(p, profiles)) {
          const c = categories.get(share.category) ?? { orders: new Set<string>(), parcels: 0, mailers: 0, cost: 0 };
          for (const id of share.orderIds) c.orders.add(id);
          c.parcels += 1;
          if (p.box.kind === 'mailer') c.mailers += 1;
          c.cost += share.costVnd;
          categories.set(share.category, c);
        }
      }
      heldEver += held;
      if (plan.adjustments.length === 0) intact += 1;
      for (const o of plan.orders) {
        if (o.status === 'canceled') continue;
        orders += 1;
        // AOFP-224 — kiện gộp tính cho mọi đơn có hàng trong kiện.
        const count = live.filter((p) => orderIdsOf(p).some((id) => id.equals(o.order_id))).length;
        if (o.lower_bound_parcels > 0 && count === o.lower_bound_parcels) minimal += 1;
      }
      if (plan.pack_mode) {
        modeGroups += 1;
        if (plan.pack_mode === 'scan') scanGroups += 1;
      }
      if (plan.packed_by) {
        const key = plan.packed_by.toString();
        const s = staff.get(key) ?? { groups: 0, parcels: 0, durations: [], held: 0, quick: 0 };
        s.groups += 1;
        s.parcels += live.length;
        if (duration !== null) s.durations.push(duration);
        s.held += held;
        if (plan.pack_mode === 'quick') s.quick += 1;
        staff.set(key, s);
      }
    }

    // Sự cố đếm theo THỜI ĐIỂM BÁO trên mọi kế hoạch — "trả về lấy hàng" làm kế
    // hoạch bị thay (superseded) nên không nằm trong các kế hoạch packed ở trên.
    const issueFilter: Record<string, unknown> = { 'issues.at': { $gte: from, $lt: to } };
    issueFilter.order_group_id = scope;
    const issuePlans = await this.planModel.find(issueFilter).select('issues').lean();
    for (const plan of issuePlans) {
      for (const i of plan.issues) {
        if (i.at < from || i.at >= to) continue;
        if (staffId && i.by.toString() !== staffId) continue;
        if (i.issue === 'damaged') issues.damaged += 1;
        else if (i.issue === 'missing') issues.missing += 1;
        else issues.wrongItem += 1;
      }
    }

    const users = await this.userModel
      .find({ _id: { $in: [...staff.keys()].map((id) => new Types.ObjectId(id)) } })
      .select('name')
      .lean();
    const names = new Map(users.map((u) => [u._id.toString(), u.name]));

    return {
      from,
      to,
      groups: plans.length,
      orders,
      parcels,
      avgWaitMinutes: average(waits),
      avgPackMinutes: average(durations),
      heldRate: ratio(heldEver, sealedCount),
      acceptedDespiteDeviation: accepted,
      approvedIntactRate: ratio(intact, plans.length),
      minimalParcelRate: ratio(minimal, orders),
      scanRate: ratio(scanGroups, modeGroups),
      sealPhotoRate: ratio(withPhoto, sealedCount),
      packagingCostVnd: Math.round(cost),
      issues,
      byStaff: [...staff.entries()]
        .map(([id, s]) => ({
          staffId: id,
          name: names.get(id) ?? null,
          groups: s.groups,
          parcels: s.parcels,
          avgPackMinutes: average(s.durations),
          heldParcels: s.held,
          quickPackGroups: s.quick,
        }))
        .sort((a, b) => b.parcels - a.parcels),
      byCategory: [...categories.entries()]
        .map(([category, c]) => ({
          category,
          orders: c.orders.size,
          parcels: c.parcels,
          packagingCostVnd: c.cost,
          avgPerOrderVnd: c.orders.size === 0 ? null : Math.round(c.cost / c.orders.size),
          mailerRate: ratio(c.mailers, c.parcels),
        }))
        .sort((a, b) => b.packagingCostVnd - a.packagingCostVnd || a.category.localeCompare(b.category)),
    };
  }
}
