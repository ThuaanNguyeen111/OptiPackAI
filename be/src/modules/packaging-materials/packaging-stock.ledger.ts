import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { PACKAGING_MATERIAL_ERROR_CODES as E } from './packaging-materials.errors';
import { PackagingMaterial, PackagingMaterialDocument } from './schemas/packaging-material.schema';
import { PackagingStock, PackagingStockDocument, StockPool } from './schemas/packaging-stock.schema';

export type PoolCounts = Record<StockPool, number>;

/**
 * Danh mục giữ TỔNG của mã: vật tư (`packaging_materials.qty_*`) hoặc túi zip
 * (`packaging_bags.quantity_on_hand`, túi chỉ có ngăn mới).
 */
export type StockCatalog = 'material' | 'bag';

const EMPTY: PoolCounts = { qty_new: 0, qty_reused: 0, qty_internal: 0 };

/**
 * AOFP-373 — chỗ DUY NHẤT đổi tồn vật tư. Mỗi lần đổi ghi 2 nơi trong cùng transaction:
 * dòng `packaging_stocks` của kho (số thật) và `packaging_materials.qty_*` (tổng mọi kho,
 * để danh mục/dashboard đọc tổng mà không phải cộng).
 */
@Injectable()
export class PackagingStockLedger {
  constructor(
    @InjectModel(PackagingStock.name) private readonly stockModel: Model<PackagingStockDocument>,
    @InjectModel(PackagingMaterial.name) private readonly materialModel: Model<PackagingMaterialDocument>,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  /**
   * Kho của một thao tác: kho người dùng chọn; không chọn mà hệ thống chỉ có 1 kho đang dùng
   * thì lấy kho đó (FE/mobile cũ chưa gửi kho vẫn chạy); nhiều kho thì bắt chọn.
   */
  async resolveWarehouse(id: string | Types.ObjectId | null | undefined, session?: ClientSession): Promise<Types.ObjectId> {
    if (id) {
      if (!Types.ObjectId.isValid(id)) throw new AppException(E.WAREHOUSE_REQUIRED, 'Mã kho không hợp lệ.', HttpStatus.BAD_REQUEST);
      return new Types.ObjectId(id);
    }
    const rows = await this.connection
      .collection('warehouses')
      .find({ is_active: { $ne: false } }, { projection: { _id: 1 }, limit: 2, session })
      .toArray();
    const [only] = rows;
    if (rows.length === 1 && only) return only._id;
    throw new AppException(
      E.WAREHOUSE_REQUIRED,
      rows.length === 0 ? 'Chưa có kho nào — tạo kho trước khi nhập/xuất vật tư.' : 'Có nhiều kho — chọn kho cho thao tác vật tư này.',
      HttpStatus.BAD_REQUEST,
    );
  }

  /** Kho của nhóm đơn (gán lúc giữ chỗ/lấy hàng); nhóm cũ chưa gắn kho → như không chọn kho. */
  async warehouseOfGroup(groupId: Types.ObjectId, session?: ClientSession): Promise<Types.ObjectId> {
    const group = await this.connection
      .collection('order_groups')
      .findOne({ _id: groupId }, { projection: { warehouse_id: 1 }, session });
    return this.resolveWarehouse((group?.warehouse_id as Types.ObjectId | null | undefined) ?? null, session);
  }

  /** Kho của nhóm đơn sở hữu kế hoạch đóng gói. */
  async warehouseOfPlan(planId: Types.ObjectId): Promise<Types.ObjectId> {
    const plan = await this.connection.collection('packing_plans').findOne({ _id: planId }, { projection: { order_group_id: 1 } });
    if (!plan?.order_group_id) return this.resolveWarehouse(null);
    return this.warehouseOfGroup(plan.order_group_id as Types.ObjectId);
  }

  async counts(warehouseId: Types.ObjectId, code: string, session?: ClientSession): Promise<PoolCounts> {
    const row = await this.stockModel.findOne({ warehouse_id: warehouseId, material_code: code }).session(session ?? null).lean();
    return row ? pick(row) : { ...EMPTY };
  }

  /** Tồn tại 1 kho cho nhiều mã (thiếu dòng = 0). Không truyền `codes` = mọi mã có dòng. */
  async countsAt(warehouseId: Types.ObjectId, codes?: string[]): Promise<Map<string, PoolCounts>> {
    const filter = { warehouse_id: warehouseId, ...(codes ? { material_code: { $in: codes } } : {}) };
    const rows = await this.stockModel.find(filter).lean();
    return new Map(rows.map((r) => [r.material_code, pick(r)]));
  }

  /** Tồn 1 mã ở từng kho. */
  async byWarehouse(code: string): Promise<{ warehouseId: Types.ObjectId; counts: PoolCounts }[]> {
    const rows = await this.stockModel.find({ material_code: code }).lean();
    return rows.map((r) => ({ warehouseId: r.warehouse_id, counts: pick(r) }));
  }

  /** Mã thuộc danh mục nào (null = không có) — chuyển kho / xem tồn từng kho dùng chung cho cả túi zip. */
  async catalogOf(code: string): Promise<StockCatalog | null> {
    if (await this.materialModel.exists({ code })) return 'material';
    return (await this.connection.collection('packaging_bags').countDocuments({ code }, { limit: 1 })) > 0 ? 'bag' : null;
  }

  /** Trừ `qty` khỏi 1 ngăn của 1 kho; false = kho không đủ (không đổi gì). */
  async take(
    session: ClientSession, warehouseId: Types.ObjectId, code: string, pool: StockPool, qty: number, catalog: StockCatalog = 'material',
  ): Promise<boolean> {
    if (qty <= 0) return true;
    const ok = await this.stockModel.updateOne(
      { warehouse_id: warehouseId, material_code: code, [pool]: { $gte: qty } },
      { $inc: { [pool]: -qty } },
      { session },
    );
    if (ok.modifiedCount !== 1) return false;
    const total = await this.incTotal(session, catalog, code, pool, -qty);
    // Tổng nhỏ hơn 1 kho = dữ liệu lệch — huỷ cả transaction, báo rõ mã nào (trước đây là lỗi 500 chung chung).
    if (total.modifiedCount !== 1) {
      throw new AppException(
        E.STOCK_TOTAL_MISMATCH,
        `Tồn "${code}" bị lệch giữa số tổng và số theo kho nên chưa trừ được. Báo Admin cân lại tồn (scripts/reconcile-packaging-stock.ts).`,
        HttpStatus.CONFLICT,
        { code, pool },
      );
    }
    return true;
  }

  async put(
    session: ClientSession, warehouseId: Types.ObjectId, code: string, pool: StockPool, qty: number, catalog: StockCatalog = 'material',
  ): Promise<void> {
    if (qty <= 0) return;
    await this.stockModel.updateOne(
      { warehouse_id: warehouseId, material_code: code },
      { $inc: { [pool]: qty } },
      { session, upsert: true },
    );
    await this.incTotal(session, catalog, code, pool, qty);
  }

  /** Cộng/trừ tổng trên danh mục; trừ thì có điều kiện không âm. */
  private async incTotal(
    session: ClientSession, catalog: StockCatalog, code: string, pool: StockPool, delta: number,
  ): Promise<{ modifiedCount: number }> {
    if (catalog === 'bag') {
      if (pool !== 'qty_new') throw new Error(`Túi zip "${code}" chỉ có ngăn mới.`);
      const filter = delta < 0 ? { code, quantity_on_hand: { $gte: -delta } } : { code };
      return this.connection.collection('packaging_bags').updateOne(filter, { $inc: { quantity_on_hand: delta } }, { session });
    }
    const filter = delta < 0 ? { code, [pool]: { $gte: -delta } } : { code };
    return this.materialModel.updateOne(filter, { $inc: { [pool]: delta } }, { session });
  }
}

function pick(r: Partial<PoolCounts>): PoolCounts {
  return { qty_new: r.qty_new ?? 0, qty_reused: r.qty_reused ?? 0, qty_internal: r.qty_internal ?? 0 };
}
