import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { resolveMasterSkus } from '../../master-skus/stock-key.util';
import { MarketplaceSkuMapping, MarketplaceSkuMappingDocument } from '../../master-skus/schemas/marketplace-sku-mapping.schema';
import { MarketplacePlatform } from '../../marketplace-integration/enums/platform.enum';
import { OrderGroup, OrderGroupDocument } from '../../order-groups/schemas/order-group.schema';
import { PickEvent, PickEventDocument } from '../../order-groups/schemas/pick-event.schema';
import { NOT_DEMO } from '../../packing/packing-report.service';
import { InventoryMovement, InventoryMovementDocument, StockAdjustReason } from '../../warehouse/schemas/inventory-movement.schema';
import { StockLot, StockLotDocument, type LotAllocation } from '../../warehouse/schemas/stock-lot.schema';
import { StockLotLedger, netLotsInHand, unitCostOf } from '../../warehouse/stock-lot.ledger';
import type { UnitCost } from './expected.util';
import { warehouseLoss, type PickedGoods, type ProfitEntry, type ProfitReason } from './goods-cost.util';

export interface StockSku {
  platform: MarketplacePlatform;
  shopId: string;
  sku: string;
}
export const stockSkuKey = (i: StockSku): string => `${i.platform}|${i.shopId}|${i.sku}`;

type PickRow = Pick<PickEvent, 'order_group_id' | 'seller_sku' | 'scanned_quantity' | 'lot_allocations' | 'pick_round' | 'kind' | 'created_at'>;
type ShelfRow = Pick<InventoryMovement, 'seller_sku' | 'master_sku' | 'delta' | 'lot_allocations' | 'ref_id' | 'created_at'>;
interface LossRow {
  groupId: string;
  at: Date;
  reason: ProfitReason;
  sku: string;
  units: number;
  lots: LotAllocation[];
}

/** Đọc hàng nhóm đơn đã lấy khỏi kho kèm giá nhập đang ghi ở lô. CHỈ ĐỌC, tính lúc gọi nên sửa giá là số đổi theo. */
@Injectable()
export class GoodsCostService {
  private readonly ledger: StockLotLedger;

  constructor(
    @InjectModel(PickEvent.name) private readonly pickModel: Model<PickEventDocument>,
    @InjectModel(InventoryMovement.name) private readonly movementModel: Model<InventoryMovementDocument>,
    @InjectModel(OrderGroup.name) private readonly groupModel: Model<OrderGroupDocument>,
    @InjectModel(StockLot.name) private readonly lotModel: Model<StockLotDocument>,
    @InjectModel(MarketplaceSkuMapping.name) private readonly mappingModel: Model<MarketplaceSkuMappingDocument>,
  ) {
    this.ledger = new StockLotLedger(lotModel);
  }

  /** Hàng đang giữ của lượt lấy hiện tại (đã trừ món hỏng, món trả kệ), theo nhóm rồi theo SKU. */
  async pickedOf(groupIds: Types.ObjectId[]): Promise<Map<string, Map<string, PickedGoods>>> {
    const out = new Map<string, Map<string, PickedGoods>>();
    if (groupIds.length === 0) return out;
    const [groups, events] = await Promise.all([
      this.groupModel.find({ _id: { $in: groupIds } }).select('pick_round').lean<{ _id: Types.ObjectId; pick_round?: number }[]>(),
      this.pickModel
        .find({ order_group_id: { $in: groupIds }, restocked_at: null })
        .select('order_group_id seller_sku scanned_quantity lot_allocations pick_round')
        .sort({ _id: 1 })
        .lean<PickRow[]>(),
    ]);
    const roundOf = new Map(groups.map((g) => [String(g._id), g.pick_round ?? 0]));
    const rows = new Map<string, Map<string, PickRow[]>>();
    for (const e of events) {
      const groupId = String(e.order_group_id);
      if ((e.pick_round as number | undefined ?? 0) !== roundOf.get(groupId)) continue; // lượt đã hủy
      const bySku = rows.get(groupId) ?? new Map<string, PickRow[]>();
      rows.set(groupId, bySku.set(e.seller_sku, [...(bySku.get(e.seller_sku) ?? []), e]));
    }
    const held = [...rows].flatMap(([groupId, bySku]) =>
      [...bySku].map(([sku, list]) => ({ groupId, sku, units: list.reduce((sum, e) => sum + e.scanned_quantity, 0), lots: netLotsInHand(list) })),
    ).filter((h) => h.units > 0);
    const goods = await this.priced(held);
    held.forEach((h, i) => {
      const bySku = out.get(h.groupId) ?? new Map<string, PickedGoods>();
      const row = goods[i];
      if (row) out.set(h.groupId, bySku.set(h.sku, row));
    });
    return out;
  }

  /**
   * Hàng mất trong lúc lấy và đóng gói, từ `from` trở đi. Ba đường không trùng nhau: hỏng trên kệ ghi sổ kho,
   * hỏng sau khi quét và bị loại lúc đóng ghi ở lượt lấy hàng. Tính cả lượt lấy đã hủy vì món hỏng thì mất thật.
   */
  async losses(platforms: readonly MarketplacePlatform[], from: Date, onlyGroup?: Types.ObjectId): Promise<ProfitEntry[]> {
    if (platforms.length === 0) return [];
    const [picks, shelf] = await Promise.all([
      this.pickModel
        .find({ kind: { $in: ['pick_damage', 'pack_issue'] }, created_at: { $gte: from }, ...(onlyGroup ? { order_group_id: onlyGroup } : {}) })
        .select('order_group_id seller_sku scanned_quantity lot_allocations kind created_at')
        .lean<PickRow[]>(),
      this.movementModel
        .find({ type: 'adjust', reason_code: StockAdjustReason.DAMAGED, ref_type: 'order_group', created_at: { $gte: from }, ...(onlyGroup ? { ref_id: String(onlyGroup) } : {}) })
        .select('seller_sku master_sku delta lot_allocations ref_id created_at')
        .lean<ShelfRow[]>(),
    ]);
    const rows: LossRow[] = [
      ...picks.map((e): LossRow => ({
        groupId: String(e.order_group_id),
        at: e.created_at ?? from,
        reason: e.kind === 'pack_issue' ? 'rejected_at_packing' : 'damaged_after_pick',
        sku: e.seller_sku,
        units: Math.abs(e.scanned_quantity),
        lots: e.lot_allocations ?? [],
      })),
      ...shelf.map((m): LossRow => ({
        groupId: m.ref_id ?? '',
        at: m.created_at,
        reason: 'damaged_on_shelf',
        sku: m.master_sku ?? m.seller_sku,
        units: Math.abs(m.delta),
        lots: m.lot_allocations as LotAllocation[] | undefined ?? [],
      })),
    ].filter((row) => Types.ObjectId.isValid(row.groupId));
    const groups = await this.groupModel
      .find({ _id: { $in: [...new Set(rows.map((r) => r.groupId))].map((id) => new Types.ObjectId(id)) }, platform: { $in: [...platforms] }, ...NOT_DEMO })
      .distinct('_id');
    const wanted = new Set(groups.map(String));
    const own = rows.filter((r) => wanted.has(r.groupId));
    const goods = await this.priced(own);
    return own.flatMap((row, i) => {
      const g = goods[i];
      return g ? [warehouseLoss({ groupId: row.groupId, orderIds: [], at: row.at, reason: row.reason, sku: row.sku, goods: g })] : [];
    });
  }

  /**
   * Giá vốn ước tính cho hàng chưa lấy: bình quân các lô còn hàng có giá; hết hàng thì lô có giá nhập gần nhất.
   * Khóa của kết quả là `platform|shop_id|sku` của đơn.
   */
  async stockCostOf(items: readonly StockSku[]): Promise<Map<string, UnitCost>> {
    const out = new Map<string, UnitCost>();
    const wanted = new Map(items.map((i) => [stockSkuKey(i), i]));
    if (wanted.size === 0) return out;
    const shops = new Map<string, StockSku[]>();
    for (const i of wanted.values()) shops.set(`${i.platform}|${i.shopId}`, [...(shops.get(`${i.platform}|${i.shopId}`) ?? []), i]);
    const masters = new Map<string, string>();
    await Promise.all([...shops.values()].map(async (rows) => {
      const [first] = rows;
      if (!first) return;
      const found = await resolveMasterSkus(this.mappingModel, first.platform, first.shopId, rows.map((r) => r.sku));
      for (const r of rows) { const master = found.get(r.sku); if (master) masters.set(stockSkuKey(r), master); }
    }));
    const loose = [...wanted.values()].filter((i) => !masters.has(stockSkuKey(i)));
    const lots = await this.lotModel
      .find({
        unit_cost_vnd: { $ne: null },
        $or: [{ master_sku: { $in: [...new Set(masters.values())] } }, ...loose.map((i) => ({ platform: i.platform, shop_id: i.shopId, seller_sku: i.sku, master_sku: null }))],
      })
      .select('platform shop_id seller_sku master_sku quantity_remaining unit_cost_vnd unit_cost_source received_at')
      .sort({ received_at: -1 })
      .lean<StockLot[]>();
    for (const [key, i] of wanted) {
      const master = masters.get(key);
      const platform: string = i.platform;
      const own = lots.filter((l) => (master ? l.master_sku === master : !l.master_sku && l.platform === platform && l.shop_id === i.shopId && l.seller_sku === i.sku));
      const inStock = own.filter((l) => l.quantity_remaining > 0);
      const units = inStock.reduce((sum, l) => sum + l.quantity_remaining, 0);
      const used = units > 0 ? inStock : own.slice(0, 1);
      if (used.length === 0) continue;
      out.set(key, {
        unitCostVnd: units > 0 ? used.reduce((sum, l) => sum + (l.unit_cost_vnd ?? 0) * l.quantity_remaining, 0) / units : (used[0]?.unit_cost_vnd ?? null),
        estimated: used.some((l) => l.unit_cost_source === 'estimated'),
      });
    }
    return out;
  }

  /** Gắn giá đang ghi ở lô; mất lô thì dùng giá chụp lúc lấy; không có cả hai thì để là chưa có giá. */
  private async priced(rows: readonly { units: number; lots: LotAllocation[] }[]): Promise<PickedGoods[]> {
    const costs = await this.ledger.costsOf([...new Set(rows.flatMap((r) => r.lots.map((l) => String(l.lot_id))))].map((id) => new Types.ObjectId(id)));
    return rows.map((r) => ({
      units: r.units,
      lots: r.lots.map((l) => {
        const now = costs.get(String(l.lot_id));
        const cost = now && now.unit_cost_vnd !== null ? now : unitCostOf(l);
        return { lotCode: l.lot_code, quantity: l.quantity, unitCostVnd: cost.unit_cost_vnd, estimated: cost.unit_cost_source === 'estimated' };
      }),
    }));
  }
}
