import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ActivityLog, ActivityLogDocument } from '../activity-log/schemas/activity-log.schema';
import { OrderGroupsService } from '../order-groups/order-groups.service';
import { Order, OrderDocument } from '../orders/schemas/order.schema';
import { BinLocation, BinLocationDocument } from '../warehouse/schemas/bin-location.schema';
import { ReturnStatus, ReturnType } from './enums/return.enums';
import type { ReturnRequest, ReturnRequestDocument } from './schemas/return-request.schema';
import { Shipment, ShipmentDocument } from './schemas/shipment.schema';

export type ReturnStep = 'redelivered' | 'restock' | 'created' | 'approved' | 'rejected' | 'canceled' | 'received' | 'inspected' | 'replacement_shipped';

export interface ReturnTimelineEntry {
  step: ReturnStep;
  /** null = phiếu cũ, có người làm nhưng không ghi giờ. */
  at: Date | null;
  by: string | null;
  byName: string | null;
}

export interface ReturnDetail {
  timeline: ReturnTimelineEntry[];
  /** id tài khoản → tên, đủ cho mọi trường `...By` của phiếu. */
  names: Record<string, string>;
  /** id ô kho → mã ô. */
  bins: Record<string, string>;
}

const REMOVED_USER = 'Người dùng đã xoá';

/** Bước tương ứng khi phiếu chuyển sang trạng thái `to`. */
function stepOf(type: ReturnType, to: string | null, from?: string | null): ReturnStep | null {
  // Kiện giao thất bại đang chờ ở kho: chọn giao lại (phiếu đóng) hoặc nhập lại kho.
  if (from === ReturnStatus.WAITING_DECISION) return to === ReturnStatus.CLOSED ? 'redelivered' : 'restock';
  if (to === ReturnStatus.WAITING_DECISION) return null; // hủy lần giao lại, phiếu mở lại
  if (to === ReturnStatus.AWAITING_RECEIPT) return 'approved';
  if (to === ReturnStatus.RECEIVED) return 'received';
  if (to === ReturnStatus.REJECTED) return 'rejected';
  if (to === ReturnStatus.CANCELED) return 'canceled';
  // Hoàn tiền không trả hàng: duyệt là đóng luôn, kho không kiểm gì.
  if (to === ReturnStatus.CLOSED) return type === ReturnType.REFUND_ONLY ? 'approved' : 'inspected';
  return null;
}

/** 25/12/2026 — phần tra thêm cho trang Trả hàng: mã đơn, ai làm bước nào lúc nào, tên người, mã ô. */
@Injectable()
export class ReturnDetailService {
  constructor(
    @InjectModel(Order.name) private readonly orderModel: Model<OrderDocument>,
    @InjectModel(ActivityLog.name) private readonly activityLogModel: Model<ActivityLogDocument>,
    @InjectModel(Shipment.name) private readonly shipmentModel: Model<ShipmentDocument>,
    @InjectModel(BinLocation.name) private readonly binModel: Model<BinLocationDocument>,
    private readonly groups: OrderGroupsService,
  ) {}

  /** Mã đơn của từng phiếu: đơn khách trả, hoặc mọi đơn của nhóm nếu phiếu không gắn 1 đơn. */
  async orderCodes(rows: readonly Pick<ReturnRequestDocument, '_id' | 'source_order_id' | 'order_group_id'>[]): Promise<Map<string, string[]>> {
    if (rows.length === 0) return new Map();
    const orderIds = rows.flatMap((r) => (r.source_order_id ? [r.source_order_id] : []));
    const groupIds = rows.flatMap((r) => (r.source_order_id ? [] : [r.order_group_id]));
    const orders = await this.orderModel
      .find({ $or: [{ _id: { $in: orderIds } }, { consolidated_group_id: { $in: groupIds } }] })
      .select('platform_order_id platform_order_number consolidated_group_id')
      .lean();
    const byOrder = new Map<string, string>();
    const byGroup = new Map<string, string[]>();
    for (const o of orders) {
      const code = o.platform_order_number ?? o.platform_order_id;
      byOrder.set(String(o._id), code);
      const group = String(o.consolidated_group_id);
      byGroup.set(group, [...(byGroup.get(group) ?? []), code]);
    }
    return new Map(rows.map((r) => {
      const own = r.source_order_id ? byOrder.get(String(r.source_order_id)) : undefined;
      return [String(r._id), r.source_order_id ? (own ? [own] : []) : (byGroup.get(String(r.order_group_id)) ?? [])];
    }));
  }

  /** `withMoney` = kèm tên người sửa phí ship (chỉ Admin, Chủ cửa hàng). */
  async detailOf(rma: ReturnRequestDocument, withMoney: boolean): Promise<ReturnDetail> {
    const binIds = rma.inspection.flatMap((l) => (l.bin_location_id ? [l.bin_location_id] : []));
    const [steps, bins] = await Promise.all([
      this.steps(rma),
      binIds.length === 0 ? [] : this.binModel.find({ _id: { $in: binIds } }).select('bin_code').lean(),
    ]);
    const people = [
      rma.created_by, rma.decided_by, rma.received_by, rma.inspected_by,
      ...rma.inspection.map((l) => l.disposed_by),
      ...steps.map((s) => s.by),
      ...(withMoney ? (rma.return_shipping_fee_history ?? []).map((h) => h.by) : []),
    ];
    const names = await this.namesOf(people);
    return {
      timeline: steps.map((s) => ({ ...s, byName: s.by ? (names[s.by] ?? null) : null })),
      names,
      bins: Object.fromEntries(bins.map((b) => [String(b._id), b.bin_code])),
    };
  }

  private async steps(rma: ReturnRequestDocument): Promise<Omit<ReturnTimelineEntry, 'byName'>[]> {
    const [logs, shipment] = await Promise.all([
      this.activityLogModel
        .find({ order_group_id: rma.order_group_id, entity_id: rma._id, category: 'returns', to_status: { $ne: null } })
        .sort({ occurred_at: 1 })
        .select('occurred_at actor_id from_status to_status')
        .lean(),
      rma.replacement_group_id
        ? this.shipmentModel.findOne({ order_group_id: rma.replacement_group_id, direction: 'forward', picked_up_at: { $ne: null } }).select('picked_up_at').lean()
        : null,
    ]);
    const out: Omit<ReturnTimelineEntry, 'byName'>[] = [{ step: 'created', at: rma.created_at ?? null, by: rma.created_by }];
    // Giao thất bại: hệ thống tạo phiếu đúng lúc kho nhận lại kiện.
    if (rma.type === ReturnType.FAILED_DELIVERY) out.push({ step: 'received', at: rma.created_at ?? null, by: rma.received_by });
    const logged = logs.flatMap((l) => {
      const step = stepOf(rma.type, l.to_status, l.from_status);
      return step ? [{ step, at: l.occurred_at, by: l.actor_id }] : [];
    });
    // Giao lại rồi hủy rồi chọn lại: chỉ hiện lựa chọn cuối cùng.
    const decided = logged.filter((s) => s.step === 'redelivered' || s.step === 'restock').at(-1);
    out.push(...logged.filter((s) => (s.step !== 'redelivered' && s.step !== 'restock') || (s === decided && rma.outcome)));
    // Phiếu có trước sổ hoạt động (23/10/2026): lấy phần còn ghi trên phiếu, bước nào không có giờ thì để null.
    for (const old of this.stepsOnSlip(rma)) if (!out.some((s) => s.step === old.step)) out.push(old);
    if (shipment?.picked_up_at) out.push({ step: 'replacement_shipped', at: shipment.picked_up_at, by: null });
    const order: ReturnStep[] = ['created', 'approved', 'rejected', 'received', 'redelivered', 'restock', 'canceled', 'inspected', 'replacement_shipped'];
    return out.sort((a, b) => order.indexOf(a.step) - order.indexOf(b.step));
  }

  private stepsOnSlip(rma: ReturnRequest): Omit<ReturnTimelineEntry, 'byName'>[] {
    const out: Omit<ReturnTimelineEntry, 'byName'>[] = [];
    if (rma.trip) {
      if (rma.inspected_by) out.push({ step: 'inspected', at: rma.closed_at, by: rma.inspected_by });
      return out;
    }
    if (rma.status === ReturnStatus.REJECTED) out.push({ step: 'rejected', at: rma.closed_at, by: rma.decided_by });
    else if (rma.status === ReturnStatus.CANCELED) out.push({ step: 'canceled', at: rma.closed_at, by: rma.decided_by });
    else if (rma.decided_by) out.push({ step: 'approved', at: rma.type === ReturnType.REFUND_ONLY ? rma.closed_at : null, by: rma.decided_by });
    if (rma.received_by) out.push({ step: 'received', at: null, by: rma.received_by });
    if (rma.inspected_by) out.push({ step: 'inspected', at: rma.closed_at, by: rma.inspected_by });
    return out;
  }

  /** Id tài khoản → tên. Phiếu khách gửi trên web ghi `sàn:mã` nên hiện là Khách. */
  private async namesOf(ids: readonly (string | null | undefined)[]): Promise<Record<string, string>> {
    const unique = [...new Set(ids.filter((id): id is string => typeof id === 'string' && id !== ''))];
    const staff = await this.groups.getStaffNames(unique.flatMap((id) => (Types.ObjectId.isValid(id) ? [new Types.ObjectId(id)] : [])));
    return Object.fromEntries(unique.map((id) => {
      if (id.startsWith('system')) return [id, 'Hệ thống'];
      if (id.includes(':')) return [id, 'Khách'];
      return [id, staff.get(id) ?? REMOVED_USER];
    }));
  }
}
