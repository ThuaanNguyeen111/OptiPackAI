import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { CategoriesService } from '../categories/categories.service';
import { ACTIVE_SELLER_SKU_FILTER, ProductMaster, ProductMasterDocument } from '../product-master/schemas/product-master.schema';
import { Color, ColorDocument } from './schemas/color.schema';
import { MasterSku, MasterSkuDocument } from './schemas/master-sku.schema';
import { MarketplaceSkuMapping, MarketplaceSkuMappingDocument } from './schemas/marketplace-sku-mapping.schema';
import {
  CreateColorDto, CreateMappingDto, CreateMasterSkuDto, ReplaceCheckQueryDto, ReplaceMasterSkuDto, UpdateColorDto, UpdateMasterSkuDto,
} from './dto/master-sku.dto';
import { MASTER_SKU_ERROR_CODES as E } from './master-skus.errors';
import { MarketplacePlatform, PLATFORM_LABELS } from '../marketplace-integration/enums/platform.enum';
import { SkuBinAssignment, SkuBinAssignmentDocument } from '../warehouse/schemas/sku-bin-assignment.schema';
import { InventoryMovement, InventoryMovementDocument } from '../warehouse/schemas/inventory-movement.schema';
import { StockLot, StockLotDocument } from '../warehouse/schemas/stock-lot.schema';
import { StockLotLedger } from '../warehouse/stock-lot.ledger';
import {
  StockReservation,
  StockReservationDocument,
  StockReservationTotal,
  StockReservationTotalDocument,
} from '../order-groups/schemas/stock-reservation.schema';
import { moveReservations } from '../order-groups/reservation-key.util';
import { Order, OrderDocument } from '../orders/schemas/order.schema';
import { notPackableStatuses } from '../orders/order-sync-policy';
import { stockKeyOf } from './stock-key.util';
import { normalizeSellerSku } from './seller-sku.util';

/**
 * 20/12/2026 — chọn liên kết còn lại để dòng tồn đổi sang mã sàn của nó khi bỏ nối 1 SKU sàn:
 * ưu tiên cùng sàn + cùng shop, rồi liên kết tạo gần nhất.
 */
export function pickSuccessorMapping<T extends { platform: string; shop_id: string; created_at?: Date }>(
  removed: { platform: string; shop_id: string },
  others: T[],
): T | null {
  const time = (m: T): number => m.created_at?.getTime() ?? 0;
  const sorted = [...others].sort((a, b) => {
    const aSame = a.platform === removed.platform && a.shop_id === removed.shop_id ? 1 : 0;
    const bSame = b.platform === removed.platform && b.shop_id === removed.shop_id ? 1 : 0;
    return bSame - aSame || time(b) - time(a);
  });
  return sorted[0] ?? null;
}

export function buildMasterSkuCode(p: { category_code: string; model_no: number; color_code: string; size: string }): string {
  return `${p.category_code}-${String(p.model_no).padStart(3, '0')}-${p.color_code}-${p.size}`;
}

/** 22/10/2026 — tách mã theo quy tắc `{DANH MỤC}-{3 số mẫu}-{MÀU}-{SIZE}`; sai dạng → null. */
export function parseMasterSkuCode(code: string): { category_code: string; model_no: number; color_code: string; size: string } | null {
  const m = /^([A-Z0-9]{2,12})-(\d{3})-([A-Z]{2,10})-([A-Z0-9.]{1,6})$/.exec(code.trim().toUpperCase());
  if (!m) return null;
  const modelNo = Number(m[2]);
  if (modelNo < 1) return null;
  return { category_code: m[1] ?? '', model_no: modelNo, color_code: m[3] ?? '', size: m[4] ?? '' };
}

/** 22/10/2026 — người tạo của SKU nội bộ tự sinh từ SKU AURELLE đúng quy tắc. */
/** 20/12/2026 — 1 lý do không thay thế được (replace-check trả cả danh sách). */
export interface ReplaceIssue {
  code: string;
  message: string;
  status: HttpStatus;
  details?: Record<string, unknown>;
}

export interface ReplaceCheckResult {
  currentSku: string;
  newSku: string;
  allowed: boolean;
  issues: { code: string; message: string }[];
  mappings: { platform: string; shopId: string; sellerSku: string }[];
}

export const AUTO_CREATE_ACTOR = 'system:auto-create';

/** 22/10/2026 — người tạo của liên kết SKU tự nối (sổ cái ghi actor này). */
export const AUTO_MAP_ACTOR = 'system:auto-map';

// 10/11/2026 (BE-5) — hàm chuyển sang ./seller-sku.util.ts; giữ re-export cho các chỗ import cũ.
export { normalizeSellerSku } from './seller-sku.util';

/**
 * ===================================================================
 * K4a (27/09/2026) — DANH MỤC MÀU + SKU NỘI BỘ + NỐI SKU SÀN
 * ===================================================================
 * Mã SKU nội bộ do hệ thống GHÉP (không cho gõ tay) -> luôn đúng quy ước.
 * Màu và size được kiểm theo danh mục chuẩn -> hết lệch "DEN"/"DENN".
 * Nối SKU sàn: chỉ nối được SKU đã ĐỒNG BỘ về (product_master) -> hết gõ sai.
 * Tồn kho ở K4a VẪN tính theo SKU sàn; K4b mới chuyển sang tính theo SKU nội bộ.
 * ===================================================================
 */
@Injectable()
export class MasterSkusService {
  private readonly logger = new Logger(MasterSkusService.name);

  constructor(
    @InjectModel(Color.name) private readonly colorModel: Model<ColorDocument>,
    @InjectModel(MasterSku.name) private readonly skuModel: Model<MasterSkuDocument>,
    @InjectModel(MarketplaceSkuMapping.name) private readonly mappingModel: Model<MarketplaceSkuMappingDocument>,
    @InjectModel(ProductMaster.name) private readonly productMasterModel: Model<ProductMasterDocument>,
    private readonly categoriesService: CategoriesService,
    @InjectConnection() private readonly connection: Connection,
    // K4b — gắn nhãn / gộp tồn khi nối SKU
    @InjectModel(SkuBinAssignment.name) private readonly assignmentModel: Model<SkuBinAssignmentDocument>,
    @InjectModel(InventoryMovement.name) private readonly movementModel: Model<InventoryMovementDocument>,
    // 15/10/2026 — lô hàng đi theo dòng tồn khi gộp/đổi nhãn SKU nội bộ.
    @Optional() @InjectModel(StockLot.name) stockLotModel?: Model<StockLotDocument>,
    // 21/10/2026 — giữ chỗ đi theo khóa tồn khi nối / bỏ nối / thay SKU nội bộ.
    @Optional() @InjectModel(StockReservation.name) private readonly reservationModel?: Model<StockReservationDocument>,
    @Optional() @InjectModel(StockReservationTotal.name) private readonly reservationTotalModel?: Model<StockReservationTotalDocument>,
    // 20/12/2026 — bỏ nối: kiểm đơn chưa xử lý xong của SKU sàn đang giữ hàng.
    @Optional() @InjectModel(Order.name) private readonly orderModel?: Model<OrderDocument>,
  ) {
    this.lots = new StockLotLedger(stockLotModel);
  }

  private readonly lots: StockLotLedger;

  // ------------------------------------------------------------ màu

  async createColor(dto: CreateColorDto): Promise<ColorDocument> {
    try {
      return await this.colorModel.create({ code: dto.code, name: dto.name, hex: dto.hex ?? null });
    } catch (error: unknown) {
      if (this.isDup(error)) this.fail(E.COLOR_CODE_IN_USE, `Mã màu "${dto.code}" đã tồn tại.`, HttpStatus.CONFLICT);
      throw error;
    }
  }

  async listColors(includeInactive = false): Promise<ColorDocument[]> {
    return this.colorModel.find(includeInactive ? {} : { is_active: true }).sort({ code: 1 });
  }

  async updateColor(code: string, dto: UpdateColorDto): Promise<ColorDocument> {
    const set: Record<string, unknown> = {};
    if (dto.name !== undefined) set.name = dto.name;
    if (dto.hex !== undefined) set.hex = dto.hex;
    if (Object.keys(set).length === 0) this.fail(E.NOTHING_TO_UPDATE, 'Không có trường nào để cập nhật.', HttpStatus.BAD_REQUEST);
    const updated = await this.colorModel.findOneAndUpdate({ code }, { $set: set }, { returnDocument: 'after' });
    if (!updated) this.fail(E.COLOR_NOT_FOUND, `Không tìm thấy màu "${code}".`, HttpStatus.NOT_FOUND);
    return updated;
  }

  async setColorActive(code: string, active: boolean): Promise<ColorDocument> {
    if (!active) {
      const used = await this.skuModel.countDocuments({ color_code: code, is_active: true });
      if (used > 0) this.fail(E.COLOR_IN_USE, `Còn ${String(used)} SKU nội bộ đang dùng màu "${code}".`, HttpStatus.CONFLICT);
    }
    const updated = await this.colorModel.findOneAndUpdate({ code }, { $set: { is_active: active } }, { returnDocument: 'after' });
    if (!updated) this.fail(E.COLOR_NOT_FOUND, `Không tìm thấy màu "${code}".`, HttpStatus.NOT_FOUND);
    return updated;
  }

  private async assertActiveColor(code: string): Promise<void> {
    const c = await this.colorModel.findOne({ code });
    if (!c) this.fail(E.COLOR_NOT_FOUND, `Màu "${code}" chưa có trong danh mục màu — khai màu trước.`, HttpStatus.BAD_REQUEST);
    if (!c.is_active) this.fail(E.COLOR_INACTIVE, `Màu "${code}" đã bị vô hiệu hóa.`, HttpStatus.CONFLICT);
  }

  // ------------------------------------------------------- SKU nội bộ

  async create(dto: CreateMasterSkuDto, actorId: string, session?: ClientSession): Promise<MasterSkuDocument> {
    const category = await this.categoriesService.getActiveLevel2(dto.category_code);
    if (!category.size_scale.includes(dto.size)) {
      this.fail(E.SIZE_NOT_IN_SCALE, `Size "${dto.size}" không thuộc thang size của "${category.code}" (${category.size_scale.join(', ')}).`, HttpStatus.BAD_REQUEST);
    }
    await this.assertActiveColor(dto.color_code);
    const code = buildMasterSkuCode(dto);
    try {
      const [doc] = await this.skuModel.create([{
        master_sku: code,
        category_code: dto.category_code,
        model_no: dto.model_no,
        color_code: dto.color_code,
        size: dto.size,
        name: dto.name,
        gender: dto.gender ?? 'unisex',
        length_cm: dto.length_cm ?? null,
        width_cm: dto.width_cm ?? null,
        height_cm: dto.height_cm ?? null,
        weight_kg: dto.weight_kg ?? null,
        is_fragile: dto.is_fragile ?? false,
        created_by: actorId,
      }], { session });
      if (!doc) throw new Error('Tạo SKU nội bộ không trả về document');
      // 22/10/2026 — SKU sàn trùng đúng mã vừa tạo (VD AURELLE đặt theo quy tắc OptiPack) → tự nối.
      if (!session) await this.autoMapForMaster(code);
      return doc;
    } catch (error: unknown) {
      if (this.isDup(error)) this.fail(E.ALREADY_EXISTS, `SKU nội bộ "${code}" đã tồn tại.`, HttpStatus.CONFLICT);
      throw error;
    }
  }

  /**
   * 22/10/2026 — TỰ NỐI SKU sàn với SKU nội bộ CÙNG MÃ (không phân biệt hoa thường).
   * AURELLE đặt SKU theo đúng quy tắc OptiPack ({danh mục}-{mẫu}-{màu}-{size}) nên trùng mã
   * = cùng 1 sản phẩm → tồn gộp chung, giữ chỗ chuyển khóa, đẩy tồn sang sàn theo SKU nội bộ.
   * Gọi khi SKU sàn vừa đồng bộ về (Product Master) và khi Admin vừa tạo SKU nội bộ.
   * Best-effort: lỗi 1 SKU chỉ log, không chặn đồng bộ. Trả số liên kết đã tạo.
   */
  async autoMapSellerSkus(platform: MarketplacePlatform, shopId: string, sellerSkus: string[]): Promise<number> {
    const byCode = new Map<string, string>();
    for (const sku of sellerSkus) if (sku.trim()) byCode.set(normalizeSellerSku(sku), sku);
    if (byCode.size === 0) return 0;
    const [masters, mapped] = await Promise.all([
      this.skuModel.find({ master_sku: { $in: [...byCode.keys()] }, is_active: true }).select('master_sku').lean(),
      this.mappingModel
        .find({ platform, shop_id: shopId, seller_sku_normalized: { $in: [...byCode.keys()] } })
        .select('seller_sku_normalized')
        .lean(),
    ]);
    const already = new Set(mapped.map((m) => m.seller_sku_normalized));
    let created = 0;
    for (const master of masters) {
      const sellerSku = byCode.get(master.master_sku);
      if (!sellerSku || already.has(master.master_sku)) continue;
      try {
        await this.createMapping(master.master_sku, { platform, shop_id: shopId, seller_sku: sellerSku }, AUTO_MAP_ACTOR);
        created += 1;
        this.logger.log(`Tự nối SKU ${platform}/${shopId} "${sellerSku}" → SKU nội bộ ${master.master_sku} (trùng mã).`);
      } catch (error: unknown) {
        this.logger.warn(
          `Tự nối SKU "${sellerSku}" → ${master.master_sku} thất bại: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return created;
  }

  /**
   * 22/10/2026 — SKU AURELLE đặt ĐÚNG quy tắc OptiPack mà OptiPack chưa có SKU nội bộ cùng mã
   * → tự tạo SKU nội bộ (danh mục/màu/size phải hợp lệ như tạo tay; sai thì chỉ log, để Admin
   * tạo/nối tay). Sau đó `autoMapSellerSkus` nối như thường. Trả số SKU nội bộ đã tạo.
   */
  async autoCreateFromSellerSkus(items: { sellerSku: string; name?: string | null }[]): Promise<number> {
    const wanted = new Map<string, { parsed: NonNullable<ReturnType<typeof parseMasterSkuCode>>; name: string }>();
    for (const item of items) {
      const parsed = parseMasterSkuCode(item.sellerSku);
      if (parsed) wanted.set(buildMasterSkuCode(parsed), { parsed, name: item.name?.trim() ? item.name.trim() : item.sellerSku });
    }
    if (wanted.size === 0) return 0;
    const existing = await this.skuModel.find({ master_sku: { $in: [...wanted.keys()] } }).select('master_sku').lean();
    for (const row of existing) wanted.delete(row.master_sku);
    let created = 0;
    for (const [code, { parsed, name }] of wanted) {
      try {
        await this.assertRuleParts(parsed); // cùng luật với create(): danh mục/size/màu hợp lệ
        await this.skuModel.create({
          master_sku: code,
          ...parsed,
          name,
          gender: 'unisex',
          is_fragile: false,
          created_by: AUTO_CREATE_ACTOR,
        });
        created += 1;
        this.logger.log(`Tự tạo SKU nội bộ ${code} từ SKU AURELLE đúng quy tắc.`);
      } catch (error: unknown) {
        if (this.isDup(error)) continue;
        this.logger.warn(`Không tự tạo được SKU nội bộ ${code}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return created;
  }

  /** Danh mục cấp 2 còn hoạt động, size thuộc thang size, màu còn hoạt động (luật của `create`). */
  private async assertRuleParts(p: { category_code: string; color_code: string; size: string }): Promise<void> {
    const category = await this.categoriesService.getActiveLevel2(p.category_code);
    if (!category.size_scale.includes(p.size)) {
      this.fail(E.SIZE_NOT_IN_SCALE, `Size "${p.size}" không thuộc thang size của "${category.code}".`, HttpStatus.BAD_REQUEST);
    }
    await this.assertActiveColor(p.color_code);
  }

  /** 22/10/2026 — SKU nội bộ vừa tạo: nối mọi SKU sàn đã đồng bộ về có CÙNG mã. */
  async autoMapForMaster(code: string): Promise<number> {
    try {
      const rows = await this.productMasterModel
        .find({ seller_sku: { $in: [...new Set([code, code.toLowerCase()])] } })
        .select('platform shop_id seller_sku')
        .lean();
      let created = 0;
      for (const row of rows) created += await this.autoMapSellerSkus(row.platform, row.shop_id, [row.seller_sku]);
      return created;
    } catch (error: unknown) {
      this.logger.warn(`Tự nối SKU sàn cho ${code} thất bại: ${error instanceof Error ? error.message : String(error)}`);
      return 0;
    }
  }

  async list(p: { categoryCode?: string; colorCode?: string; search?: string; includeInactive?: boolean; page: number; limit: number }): Promise<{ items: MasterSkuDocument[]; total: number }> {
    const filter: Record<string, unknown> = {};
    if (!p.includeInactive) filter.is_active = true;
    if (p.categoryCode) filter.category_code = p.categoryCode;
    if (p.colorCode) filter.color_code = p.colorCode;
    if (p.search) filter.master_sku = { $regex: p.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    const [items, total] = await Promise.all([
      this.skuModel.find(filter).sort({ master_sku: 1 }).skip((p.page - 1) * p.limit).limit(p.limit),
      this.skuModel.countDocuments(filter),
    ]);
    return { items, total };
  }

  async get(code: string): Promise<MasterSkuDocument> {
    const doc = await this.skuModel.findOne({ master_sku: code });
    if (!doc) this.fail(E.NOT_FOUND, `Không tìm thấy SKU nội bộ "${code}".`, HttpStatus.NOT_FOUND);
    return doc;
  }

  async update(code: string, dto: UpdateMasterSkuDto): Promise<MasterSkuDocument> {
    const set: Record<string, unknown> = {};
    for (const k of ['name', 'gender', 'length_cm', 'width_cm', 'height_cm', 'weight_kg', 'is_fragile'] as const) {
      if (dto[k] !== undefined) set[k] = dto[k];
    }
    if (Object.keys(set).length === 0) this.fail(E.NOTHING_TO_UPDATE, 'Không có trường nào để cập nhật (mã và danh mục/mẫu/màu/size không sửa được).', HttpStatus.BAD_REQUEST);
    await this.get(code);
    const updated = await this.skuModel.findOneAndUpdate({ master_sku: code }, { $set: set }, { returnDocument: 'after' });
    return updated ?? this.get(code);
  }

  async setActive(code: string, active: boolean): Promise<MasterSkuDocument> {
    const doc = await this.get(code);
    if (!active) {
      const mapped = await this.mappingModel.countDocuments({ master_sku: code });
      if (mapped > 0) this.fail(E.HAS_MAPPINGS, `Còn ${String(mapped)} SKU sàn nối vào "${code}" — bỏ nối trước khi tắt.`, HttpStatus.CONFLICT);
    } else if (doc.replaced_by) {
      this.fail(E.INACTIVE, `SKU "${code}" đã được thay bằng "${doc.replaced_by}" — không kích hoạt lại.`, HttpStatus.CONFLICT);
    }
    await this.skuModel.updateOne({ master_sku: code }, { $set: { is_active: active } });
    return this.get(code);
  }

  /**
   * 10/10/2026 — XOÁ HẲN SKU nội bộ tạo nhầm (báo cáo Hải Phượng). Chỉ khi CHƯA
   * TỪNG DÙNG: không còn SKU sàn nối vào, không nằm trên ô nào (kể cả dòng tồn 0),
   * không có dòng sổ cái nào. Đã dùng → vô hiệu hoá (DELETE thường) hoặc "Thay thế".
   * 3 truy vấn kiểm tra đều có index riêng theo master_sku.
   */
  async purge(code: string): Promise<{ deleted: true; masterSku: string }> {
    await this.get(code);
    const [mapped, onBin, movement] = await Promise.all([
      this.mappingModel.countDocuments({ master_sku: code }),
      this.assignmentModel.exists({ master_sku: code }),
      this.movementModel.exists({ master_sku: code }),
    ]);
    if (mapped > 0) this.fail(E.HAS_MAPPINGS, `Còn ${String(mapped)} SKU sàn nối vào "${code}" — bỏ nối trước khi xoá.`, HttpStatus.CONFLICT);
    if (onBin) this.fail(E.HAS_STOCK, `SKU "${code}" đang được gán vào ô trong kho — bỏ gán (hoặc chuyển hết hàng) trước khi xoá.`, HttpStatus.CONFLICT);
    if (movement) this.fail(E.HAS_HISTORY, `SKU "${code}" đã có lịch sử nhập–xuất — chỉ vô hiệu hoá hoặc "Thay thế SKU", không xoá hẳn.`, HttpStatus.CONFLICT);
    // Điều kiện lặp lại ngay trong lệnh xoá không cần: 3 điều kiện trên đều do
    // thao tác của Admin tạo ra (nối/gán/nhập), xung đột đồng thời gần như không có.
    await this.skuModel.deleteOne({ master_sku: code });
    return { deleted: true, masterSku: code };
  }


  /**
   * THAY THẾ SKU — sửa mã đặt sai khi SKU CHƯA nối sàn (20/12/2026: mã đã nối sàn là cố
   * định — sàn còn mang mã cũ). Chỉ đổi danh mục / số mẫu; màu, size giữ nguyên. Tạo SKU
   * mới (giữ tên/kích thước), chuyển tồn + lô + giữ chỗ, khóa SKU cũ + replaced_by.
   * 1 transaction. Luật kiểm ở evaluateReplace — dùng chung cho GET replace-check.
   */
  async replace(code: string, dto: ReplaceMasterSkuDto, actorId: string): Promise<{ oldSku: MasterSkuDocument; newSku: MasterSkuDocument; movedMappings: number }> {
    const old = await this.get(code);
    const { next, issues } = await this.evaluateReplace(old, dto);
    const first = issues[0];
    if (first) throw new AppException(first.code, first.message, first.status, first.details);

    return this.runTx(async (session) => {
      // Có người nối sàn đúng lúc đang đổi → huỷ, không ghi gì.
      const mapped = await this.mappingModel.countDocuments({ master_sku: code }, { session });
      if (mapped > 0) this.fail(E.REPLACE_HAS_MAPPINGS, `SKU "${code}" vừa được nối ${String(mapped)} SKU sàn — mã đã nối sàn không đổi được.`, HttpStatus.CONFLICT);
      const newSku = await this.create({
        ...next,
        name: old.name,
        gender: old.gender,
        length_cm: old.length_cm ?? undefined,
        width_cm: old.width_cm ?? undefined,
        height_cm: old.height_cm ?? undefined,
        weight_kg: old.weight_kg ?? undefined,
        is_fragile: old.is_fragile,
      }, actorId, session);
      // K4b — tồn đang gắn nhãn SKU cũ chuyển sang SKU mới (không đổi số lượng).
      await this.assignmentModel.updateMany({ master_sku: code }, { $set: { master_sku: newSku.master_sku } }, { session });
      await this.lots.relabel({ master_sku: code }, newSku.master_sku, session);
      await this.moveReservationKey({ stock_key: stockKeyOf(code, '', '', '') }, null, newSku.master_sku, session);
      const oldSku = await this.skuModel.findOneAndUpdate(
        { master_sku: code, is_active: true },
        { $set: { is_active: false, replaced_by: newSku.master_sku } },
        { returnDocument: 'after', session },
      );
      if (!oldSku) this.fail(E.INACTIVE, `SKU "${code}" vừa bị người khác thay đổi.`, HttpStatus.CONFLICT);
      return { oldSku, newSku, movedMappings: 0 };
    });
  }

  /** GET replace-check — FE gọi trước khi bấm "Thay thế SKU", cùng luật với replace(). */
  async checkReplace(code: string, dto: ReplaceCheckQueryDto): Promise<ReplaceCheckResult> {
    const old = await this.get(code);
    const { newCode, issues, mappings } = await this.evaluateReplace(old, dto);
    return {
      currentSku: code,
      newSku: newCode,
      allowed: issues.length === 0,
      issues: issues.map((x) => ({ code: x.code, message: x.message })),
      mappings,
    };
  }

  /**
   * Luật Thay thế, theo thứ tự (FE hiện cả danh sách, replace() ném lỗi đầu tiên):
   * 1 SKU đã tắt / đã thay → MSKU_INACTIVE · 2 đang nối sàn → MSKU_REPLACE_HAS_MAPPINGS ·
   * 3 gửi màu/size khác → MSKU_REPLACE_COLOR_SIZE_LOCKED · 4 không đổi gì → MSKU_REPLACE_SAME ·
   * 5 danh mục mới không có/không cấp 2/đã tắt → lỗi danh mục · 6 size cũ ngoài thang size
   * danh mục mới → MSKU_SIZE_NOT_IN_SCALE · 7 mã mới đã có (kể cả đã tắt) → MSKU_ALREADY_EXISTS.
   */
  private async evaluateReplace(old: MasterSkuDocument, dto: ReplaceMasterSkuDto | ReplaceCheckQueryDto): Promise<{
    next: { category_code: string; model_no: number; color_code: string; size: string };
    newCode: string;
    issues: ReplaceIssue[];
    mappings: { platform: string; shopId: string; sellerSku: string }[];
  }> {
    const code = old.master_sku;
    const issues: ReplaceIssue[] = [];
    if (!old.is_active) {
      issues.push({
        code: E.INACTIVE,
        message: old.replaced_by ? `SKU "${code}" đã được thay bằng "${old.replaced_by}".` : `SKU "${code}" đang tắt — bật lại trước khi thay thế.`,
        status: HttpStatus.CONFLICT,
      });
    }

    const links = await this.mappingModel.find({ master_sku: code }).select('platform shop_id seller_sku').lean();
    const mappings = (links as { platform: MarketplacePlatform; shop_id: string; seller_sku: string }[])
      .map((m) => ({ platform: m.platform, shopId: m.shop_id, sellerSku: m.seller_sku }));
    if (mappings.length > 0) {
      const list = mappings.map((m) => `${PLATFORM_LABELS[m.platform]} ${m.sellerSku}`).join(', ');
      issues.push({
        code: E.REPLACE_HAS_MAPPINGS,
        message: `SKU "${code}" đang nối ${String(mappings.length)} SKU sàn: ${list}. Mã đã nối sàn không đổi được.`,
        status: HttpStatus.CONFLICT,
        details: { mappings },
      });
    }

    const extra = dto as Partial<ReplaceMasterSkuDto>;
    const colorChanged = extra.color_code !== undefined && extra.color_code !== old.color_code;
    const sizeChanged = extra.size !== undefined && extra.size !== old.size;
    if (colorChanged || sizeChanged) {
      issues.push({
        code: E.REPLACE_COLOR_SIZE_LOCKED,
        message: 'Không đổi được màu/size khi thay thế: đổi màu hoặc size là sang món hàng khác — hãy tạo SKU mới.',
        status: HttpStatus.BAD_REQUEST,
      });
    }

    const next = {
      category_code: dto.category_code ?? old.category_code,
      model_no: dto.model_no ?? old.model_no,
      color_code: old.color_code,
      size: old.size,
    };
    const newCode = buildMasterSkuCode(next);
    if (newCode === code) {
      issues.push({ code: E.REPLACE_SAME, message: 'SKU mới trùng SKU cũ — phải đổi danh mục hoặc số mẫu.', status: HttpStatus.BAD_REQUEST });
      return { next, newCode, issues, mappings };
    }

    try {
      const category = await this.categoriesService.getActiveLevel2(next.category_code);
      if (!category.size_scale.includes(next.size)) {
        issues.push({
          code: E.SIZE_NOT_IN_SCALE,
          message: `Size "${next.size}" không thuộc thang size của "${category.code}" (${category.size_scale.join(', ')}) — chọn danh mục có size này.`,
          status: HttpStatus.BAD_REQUEST,
        });
      }
    } catch (error: unknown) {
      if (!(error instanceof AppException)) throw error;
      issues.push({ code: error.errorCode, message: error.message, status: error.getStatus() });
    }

    const existing = await this.skuModel.findOne({ master_sku: newCode });
    if (existing) {
      issues.push({
        code: E.ALREADY_EXISTS,
        message: existing.is_active ? `SKU "${newCode}" đã có (đang hoạt động) — chọn số mẫu khác.` : `SKU "${newCode}" đã có (đã tắt) — không dùng lại được, chọn số mẫu khác.`,
        status: HttpStatus.CONFLICT,
      });
    }
    return { next, newCode, issues, mappings };
  }

  // ------------------------------------------------------- nối SKU sàn

  async createMapping(code: string, dto: CreateMappingDto, actorId: string): Promise<MarketplaceSkuMappingDocument> {
    const sku = await this.get(code);
    if (!sku.is_active) this.fail(E.INACTIVE, `SKU nội bộ "${code}" đã bị vô hiệu hóa.`, HttpStatus.CONFLICT);
    // Chỉ nối SKU sàn ĐÃ ĐỒNG BỘ về — không cho gõ tay mã chưa từng thấy.
    const synced = await this.productMasterModel.findOne({ platform: dto.platform, shop_id: dto.shop_id, seller_sku: dto.seller_sku }).select('_id').lean();
    if (!synced) {
      this.fail(E.SELLER_SKU_UNKNOWN, `SKU "${dto.seller_sku}" chưa từng đồng bộ về từ ${PLATFORM_LABELS[dto.platform]}/${dto.shop_id} — kiểm tra lại mã hoặc chờ đồng bộ.`, HttpStatus.BAD_REQUEST);
    }
    const normalized = normalizeSellerSku(dto.seller_sku);
    const existing = await this.mappingModel.findOne({ platform: dto.platform, shop_id: dto.shop_id, seller_sku_normalized: normalized });
    if (existing) {
      this.fail(E.ALREADY_MAPPED, `SKU sàn "${dto.seller_sku}" đã nối với "${existing.master_sku}" — bỏ nối trước nếu muốn đổi.`, HttpStatus.CONFLICT);
    }
    try {
      // K4b — nối + gắn nhãn/gộp tồn trong CÙNG transaction: hoặc cả 2 xong, hoặc không gì.
      return await this.runTx(async (session) => {
        const [mapping] = await this.mappingModel.create([{ platform: dto.platform, shop_id: dto.shop_id, seller_sku: dto.seller_sku, seller_sku_normalized: normalized, master_sku: code, created_by: actorId }], { session });
        if (!mapping) throw new Error('Tạo liên kết không trả về document');
        await this.tagStockForMapping(dto.platform, dto.shop_id, dto.seller_sku, code, actorId, session);
        await this.moveReservationKey({ stock_key: stockKeyOf(undefined, dto.platform, dto.shop_id, dto.seller_sku) }, null, code, session);
        return mapping;
      });
    } catch (error: unknown) {
      if (this.isDup(error)) this.fail(E.ALREADY_MAPPED, `SKU sàn "${dto.seller_sku}" vừa được nối.`, HttpStatus.CONFLICT);
      throw error;
    }
  }

  async listMappings(code: string): Promise<MarketplaceSkuMappingDocument[]> {
    await this.get(code);
    return this.mappingModel.find({ master_sku: code }).sort({ platform: 1, shop_id: 1 });
  }

  /**
   * K4b — Bỏ nối. Tồn đã GỘP CHUNG dưới SKU nội bộ thì không tách ngược được (không
   * biết cái nào của sàn nào) -> bỏ liên kết CUỐI CÙNG mà SKU nội bộ còn hàng bị chặn.
   *
   * 20/12/2026 — SKU nội bộ còn liên kết khác thì KHÔNG phải tách gì: tồn vẫn nằm dưới
   * SKU nội bộ, nên cho bỏ nối. Chỉ chặn khi SKU sàn này còn đơn chưa xử lý xong đang
   * giữ hàng (bỏ nối lúc đó đơn mất hàng để lấy). Bỏ xong, các dòng tồn đang ghi mã sàn
   * vừa bỏ tự đổi sang mã sàn của liên kết còn lại để màn kho không hiện mã cũ.
   * Bỏ liên kết cuối cùng thì gỡ nhãn các dòng tồn (đều đã = 0) như trước.
   */
  async deleteMapping(id: string): Promise<void> {
    if (!Types.ObjectId.isValid(id)) this.fail(E.MAPPING_NOT_FOUND, 'Mã không hợp lệ.', HttpStatus.BAD_REQUEST);
    const mapping = await this.mappingModel.findById(id);
    if (!mapping) this.fail(E.MAPPING_NOT_FOUND, 'Không tìm thấy liên kết.', HttpStatus.NOT_FOUND);
    const others = await this.mappingModel.find({ master_sku: mapping.master_sku, _id: { $ne: mapping._id } }).lean();
    if (others.length === 0) {
      const pooled = await this.pooledUnits(mapping.master_sku);
      if (pooled > 0) {
        this.fail(E.HAS_POOLED_STOCK, `SKU nội bộ "${mapping.master_sku}" đang giữ ${String(pooled)} đơn vị tồn gộp chung — chuyển/kiểm kê về 0 trước khi bỏ nối.`, HttpStatus.CONFLICT);
      }
    } else {
      await this.assertNoPendingOrders(mapping);
    }
    const successor = pickSuccessorMapping(mapping, others);
    await this.runTx(async (session) => {
      await this.mappingModel.deleteOne({ _id: mapping._id }, { session });
      const left = await this.mappingModel.countDocuments({ master_sku: mapping.master_sku }).session(session);
      if (left === 0) {
        // Giữ chỗ của đúng SKU sàn này quay về khóa theo SKU sàn.
        await this.moveReservationKey(
          { stock_key: stockKeyOf(mapping.master_sku, '', '', ''), platform: mapping.platform, shop_id: mapping.shop_id },
          mapping.seller_sku_normalized,
          null,
          session,
          stockKeyOf(undefined, mapping.platform, mapping.shop_id, mapping.seller_sku),
        );
        await this.assignmentModel.updateMany({ master_sku: mapping.master_sku }, { $set: { master_sku: null } }, { session });
        await this.lots.relabel({ master_sku: mapping.master_sku }, null, session);
      } else if (successor) {
        await this.assignmentModel.updateMany(
          { master_sku: mapping.master_sku, platform: mapping.platform, shop_id: mapping.shop_id, seller_sku_normalized: mapping.seller_sku_normalized },
          { $set: { platform: successor.platform, shop_id: successor.shop_id, seller_sku: successor.seller_sku, seller_sku_normalized: successor.seller_sku_normalized } },
          { session },
        );
      }
    });
  }

  /**
   * 20/12/2026 — SKU sàn còn đơn chưa xử lý xong (chưa lấy hàng xong) đang giữ hàng thì không bỏ nối
   * được: báo rõ đơn nào cần xử lý trước. Giữ chỗ nằm theo SKU nội bộ nên đối chiếu lại với mã sàn
   * trong từng đơn.
   */
  private async assertNoPendingOrders(mapping: MarketplaceSkuMappingDocument): Promise<void> {
    if (!this.reservationModel || !this.orderModel) return;
    const holding = await this.reservationModel.find({ stock_key: stockKeyOf(mapping.master_sku, '', '', ''), status: 'active' }).lean();
    const groupIds = holding.filter((r) => r.quantity_needed > r.quantity_picked).map((r) => r.order_group_id);
    if (groupIds.length === 0) return;
    const orders = await this.orderModel
      .find({ platform: mapping.platform, shop_id: mapping.shop_id, consolidated_group_id: { $in: groupIds }, status: { $nin: notPackableStatuses() } })
      .select('platform_order_id items.sku')
      .lean();
    const pending = orders.filter((o) => o.items.some((item) => normalizeSellerSku(item.sku) === mapping.seller_sku_normalized));
    if (pending.length === 0) return;
    const ids = pending.map((o) => o.platform_order_id);
    const shown = ids.slice(0, 5).join(', ') + (ids.length > 5 ? `, … (+${String(ids.length - 5)})` : '');
    this.fail(
      E.HAS_PENDING_ORDERS,
      `SKU sàn "${mapping.seller_sku}" còn ${String(ids.length)} đơn chưa xử lý xong đang giữ hàng (${shown}) — lấy hàng xong hoặc hủy các đơn này trước khi bỏ nối.`,
      HttpStatus.CONFLICT,
    );
  }

  /** K4b — tổng tồn đang gắn nhãn 1 SKU nội bộ (mọi kho, mọi ô). */
  async pooledUnits(masterSku: string): Promise<number> {
    const [row] = await this.assignmentModel.aggregate<{ total: number }>([
      { $match: { master_sku: masterSku } },
      { $group: { _id: null, total: { $sum: '$quantity_on_hand' } } },
    ]);
    return row?.total ?? 0;
  }

  /**
   * K4b — gắn nhãn SKU nội bộ cho các dòng tồn của 1 SKU sàn vừa nối. Nếu ô đó ĐÃ có
   * dòng tồn của SKU nội bộ này (từ sàn khác) -> GỘP số lượng vào dòng đó, ghi 2 dòng
   * sổ cái (ref "sku_merge") rồi xóa dòng cũ. Idempotent: dòng đã gắn nhãn bị bỏ qua.
   */
  private async tagStockForMapping(platform: MarketplacePlatform, shopId: string, sellerSku: string, masterSku: string, actorId: string, session: ClientSession): Promise<{ tagged: number; merged: number }> {
    // 10/11/2026 (BE-5) — so theo mã đã chuẩn hoá có index (trước: regex không phân biệt hoa/thường, quét bảng).
    const rows = await this.assignmentModel
      .find({ platform, shop_id: shopId, seller_sku_normalized: normalizeSellerSku(sellerSku), master_sku: null })
      .session(session);
    let tagged = 0;
    let merged = 0;
    for (const row of rows) {
      const pooled = await this.assignmentModel.findOne({ warehouse_id: row.warehouse_id, bin_location_id: row.bin_location_id, master_sku: masterSku }).session(session);
      if (!pooled) {
        await this.assignmentModel.updateOne({ _id: row._id }, { $set: { master_sku: masterSku } }, { session });
        await this.lots.relabel({ assignment_id: row._id }, masterSku, session);
        tagged++;
        continue;
      }
      const qty = row.quantity_on_hand;
      // 15/10/2026 — lô của dòng cũ chuyển sang dòng gộp, giữ ngày nhập (FIFO không đổi).
      await this.lots.moveAll(row, qty, pooled, pooled.quantity_on_hand, session);
      if (qty > 0) {
        await this.assignmentModel.updateOne({ _id: pooled._id }, { $inc: { quantity_on_hand: qty } }, { session });
        const base = { warehouse_id: row.warehouse_id, bin_location_id: row.bin_location_id, master_sku: masterSku, reason_code: null, ref_type: 'sku_merge', ref_id: masterSku, actor_id: actorId, created_at: new Date() };
        await this.movementModel.create([
          { ...base, assignment_id: row._id, platform: row.platform, shop_id: row.shop_id, seller_sku: row.seller_sku, type: 'transfer_out', delta: -qty, quantity_before: qty, quantity_after: 0, note: `Gộp tồn vào SKU nội bộ ${masterSku}` },
          { ...base, assignment_id: pooled._id, platform: pooled.platform, shop_id: pooled.shop_id, seller_sku: pooled.seller_sku, type: 'transfer_in', delta: qty, quantity_before: pooled.quantity_on_hand, quantity_after: pooled.quantity_on_hand + qty, note: `Gộp từ ${row.platform}/${row.shop_id}/${row.seller_sku}` },
        ], { session, ordered: true });
      }
      await this.assignmentModel.deleteOne({ _id: row._id }, { session });
      merged++;
    }
    return { tagged, merged };
  }

  /** K4b — chạy lại gắn nhãn cho MỌI liên kết (dành cho liên kết tạo trước K4b). Idempotent. */
  async syncStockForAllMappings(actorId: string): Promise<{ mappings: number; tagged: number; merged: number }> {
    const all = await this.mappingModel.find().lean();
    let tagged = 0;
    let merged = 0;
    for (const m of all) {
      const r = await this.runTx((session) => this.tagStockForMapping(m.platform, m.shop_id, m.seller_sku, m.master_sku, actorId, session));
      tagged += r.tagged;
      merged += r.merged;
    }
    return { mappings: all.length, tagged, merged };
  }

  /** K4b — dòng tồn > 0 CHƯA tính theo SKU nội bộ: chưa nối, hoặc đã nối mà chưa đồng bộ. */
  async listUnpooledStock(): Promise<{ notMapped: Record<string, unknown>[]; mappedNotSynced: Record<string, unknown>[] }> {
    const rows = await this.assignmentModel.find({ master_sku: null, quantity_on_hand: { $gt: 0 } }).lean();
    const maps = await this.mappingModel.find().select('platform shop_id seller_sku_normalized master_sku').lean();
    const mapKey = new Map(maps.map((m) => [`${m.platform}|${m.shop_id}|${m.seller_sku_normalized}`, m.master_sku]));
    const notMapped: Record<string, unknown>[] = [];
    const mappedNotSynced: Record<string, unknown>[] = [];
    for (const r of rows) {
      const master = mapKey.get(`${r.platform}|${r.shop_id}|${normalizeSellerSku(r.seller_sku)}`);
      const item = { assignmentId: r._id.toString(), warehouseId: r.warehouse_id.toString(), binLocationId: r.bin_location_id.toString(), platform: r.platform, shopId: r.shop_id, sellerSku: r.seller_sku, quantityOnHand: r.quantity_on_hand };
      if (master) mappedNotSynced.push({ ...item, masterSku: master });
      else notMapped.push(item);
    }
    return { notMapped, mappedNotSynced };
  }

  /** SKU sàn đã đồng bộ về nhưng CHƯA nối SKU nội bộ — danh sách việc cần làm của Admin. */
  async listUnmappedSellerSkus(): Promise<{ platform: MarketplacePlatform; shop_id: string; seller_sku: string }[]> {
    const mapped = await this.mappingModel.find().select('platform shop_id seller_sku_normalized').lean();
    const keys = new Set(mapped.map((m) => `${m.platform}|${m.shop_id}|${m.seller_sku_normalized}`));
    const all = await this.productMasterModel.find(ACTIVE_SELLER_SKU_FILTER).select('platform shop_id seller_sku').lean(); // 22/10 bỏ SKU ngừng dùng
    return all
      .filter((p) => !keys.has(`${p.platform}|${p.shop_id}|${normalizeSellerSku(p.seller_sku)}`))
      .map((p) => ({ platform: p.platform, shop_id: p.shop_id, seller_sku: p.seller_sku }));
  }

  /** Tra SKU sàn -> SKU nội bộ (dùng cho K4b và FE hiển thị). */
  async resolve(platform: MarketplacePlatform, shopId: string, sellerSku: string): Promise<MasterSkuDocument | null> {
    const m = await this.mappingModel.findOne({ platform, shop_id: shopId, seller_sku_normalized: normalizeSellerSku(sellerSku) });
    return m ? this.skuModel.findOne({ master_sku: m.master_sku }) : null;
  }

  // ------------------------------------------------------------ nội bộ

  /**
   * 21/10/2026 — Chuyển giữ chỗ (K5) sang khóa tồn mới trong CÙNG transaction đổi khóa.
   * `sellerSkuNormalized` khác null → chỉ lấy giữ chỗ của đúng SKU sàn đó (bỏ nối).
   * Đích: SKU nội bộ `toMaster` (khóa "M:...") hoặc khóa SKU sàn `toKeyOverride`.
   */
  private async moveReservationKey(
    filter: Record<string, unknown>,
    sellerSkuNormalized: string | null,
    toMaster: string | null,
    session: ClientSession,
    toKeyOverride?: string,
  ): Promise<number> {
    if (!this.reservationModel || !this.reservationTotalModel) return 0;
    const toKey = toKeyOverride ?? stockKeyOf(toMaster ?? undefined, '', '', '');
    const rows = (await this.reservationModel.find(filter).session(session))
      .filter((r) => sellerSkuNormalized === null || normalizeSellerSku(r.seller_sku) === sellerSkuNormalized);
    return moveReservations(
      { reservationModel: this.reservationModel, totalModel: this.reservationTotalModel },
      rows,
      toKey,
      toMaster,
      session,
    );
  }

  private isDup(error: unknown): boolean {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
  }

  private fail(code: string, message: string, status: HttpStatus): never {
    throw new AppException(code, message, status);
  }

  private async runTx<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
    const session = await this.connection.startSession();
    try {
      let result: T | undefined;
      await session.withTransaction(async () => {
        result = await work(session);
      });
      return result as T;
    } finally {
      await session.endSession();
    }
  }
}
