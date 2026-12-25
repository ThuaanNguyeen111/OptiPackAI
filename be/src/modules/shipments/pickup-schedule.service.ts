import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';

import { AppException } from '../../common/exceptions/app-exception';
import { vnStartOfDay } from '../carriers/utils/pick-shift.util';
import { OrderGroup, OrderGroupDocument } from '../order-groups/schemas/order-group.schema';
import { GroupFulfillmentStatus } from '../order-groups/enums/group-fulfillment-status.enum';
import { groupCodeLabel } from '../order-groups/utils/group-code.util';
import { PackingPlan, PackingPlanDocument } from '../packing/schemas/packing-plan.schema';
import { parcelsOfPlan } from '../packing/utils/parcels.util';
import { ShippingService } from '../shipping/shipping.service';
import { User, UserDocument } from '../users/schemas/user.schema';
import { ShipmentEventType } from './enums/shipment-event-type.enum';
import { ShipmentStatus } from './enums/shipment-status.enum';
import {
  HANDOVER_MISSING_LABELS,
  HandoverMissingReason,
  parcelAtShop,
  parcelAwaitingHandover,
} from './pickup-handover.util';
import { Shipment, ShipmentDocument } from './schemas/shipment.schema';
import { ShipmentEvent, ShipmentEventDocument } from './schemas/shipment-event.schema';
import { SHIPMENT_ERROR_CODES } from './shipments.errors';
import { ShipmentsService, type ShipmentActor, type ShipmentRecipient } from './shipments.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const HANDOVER_STATUSES: ShipmentStatus[] = [ShipmentStatus.AWAITING_PICKUP, ShipmentStatus.IN_TRANSIT];
const UNBOOKED_LIMIT = 100;

export interface HandoverRef {
  shipment_id: string;
  parcel_no: number;
}

export interface HandoverInput {
  items: HandoverRef[];
  missing?: (HandoverRef & { reason: HandoverMissingReason })[];
}

export interface ScheduleParcel {
  parcelNo: number;
  carrierOrderCode: string | null;
  weightG: number | null;
  carrierStatus: string | null;
  /** Còn ở kho, chưa bàn giao. */
  waiting: boolean;
  /** Hãng chưa báo đã lấy (dù đã bàn giao hay chưa). */
  atShop: boolean;
  handedOverAt: string | null;
  handedOverByName: string | null;
  missingReason: string | null;
}

export interface ScheduleRow {
  shipmentId: string;
  shipmentCode: string;
  orderGroupId: string;
  groupCode: string;
  carrierCode: string | null;
  carrierName: string | null;
  status: string;
  pickupShift: { id: number; title: string; from: string; to: string } | null;
  pickupAt: string | null;
  etaTo: string | null;
  express: boolean;
  deliveryDeadline: string | null;
  /** Ca / giờ hẹn thuộc ngày trước ngày đang xem. */
  previousDay: boolean;
  /** 24/12/2026 — người nhận (tên khác nhau) và các sàn của nhóm đơn. */
  recipientNames: string[];
  platforms: string[];
  parcels: ScheduleParcel[];
}

export interface UnbookedRow {
  orderGroupId: string;
  groupCode: string;
  parcelCount: number;
  weightG: number;
  express: boolean;
  /** Mốc chậm nhất phải tạo vận đơn (chỉ đơn hỏa tốc). */
  handoverDeadline: string | null;
  recipientNames: string[];
  platforms: string[];
}

export interface PickupSchedule {
  date: string;
  isToday: boolean;
  expressWarnMinutes: number;
  canSimulate: boolean;
  rows: ScheduleRow[];
  unbooked: UnbookedRow[];
}

/** 'YYYY-MM-DD' của ngày theo giờ Việt Nam. */
export function vnDateKey(at: Date): string {
  return new Date(at.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** 00:00 giờ Việt Nam của ngày 'YYYY-MM-DD'. */
export function vnDayStart(dateKey: string): Date {
  return new Date(`${dateKey}T00:00:00+07:00`);
}

/** Tên người nhận khác nhau và sàn của một nhóm đơn; không đọc được đơn thì rỗng. */
function recipientOf(recipient: ShipmentRecipient | undefined): { recipientNames: string[]; platforms: string[] } {
  return {
    recipientNames: (recipient?.recipientProducts ?? []).flatMap((row) => row.name ?? []),
    platforms: recipient?.platforms ?? [],
  };
}

const iso = (at: Date | null | undefined): string | null => (at ? at.toISOString() : null);

/** Lịch bàn giao theo ngày và ghi nhận bàn giao kiện cho tài xế (AOFP-771). */
@Injectable()
export class PickupScheduleService {
  constructor(
    @InjectModel(Shipment.name) private readonly shipmentModel: Model<ShipmentDocument>,
    @InjectModel(ShipmentEvent.name) private readonly eventModel: Model<ShipmentEventDocument>,
    @InjectModel(OrderGroup.name) private readonly groupModel: Model<OrderGroupDocument>,
    @InjectModel(PackingPlan.name) private readonly planModel: Model<PackingPlanDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly shippingService: ShippingService,
    private readonly shipmentsService: ShipmentsService,
    @Optional() @InjectModel(User.name) private readonly userModel?: Model<UserDocument>,
  ) {}

  async schedule(date: string | undefined, now = new Date()): Promise<PickupSchedule> {
    const key = date ?? vnDateKey(now);
    const dayStart = vnDayStart(key);
    const dayEnd = new Date(dayStart.getTime() + DAY_MS);
    const isToday = dayStart.getTime() === vnStartOfDay(now).getTime();

    const inDay: Record<string, unknown>[] = [{ pickup_at: { $gte: dayStart, $lt: dayEnd } }];
    // Hôm nay còn gom cả vận đơn chờ lấy từ ngày trước và vận đơn chưa hẹn ca.
    if (isToday) {
      inDay.push({ status: ShipmentStatus.AWAITING_PICKUP, pickup_at: null });
      inDay.push({ status: ShipmentStatus.AWAITING_PICKUP, pickup_at: { $lt: dayStart } });
    }
    const shipments = await this.shipmentModel
      .find({ carrier_kind: 'live', status: { $ne: ShipmentStatus.CANCELLED }, $or: inDay })
      .sort({ pickup_at: 1 });

    const packed = isToday
      ? await this.groupModel
          .find({ fulfillment_status: GroupFulfillmentStatus.PACKED })
          .select('group_code requires_express_carrier delivery_deadline')
          .limit(UNBOOKED_LIMIT)
          .lean()
      : [];
    const shipped = await this.groupModel
      .find({ _id: { $in: shipments.map((s) => s.order_group_id) } })
      .select('group_code requires_express_carrier delivery_deadline')
      .lean();
    const groups = new Map(shipped.map((g) => [String(g._id), g]));
    const recipients = await this.shipmentsService.recipientsByGroup([
      ...shipments.map((s) => String(s.order_group_id)),
      ...packed.map((g) => String(g._id)),
    ]);
    const names = await this.staffNames(
      shipments.flatMap((s) => (s.carrier_parcels ?? []).map((p) => p.handed_over_by ?? null)),
    );

    const rows: ScheduleRow[] = shipments.map((s) => {
      const group = groups.get(String(s.order_group_id));
      const shift = s.pickup_shift ?? null;
      return {
        shipmentId: String(s._id),
        shipmentCode: s.shipment_code,
        orderGroupId: String(s.order_group_id),
        groupCode: groupCodeLabel(group?.group_code),
        carrierCode: s.carrier_code ?? null,
        carrierName: s.carrier_name ?? null,
        status: s.status,
        pickupShift: shift
          ? { id: shift.shift_id, title: shift.title, from: shift.from.toISOString(), to: shift.to.toISOString() }
          : null,
        pickupAt: iso(s.pickup_at),
        etaTo: iso(s.eta_to),
        express: group?.requires_express_carrier === true,
        deliveryDeadline: iso(group?.delivery_deadline),
        previousDay: Boolean(s.pickup_at && s.pickup_at.getTime() < dayStart.getTime()),
        ...recipientOf(recipients.get(String(s.order_group_id))),
        parcels: (s.carrier_parcels ?? [])
          .filter((p) => p.carrier_status !== 'cancel')
          .map((p) => ({
            parcelNo: p.parcel_no,
            carrierOrderCode: p.carrier_order_code ?? null,
            weightG: p.weight_g ?? null,
            carrierStatus: p.carrier_status ?? null,
            waiting: parcelAwaitingHandover(p),
            atShop: parcelAtShop(p),
            handedOverAt: iso(p.handed_over_at),
            handedOverByName: p.handed_over_by ? (names.get(p.handed_over_by) ?? null) : null,
            missingReason: p.handover_missing_reason ?? null,
          })),
      };
    });

    const settings = await this.shippingService.getSettings();
    return {
      date: key,
      isToday,
      expressWarnMinutes: settings.expressWarnMinutes,
      canSimulate: this.shipmentsService.simulatableCarrierStatuses().length > 0,
      rows,
      unbooked: await this.unbookedRows(packed, recipients),
    };
  }

  private async unbookedRows(
    groups: { _id: unknown; group_code?: string | null; requires_express_carrier?: boolean; delivery_deadline?: Date | null }[],
    recipients: Map<string, ShipmentRecipient>,
  ): Promise<UnbookedRow[]> {
    if (groups.length === 0) return [];
    const plans = await this.planModel.find({
      order_group_id: { $in: groups.map((g) => new Types.ObjectId(String(g._id))) },
      status: { $in: ['approved', 'packed'] },
    });
    const parcels = new Map(plans.map((plan) => [String(plan.order_group_id), parcelsOfPlan(plan)]));
    return groups.map((g) => {
      const list = parcels.get(String(g._id)) ?? [];
      return {
        orderGroupId: String(g._id),
        groupCode: groupCodeLabel(g.group_code),
        parcelCount: list.length,
        weightG: list.reduce((sum, p) => sum + (p.actualWeightKg !== null ? p.actualWeightKg * 1000 : p.estimatedWeightG), 0),
        express: g.requires_express_carrier === true,
        handoverDeadline: g.requires_express_carrier && g.delivery_deadline
          ? this.shipmentsService.expressCreateDeadline(g.delivery_deadline).toISOString()
          : null,
        ...recipientOf(recipients.get(String(g._id))),
      };
    });
  }

  private async staffNames(ids: (string | null)[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((id): id is string => Boolean(id) && Types.ObjectId.isValid(id ?? '')))];
    if (!this.userModel || unique.length === 0) return new Map();
    const users = await this.userModel.find({ _id: { $in: unique } }).select('name').lean();
    return new Map(users.map((u) => [String(u._id), u.name]));
  }

  /**
   * Ghi nhận kiện đã đưa cho tài xế (và kiện thiếu kèm lý do). Chỉ lưu ở nhà mình: trạng thái vận đơn
   * vẫn do hãng báo. Tất cả hoặc không; kiện đã được người khác bàn giao trả 409.
   */
  async handover(input: HandoverInput, actor: ShipmentActor, now = new Date()): Promise<{ handedOver: number; missing: number }> {
    const missing = input.missing ?? [];
    if (input.items.length === 0 && missing.length === 0) {
      throw new AppException(SHIPMENT_ERROR_CODES.HANDOVER_NOT_ALLOWED, 'Chưa chọn kiện nào.', HttpStatus.BAD_REQUEST);
    }
    const ids = [...new Set([...input.items, ...missing].map((ref) => ref.shipment_id))];
    await this.connection.transaction(async (session) => {
      for (const id of ids) {
        const shipment = await this.shipmentModel.findById(id).session(session);
        if (!shipment) {
          throw new AppException(SHIPMENT_ERROR_CODES.NOT_FOUND, 'Không tìm thấy vận đơn.', HttpStatus.NOT_FOUND, { shipmentId: id });
        }
        if (shipment.carrier_kind !== 'live' || !HANDOVER_STATUSES.includes(shipment.status)) {
          throw new AppException(
            SHIPMENT_ERROR_CODES.HANDOVER_NOT_ALLOWED,
            `Vận đơn ${shipment.shipment_code} không ở bước chờ bàn giao.`,
            HttpStatus.CONFLICT,
            { shipmentId: id, status: shipment.status },
          );
        }
        const give = input.items.filter((ref) => ref.shipment_id === id).map((ref) => ref.parcel_no);
        const lack = missing.filter((ref) => ref.shipment_id === id);
        this.assertWaiting(shipment, [...give, ...lack.map((ref) => ref.parcel_no)]);

        const set: Record<string, unknown> = {};
        const arrayFilters: Record<string, unknown>[] = [];
        give.forEach((parcelNo, index) => {
          const tag = `g${String(index)}`;
          set[`carrier_parcels.$[${tag}].handed_over_at`] = now;
          set[`carrier_parcels.$[${tag}].handed_over_by`] = actor.userId;
          set[`carrier_parcels.$[${tag}].handover_missing_reason`] = null;
          arrayFilters.push({ [`${tag}.parcel_no`]: parcelNo });
        });
        lack.forEach((ref, index) => {
          const tag = `m${String(index)}`;
          set[`carrier_parcels.$[${tag}].handover_missing_reason`] = ref.reason;
          arrayFilters.push({ [`${tag}.parcel_no`]: ref.parcel_no });
        });
        const result = await this.shipmentModel.updateOne(
          { _id: shipment._id, __v: shipment.__v },
          { $set: set, $inc: { __v: 1 } },
          { arrayFilters, session },
        );
        if (result.modifiedCount !== 1) {
          throw new AppException(
            SHIPMENT_ERROR_CODES.STATE_CONFLICT,
            'Vận đơn vừa được người khác cập nhật — tải lại rồi thử lại.',
            HttpStatus.CONFLICT,
            { shipmentId: id },
          );
        }
        const notes = [
          give.length > 0 ? `Bàn giao kiện ${give.join(', ')} cho ${shipment.carrier_name ?? 'hãng'}` : null,
          ...lack.map((ref) => `Thiếu kiện ${String(ref.parcel_no)}: ${HANDOVER_MISSING_LABELS[ref.reason]}`),
        ].filter(Boolean);
        await this.eventModel.create(
          [
            {
              shipment_id: shipment._id,
              order_group_id: shipment.order_group_id,
              event_type: ShipmentEventType.HANDED_OVER,
              status_from: shipment.status,
              status_to: shipment.status,
              attempt_no: shipment.attempt_count,
              actor_id: actor.userId,
              actor_role: actor.role,
              note: notes.join('; '),
              occurred_at: now,
            },
          ],
          { session },
        );
      }
    });
    return { handedOver: input.items.length, missing: missing.length };
  }

  private assertWaiting(shipment: ShipmentDocument, parcelNos: number[]): void {
    const byNo = new Map((shipment.carrier_parcels ?? []).map((p) => [p.parcel_no, p]));
    const handed = parcelNos.filter((no) => byNo.get(no)?.handed_over_at);
    if (handed.length > 0) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.PICKUP_ALREADY_HANDED_OVER,
        `Kiện ${handed.join(', ')} của ${shipment.shipment_code} đã được bàn giao trước đó.`,
        HttpStatus.CONFLICT,
        { shipmentId: String(shipment._id), parcels: handed },
      );
    }
    const refused = parcelNos.filter((no) => {
      const parcel = byNo.get(no);
      return !parcel || !parcelAwaitingHandover(parcel);
    });
    if (refused.length > 0) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.HANDOVER_NOT_ALLOWED,
        `Kiện ${refused.join(', ')} của ${shipment.shipment_code} chưa có mã hãng hoặc hãng đã báo lấy rồi.`,
        HttpStatus.CONFLICT,
        { shipmentId: String(shipment._id), parcels: refused },
      );
    }
  }
}
