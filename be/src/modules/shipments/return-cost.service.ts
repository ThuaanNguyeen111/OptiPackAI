import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { recordActivity } from '../activity-log/activity-log.util';
import { ActivityLog, ActivityLogDocument } from '../activity-log/schemas/activity-log.schema';
import { isStorefrontPlatform } from '../marketplace-integration/enums/platform.enum';
import { Order, OrderDocument } from '../orders/schemas/order.schema';
import { PackingPlan, PackingPlanDocument, type PlanParcel } from '../packing/schemas/packing-plan.schema';
import { isLiveParcel, packagingCostOf, PLAN_MONEY_FIELDS } from '../packing/utils/parcels.util';
import { orderIdsOf } from '../packing/utils/shared-parcel.util';
import { LiveCarrierService } from '../shipping/live-carrier.service';
import { mapGhnStatus } from './carrier-status.util';
import { ReturnStatus, ReturnType } from './enums/return.enums';
import { ShipmentStatus } from './enums/shipment-status.enum';
import { computeReturnCost, type ReturnCost, type ReturnedParcel } from './return-cost.util';
import { RETURN_ERROR_CODES } from './returns.errors';
import { ReturnRequest, ReturnRequestDocument } from './schemas/return-request.schema';
import { Shipment, ShipmentDocument, type CarrierParcel } from './schemas/shipment.schema';

type PlanLean = Pick<PackingPlan, 'order_group_id' | 'parcels'>;
type ShipmentLean = Pick<
  Shipment,
  'order_group_id' | 'status' | 'carrier_parcels' | 'estimated_cost_vnd'
>;
/** Phiếu cũ đọc thô từ DB có thể thiếu các mảng thêm về sau. */
export type RmaLean = Omit<ReturnRequest, 'packaging_inspection' | 'inspection'> &
  Partial<Pick<ReturnRequest, 'packaging_inspection' | 'inspection'>> & { _id: Types.ObjectId };

const arr = <T>(value: T[] | null | undefined): T[] => value ?? [];
/** Bản ghi cũ đọc thô từ DB có thể thiếu trường tiền → 0. */
const vndOf = (value: number | null | undefined): number => Math.round(value ?? 0);

/**
 * 25/12/2026 — Chi phí shop mất cho từng phiếu trả: gom dữ liệu (kiện đã đóng, phí hãng, đơn thay thế)
 * rồi giao cho `computeReturnCost`. Số tiền luôn tính lúc đọc nên phiếu cũ cũng có, không cần chạy lại dữ liệu.
 */
@Injectable()
export class ReturnCostService {
  private readonly logger = new Logger(ReturnCostService.name);

  constructor(
    @InjectModel(ReturnRequest.name) private readonly returnModel: Model<ReturnRequestDocument>,
    @InjectModel(Shipment.name) private readonly shipmentModel: Model<ShipmentDocument>,
    @InjectModel(PackingPlan.name) private readonly planModel: Model<PackingPlanDocument>,
    @InjectModel(Order.name) private readonly orderModel: Model<OrderDocument>,
    private readonly liveCarrier: LiveCarrierService,
    @Optional() @InjectModel(ActivityLog.name) private readonly activityLogModel?: Model<ActivityLogDocument>,
  ) {}

  async costsFor(rows: readonly RmaLean[]): Promise<Map<string, ReturnCost>> {
    const out = new Map<string, ReturnCost>();
    if (rows.length === 0) return out;
    const groupIds = [...new Set(rows.filter((r) => isStorefrontPlatform(r.platform)).map((r) => String(r.order_group_id)))].map((id) => new Types.ObjectId(id));
    const replacementIds = rows.flatMap((r) => (r.type === ReturnType.EXCHANGE && r.replacement_group_id ? [r.replacement_group_id] : []));
    const packedIds = [...groupIds, ...replacementIds];
    const [siblings, plans, shipments, exchangeGroups] = await Promise.all([
      // Phiếu khác của cùng nhóm: 2 đơn chung thùng trả 2 lần thì thùng chỉ tính 1 lần.
      groupIds.length === 0 ? [] : this.returnModel.find({ order_group_id: { $in: groupIds }, status: ReturnStatus.CLOSED }).lean<RmaLean[]>(),
      this.planModel.find({ order_group_id: { $in: packedIds }, is_active: true, status: 'packed' }).select(PLAN_MONEY_FIELDS).lean<PlanLean[]>(),
      this.shipmentModel
        .find({ order_group_id: { $in: packedIds }, direction: 'forward' })
        .select('order_group_id status carrier_parcels estimated_cost_vnd')
        .lean<ShipmentLean[]>(),
      this.orderModel
        .find({ consolidated_group_id: { $in: groupIds }, origin: 'replacement', resend_root_order_id: null })
        .select('consolidated_group_id')
        .lean<{ consolidated_group_id: Types.ObjectId }[]>(),
    ]);
    const isExchange = new Set(exchangeGroups.map((o) => String(o.consolidated_group_id)));
    const planOf = new Map(plans.map((p) => [String(p.order_group_id), p]));
    const shipmentOf = new Map(shipments.map((s) => [String(s.order_group_id), s]));

    const parcelsOf = (r: RmaLean): ReturnedParcel[] => {
      const key = String(r.order_group_id);
      return this.parcelsOf(r, planOf.get(key), shipmentOf.get(key));
    };
    const settledBy = this.settlements(siblings, parcelsOf);

    for (const r of rows) {
      const id = String(r._id);
      const parcels = parcelsOf(r);
      const settled = r.outcome === 'redelivered' ? new Set<number>() : new Set(
        parcels.map((p) => p.parcelNo).filter((no) => {
          const owner = settledBy.get(`${String(r.order_group_id)}:${String(no)}`);
          return owner !== undefined && owner !== id;
        }),
      );
      const fee = r.return_shipping_fee ?? null;
      out.set(
        id,
        computeReturnCost({
          platform: r.platform,
          type: r.type,
          status: r.status,
          boxState: r.box_state ?? null,
          packagingInspection: r.packaging_inspection ?? [],
          recordedReturnFee: fee ? { amountVnd: fee.amount_vnd, source: fee.source } : null,
          parcels,
          settledParcelNos: settled,
          exchangeOrder: isExchange.has(String(r.order_group_id)),
          redelivered: r.outcome === 'redelivered',
          replacement: r.replacement_group_id
            ? this.replacementOf(planOf.get(String(r.replacement_group_id)), shipmentOf.get(String(r.replacement_group_id)))
            : null,
        }),
      );
    }
    return out;
  }

  /** Bao bì của mỗi kiện thuộc về phiếu đã thu hồi được thùng; không phiếu nào thu hồi thì phiếu đóng sớm nhất. */
  private settlements(closed: RmaLean[], parcelsOf: (r: RmaLean) => ReturnedParcel[]): Map<string, string> {
    const owner = new Map<string, { id: string; recovered: boolean }>();
    const sorted = [...closed].sort((a, b) => (a.closed_at?.getTime() ?? 0) - (b.closed_at?.getTime() ?? 0));
    for (const r of sorted) {
      if (r.type === ReturnType.REFUND_ONLY || r.outcome === 'redelivered') continue;
      const codes = new Set((r.packaging_inspection ?? []).filter((l) => l.recovered_to_reuse).map((l) => l.material_code));
      for (const p of parcelsOf(r)) {
        const key = `${String(r.order_group_id)}:${String(p.parcelNo)}`;
        const recovered = codes.has(p.packCode);
        const current = owner.get(key);
        if (!current || (recovered && !current.recovered)) owner.set(key, { id: String(r._id), recovered });
      }
    }
    return new Map([...owner].map(([key, v]) => [key, v.id]));
  }

  /** Kiện chứa hàng của phiếu: theo đơn của phiếu; bỏ kiện hãng làm mất và kiện không thuộc chuyến đó. */
  private parcelsOf(r: RmaLean, plan: PlanLean | undefined, shipment: ShipmentLean | undefined): ReturnedParcel[] {
    const live = (plan?.parcels ?? []).filter(isLiveParcel);
    const failed = r.type === ReturnType.FAILED_DELIVERY;
    return live.flatMap((p) => {
      if (r.source_order_id && !orderIdsOf(p).some((id) => id.equals(r.source_order_id))) return [];
      const cp = shipment?.carrier_parcels?.find((c) => c.parcel_no === p.parcel_no);
      // Phiếu của đúng một kiện và một chuyến: phí ghi lúc đó, kiện có thể đã đi chuyến khác rồi.
      if (r.trip) {
        if (p.parcel_no !== r.parcel_no) return [];
        const parcel = this.toReturned(p, cp, shipment, live.length);
        return [{ ...parcel, feeTotalVnd: r.trip.outbound_fee_vnd ?? parcel.feeTotalVnd }];
      }
      if (cp?.lost_confirmed_at) return [];
      const state = cp?.carrier_status ? mapGhnStatus(cp.carrier_status) : null;
      if (failed && state === ShipmentStatus.DELIVERED) return [];
      if (!failed && state === ShipmentStatus.RETURNING_TO_WAREHOUSE) return [];
      return [this.toReturned(p, cp, shipment, live.length)];
    });
  }

  private toReturned(p: PlanParcel, cp: CarrierParcel | undefined, shipment: ShipmentLean | undefined, parcelCount: number): ReturnedParcel {
    const fee = parcelFeeOf(cp, shipment, parcelCount);
    return {
      parcelNo: p.parcel_no,
      kind: p.box.kind === 'mailer' ? 'mailer' : 'box',
      packCode: p.box.code,
      packName: p.box.name,
      packPriceVnd: vndOf(p.box.price_vnd),
      // Túi zip theo món đi và về như vật tư: khách mở ra thì mất, kiện giao thất bại thì dùng lại.
      materials: [...arr(p.materials), ...arr(p.zip_bags)].map((m) => ({ code: m.code, name: m.name, quantity: m.quantity, costVnd: Math.round(m.cost_vnd) })),
      feeTotalVnd: fee,
    };
  }

  private replacementOf(plan: PlanLean | undefined, shipment: ShipmentLean | undefined): { feeVnd: number | null; packagingVnd: number | null } {
    const live = (plan?.parcels ?? []).filter(isLiveParcel);
    const fees = live.map((p) => parcelFeeOf(shipment?.carrier_parcels?.find((c) => c.parcel_no === p.parcel_no), shipment, live.length));
    const gone = shipment !== undefined && shipment.status !== ShipmentStatus.CANCELLED;
    return {
      feeVnd: !gone || fees.length === 0 || fees.some((f) => f === null) ? null : fees.reduce<number>((s, f) => s + (f ?? 0), 0),
      packagingVnd: live.length === 0 ? null : live.reduce((s, p) => s + packagingCostOf(p), 0),
    };
  }

  // ------------------------------------------------------------ ghi phí chuyến về

  /** [Admin, Chủ cửa hàng] Nhập phí thật; null = quay về số ước tính. Giữ lại mọi lần đổi. */
  async setReturnFee(id: string, amountVnd: number | null, note: string | null, actorId: string): Promise<ReturnRequestDocument> {
    const rma = await this.load(id);
    const from = rma.return_shipping_fee?.amount_vnd ?? null;
    const at = new Date();
    const updated = await this.returnModel.findOneAndUpdate(
      { _id: rma._id, __v: rma.__v },
      {
        $set: { return_shipping_fee: amountVnd === null ? null : { amount_vnd: amountVnd, source: 'manual', at, by: actorId } },
        $push: { return_shipping_fee_history: { from_vnd: from, to_vnd: amountVnd, source: 'manual', note, by: actorId, at } },
        $inc: { __v: 1 },
      },
      { returnDocument: 'after' },
    );
    if (!updated) throw new AppException(RETURN_ERROR_CODES.STATE_CONFLICT, 'Phiếu vừa được người khác thay đổi — tải lại rồi thử lại.', HttpStatus.CONFLICT, { id });
    await recordActivity(this.activityLogModel, {
      category: 'returns',
      action: 'return.shipping_fee_updated',
      summary: `Phiếu trả ${updated.rma_code}: ${amountVnd === null ? 'bỏ phí ship chuyến về đã nhập' : 'cập nhật phí ship chuyến về'}`,
      actorId,
      orderGroupId: updated.order_group_id,
      entityType: 'return_request',
      entityId: updated._id,
      entityCode: updated.rma_code,
      note,
      amounts: { fromVnd: from, toVnd: amountVnd },
    });
    return updated;
  }

  /**
   * Hỏi hãng phí hoàn đã tính thật của kiện giao thất bại. Người có quyền đã nhập tay thì không ghi đè.
   * Hãng trả 0 = có thể chưa tính tới, nên giữ số ước tính thay vì ghi 0.
   */
  async refreshCarrierFee(id: string): Promise<ReturnRequestDocument> {
    const rma = await this.load(id);
    if (rma.type !== ReturnType.FAILED_DELIVERY || rma.return_shipping_fee?.source === 'manual') return rma;
    const shipment = await this.shipmentModel.findOne({ order_group_id: rma.order_group_id, direction: 'forward' }).lean<Shipment>();
    if (shipment?.carrier_kind !== 'live') return rma;
    const parcels = rma.trip ? [{ carrier_order_code: rma.trip.carrier_order_code }] : (shipment.carrier_parcels ?? []).filter(
      (p) => p.carrier_order_code && !p.lost_confirmed_at && p.carrier_status && mapGhnStatus(p.carrier_status) === ShipmentStatus.RETURNING_TO_WAREHOUSE
        && (!rma.source_order_id || [p.order_id, ...(p.order_ids ?? [])].some((o) => o.equals(rma.source_order_id))),
    );
    if (parcels.length === 0) return rma;
    let total = 0;
    for (const p of parcels) {
      const charges = await this.liveCarrier.orderCharges(shipment.carrier_code ?? '', p.carrier_order_code ?? '');
      if (!charges || charges.returnFeeVnd <= 0) return rma;
      total += charges.returnFeeVnd;
    }
    if (rma.return_shipping_fee?.amount_vnd === total) return rma;
    const at = new Date();
    const updated = await this.returnModel.findOneAndUpdate(
      { _id: rma._id, 'return_shipping_fee.source': { $ne: 'manual' } },
      {
        $set: { return_shipping_fee: { amount_vnd: total, source: 'carrier', at, by: null } },
        $push: { return_shipping_fee_history: { from_vnd: rma.return_shipping_fee?.amount_vnd ?? null, to_vnd: total, source: 'carrier', note: null, by: null, at } },
        $inc: { __v: 1 },
      },
      { returnDocument: 'after' },
    );
    return updated ?? rma;
  }

  /** Gọi sau khi kho kiểm xong; hãng lỗi thì vẫn còn số ước tính nên chỉ ghi log. */
  refreshCarrierFeeSoon(id: string): void {
    void this.refreshCarrierFee(id).catch((error: unknown) => {
      this.logger.warn(`Chưa lấy được phí hoàn của hãng cho phiếu ${id}: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  private async load(id: string): Promise<ReturnRequestDocument> {
    const rma = Types.ObjectId.isValid(id) ? await this.returnModel.findById(id) : null;
    if (!rma) throw new AppException(RETURN_ERROR_CODES.NOT_FOUND, `Không tìm thấy phiếu trả hàng "${id}".`, HttpStatus.NOT_FOUND);
    const none = rma.type === ReturnType.REFUND_ONLY || rma.status === ReturnStatus.REJECTED || rma.status === ReturnStatus.CANCELED;
    if (none || !isStorefrontPlatform(rma.platform)) {
      throw new AppException(RETURN_ERROR_CODES.COST_NOT_APPLICABLE, 'Phiếu này không có phí ship chuyến về để ghi.', HttpStatus.CONFLICT, { id, type: rma.type, status: rma.status, platform: rma.platform });
    }
    return rma;
  }
}

/** Phí hãng của 1 kiện: phí từng kiện; vận đơn không có phí từng kiện thì chia đều báo giá của cả vận đơn. */
/** Kiện chưa có phí hãng thật, đang lấy giá lúc báo giá vận đơn. */
export function isQuotedFee(cp: Pick<CarrierParcel, 'fee' | 'carrier_status' | 'lost_confirmed_at'> | undefined): boolean {
  return cp?.carrier_status !== 'cancel' && !cp?.lost_confirmed_at && !cp?.fee;
}

export function parcelFeeOf(
  cp: Pick<CarrierParcel, 'fee' | 'carrier_status' | 'lost_confirmed_at'> | undefined,
  shipment: Pick<Shipment, 'estimated_cost_vnd'> | undefined,
  parcelCount: number,
): number | null {
  // Kiện hủy, kiện hãng làm mất: shop không trả ship.
  if (cp?.carrier_status === 'cancel' || cp?.lost_confirmed_at) return 0;
  if (cp?.fee) return cp.fee.total;
  const whole = shipment?.estimated_cost_vnd ?? null;
  return whole === null || parcelCount === 0 ? null : Math.round(whole / parcelCount);
}
