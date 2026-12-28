import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { recordActivity } from '../activity-log/activity-log.util';
import { ActivityLog, ActivityLogDocument } from '../activity-log/schemas/activity-log.schema';
import { LotUnitCost, StockLot, StockLotDocument } from './schemas/stock-lot.schema';
import { StockReceipt, StockReceiptDocument } from './schemas/stock-receipt.schema';
import { StockLotLedger, averageUnitCost, unitCostOf } from './stock-lot.ledger';
import { WAREHOUSE_ERROR_CODES } from './warehouse.errors';

type LotRow = StockLot & { _id: Types.ObjectId };

/** Các lô còn hàng cùng một giá nhập, của một mã trên một ô. */
export interface CostLevel {
  /** null = các lô chưa có giá nhập, không phải giá 0. */
  unitCostVnd: number | null;
  quantity: number;
  lotCount: number;
  /** Ngày nhập kho sớm nhất. */
  receivedFrom: Date;
  /** Có ít nhất một lô mang giá ước tính. */
  estimated: boolean;
  /** Chứa lô cũ nhất, đơn kế tiếp lấy từ lô này. */
  shipsNext: boolean;
}

/** Giá nhập gộp của một mã trên một ô. Chỉ tính lô còn hàng. */
export interface BinCost {
  assignmentId: string;
  binLocationId: string;
  minUnitCostVnd: number | null;
  maxUnitCostVnd: number | null;
  /** Mọi lô còn hàng, gồm lô chưa có giá. */
  lotCount: number;
  /** Cộng các lô đã có giá. */
  totalValueVnd: number;
  /** Số cái thuộc lô chưa có giá, không nằm trong totalValueVnd. */
  missingCostQuantity: number;
  /** Cũ trước. */
  levels: CostLevel[];
}

/**
 * Sửa giá nhập của lô đã nhập. Giá vốn luôn đọc lại từ lô nên tiền lời của ngày cũ đổi theo.
 *
 * Một lần nhập có thể nằm ở nhiều bản ghi lô: phiếu cất 1 SKU vào nhiều ô, rồi chuyển ô tách thêm.
 * Sửa một bản ghi là sửa cả lần nhập đó, và lô hàng hoàn lấy giá từ đó cũng tính lại.
 */
@Injectable()
export class LotCostService {
  private readonly ledger: StockLotLedger;

  constructor(
    @InjectModel(StockLot.name) private readonly lotModel: Model<StockLotDocument>,
    @InjectModel(StockReceipt.name) private readonly receiptModel: Model<StockReceiptDocument>,
    @InjectConnection() private readonly connection: Connection,
    @Optional() @InjectModel(ActivityLog.name) private readonly activityLogModel?: Model<ActivityLogDocument>,
  ) {
    this.ledger = new StockLotLedger(lotModel);
  }

  /** Giá nhập gộp theo ô và mã cho cả kho. Gộp trong MongoDB nên kho nhiều lô vẫn đủ. */
  async costsByBin(warehouseId: string): Promise<BinCost[]> {
    const rows = await this.lotModel.aggregate<{
      _id: { assignment: Types.ObjectId; vnd: number | null };
      bin: Types.ObjectId;
      firstLot: Types.ObjectId;
      receivedFrom: Date;
      quantity: number;
      lotCount: number;
      estimated: number;
    }>([
      { $match: { warehouse_id: new Types.ObjectId(warehouseId), quantity_remaining: { $gt: 0 } } },
      { $sort: { received_at: 1, _id: 1 } },
      {
        $group: {
          _id: { assignment: '$assignment_id', vnd: { $ifNull: ['$unit_cost_vnd', null] } },
          bin: { $first: '$bin_location_id' },
          firstLot: { $first: '$_id' },
          receivedFrom: { $first: '$received_at' },
          quantity: { $sum: '$quantity_remaining' },
          lotCount: { $sum: 1 },
          estimated: { $sum: { $cond: [{ $eq: ['$unit_cost_source', 'estimated'] }, 1, 0] } },
        },
      },
      { $sort: { receivedFrom: 1, firstLot: 1 } },
    ]);
    const bins = new Map<string, BinCost>();
    for (const { _id, bin, ...row } of rows) {
      const key = String(_id.assignment);
      const cost = bins.get(key) ?? {
        assignmentId: key, binLocationId: String(bin), minUnitCostVnd: null, maxUnitCostVnd: null, lotCount: 0, totalValueVnd: 0, missingCostQuantity: 0, levels: [],
      };
      const vnd = _id.vnd;
      cost.levels.push({
        unitCostVnd: vnd, quantity: row.quantity, lotCount: row.lotCount, receivedFrom: row.receivedFrom, estimated: vnd !== null && row.estimated > 0, shipsNext: cost.levels.length === 0,
      });
      cost.lotCount += row.lotCount;
      if (vnd === null) cost.missingCostQuantity += row.quantity;
      else {
        cost.minUnitCostVnd = Math.min(cost.minUnitCostVnd ?? vnd, vnd);
        cost.maxUnitCostVnd = Math.max(cost.maxUnitCostVnd ?? vnd, vnd);
        cost.totalValueVnd += vnd * row.quantity;
      }
      bins.set(key, cost);
    }
    return [...bins.values()];
  }

  /** Trả về mọi bản ghi lô đã đổi giá, gồm lô được yêu cầu. */
  async updateCost(warehouseId: string, lotId: string, unitCostVnd: number, reason: string, actorId: string): Promise<StockLotDocument[]> {
    const target = Types.ObjectId.isValid(lotId) && Types.ObjectId.isValid(warehouseId)
      ? await this.lotModel.findOne({ _id: new Types.ObjectId(lotId), warehouse_id: new Types.ObjectId(warehouseId) }).lean<LotRow>()
      : null;
    if (!target) throw new AppException(WAREHOUSE_ERROR_CODES.LOT_NOT_FOUND, 'Không tìm thấy lô hàng này trong kho.', HttpStatus.NOT_FOUND, { warehouseId, lotId });

    const session = await this.connection.startSession();
    let changed: Types.ObjectId[] = [];
    try {
      await session.withTransaction(async () => {
        const family = await this.sameIntake(target, session);
        const next: LotUnitCost = { unit_cost_vnd: unitCostVnd, unit_cost_source: 'entered' };
        const edited = family.filter((lot) => !sameCost(unitCostOf(lot), next));
        const at = new Date();
        for (const lot of edited) await this.write(lot, next, { reason, auto: false, by: actorId, at }, session);
        // Phiếu nhập hiện đúng giá đã sửa.
        await this.receiptModel.updateMany(
          { 'lines.lot_id': { $in: family.map((lot) => lot._id) } },
          { $set: { 'lines.$[line].unit_cost_vnd': unitCostVnd } },
          { arrayFilters: [{ 'line.lot_id': { $in: family.map((lot) => lot._id) } }], session },
        );
        const followers = await this.repriceReturns(family.map((lot) => lot._id), { reason: `Theo lô gốc ${target.lot_code}: ${reason}`, by: actorId, at }, session);
        changed = [...edited.map((lot) => lot._id), ...followers];
        if (changed.length === 0) return;
        await recordActivity(
          this.activityLogModel,
          {
            category: 'warehouse',
            action: 'stock_lot.unit_cost_updated',
            summary: `Sửa giá nhập lô ${target.lot_code}, SKU ${target.master_sku ?? target.seller_sku}`,
            actorId,
            entityType: 'stock_lot',
            entityId: target._id,
            entityCode: target.lot_code,
            skus: [target.master_sku ?? target.seller_sku],
            note: reason,
            amounts: { fromVnd: unitCostOf(target).unit_cost_vnd, toVnd: unitCostVnd },
          },
          session,
        );
      });
    } finally {
      await session.endSession();
    }
    return this.lotModel.find({ _id: { $in: changed.length > 0 ? changed : [target._id] } }).sort({ received_at: 1, _id: 1 });
  }

  /** Mọi bản ghi của cùng lần nhập: cùng phiếu + cùng SKU, kèm các lô chuyển ô tách ra từ đó. */
  private async sameIntake(target: LotRow, session: ClientSession): Promise<LotRow[]> {
    // Lô chuyển ô cũ không ghi lô gốc, nên lô tách tiếp từ nó trỏ về nó: phải đi thêm một nấc.
    const parent = target.root_lot_id ? await this.lotModel.findById(target.root_lot_id).session(session).lean<LotRow>() : target;
    const near = parent ?? target;
    const origin = (await this.legacyRoot(near, session)) ?? near;
    const roots = origin.receipt_id
      ? await this.lotModel.find({ receipt_id: origin.receipt_id, ...skuOf(origin) }).session(session).lean<LotRow[]>()
      : [origin];
    // Lô chuyển ô tạo trước khi có root_lot_id: chỉ còn mã lô, ngày và SKU để nhận ra.
    const legacy = await this.lotModel
      .find({ source: 'transfer', root_lot_id: null, warehouse_id: origin.warehouse_id, lot_code: origin.lot_code, received_at: origin.received_at, ...skuOf(origin) })
      .session(session)
      .lean<LotRow[]>();
    const [sample] = legacy;
    const legacyOrigin = sample ? await this.legacyRoot(sample, session) : null; // chung một gốc vì điều kiện tìm giống nhau
    const ours = legacyOrigin !== null && roots.some((lot) => lot._id.equals(legacyOrigin._id));
    const parents = [...roots, ...(ours ? legacy : [])];
    const copies = await this.lotModel.find({ root_lot_id: { $in: parents.map((lot) => lot._id) } }).session(session).lean<LotRow[]>();
    return unique([target, ...parents, ...copies]);
  }

  /** Lô gốc của lô chuyển ô cũ; hai phiếu còn hiệu lực trùng mã, ngày và SKU thì không đoán. */
  private async legacyRoot(lot: LotRow, session: ClientSession): Promise<LotRow | null> {
    if (lot.source !== 'transfer' || lot.root_lot_id) return null;
    const found = await this.lotModel
      .find({ source: { $ne: 'transfer' }, warehouse_id: lot.warehouse_id, lot_code: lot.lot_code, received_at: lot.received_at, ...skuOf(lot) })
      .session(session)
      .sort({ _id: 1 })
      .lean<LotRow[]>();
    const canceled = await this.receiptModel
      .find({ _id: { $in: found.flatMap((x) => (x.receipt_id ? [x.receipt_id] : [])) }, status: 'cancelled' })
      .session(session)
      .distinct('_id');
    const live = found.filter((x) => !canceled.some((id) => id.equals(x.receipt_id)));
    const intakes = new Set(live.map((x) => String(x.receipt_id ?? x._id)));
    return intakes.size === 1 ? (live[0] ?? null) : null;
  }

  /** Lô hàng hoàn lấy giá bình quân của các lô gốc: tính lại, rồi tới lô chuyển ô và lô hoàn của chính nó. */
  private async repriceReturns(from: Types.ObjectId[], change: { reason: string; by: string; at: Date }, session: ClientSession): Promise<Types.ObjectId[]> {
    const done: Types.ObjectId[] = [];
    const seen = new Set(from.map(String));
    let sources = from;
    while (sources.length > 0) {
      const returns = (await this.lotModel.find({ 'origin_lots.lot_id': { $in: sources } }).session(session).lean<LotRow[]>()).filter((lot) => !seen.has(String(lot._id)));
      sources = [];
      for (const lot of returns) {
        seen.add(String(lot._id));
        if (lot.cost_history?.some((h) => !h.auto)) continue; // Admin đã nhập giá riêng cho lô này
        const cost = averageUnitCost(await this.ledger.withCurrentCosts(lot.origin_lots ?? [], session));
        if (cost.unit_cost_vnd === null || sameCost(cost, unitCostOf(lot))) continue;
        for (const copy of await this.sameIntake(lot, session)) {
          seen.add(String(copy._id));
          await this.write(copy, cost, { ...change, auto: true }, session);
          done.push(copy._id);
          sources.push(copy._id);
        }
      }
    }
    return done;
  }

  private async write(lot: LotRow, cost: LotUnitCost, change: { reason: string; auto: boolean; by: string; at: Date }, session: ClientSession): Promise<void> {
    const old = unitCostOf(lot);
    await this.lotModel.updateOne(
      { _id: lot._id },
      {
        $set: { unit_cost_vnd: cost.unit_cost_vnd, unit_cost_source: cost.unit_cost_source },
        $push: { cost_history: { from_vnd: old.unit_cost_vnd, to_vnd: cost.unit_cost_vnd, from_source: old.unit_cost_source, ...change } },
      },
      { session },
    );
  }
}

function skuOf(lot: LotRow): Record<string, string> {
  return lot.master_sku ? { master_sku: lot.master_sku } : { platform: lot.platform, shop_id: lot.shop_id, seller_sku: lot.seller_sku };
}

function sameCost(a: LotUnitCost, b: LotUnitCost): boolean {
  return a.unit_cost_vnd === b.unit_cost_vnd && a.unit_cost_source === b.unit_cost_source;
}

function unique(lots: LotRow[]): LotRow[] {
  return [...new Map(lots.map((lot) => [String(lot._id), lot])).values()];
}
