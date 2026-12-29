import { PackagingStockAlertService } from '../packaging-materials/packaging-stock-alert.service';
import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import {
  PackagingMaterial,
  PackagingMaterialDocument,
  usableStock,
} from '../packaging-materials/schemas/packaging-material.schema';
import {
  PackagingMovement,
  PackagingMovementDocument,
} from '../packaging-materials/schemas/packaging-movement.schema';
import { PackagingMaterialsService } from '../packaging-materials/packaging-materials.service';
import {
  MaterialRuleEntry,
  PackagingMaterialRules,
  PackagingMaterialRulesDocument,
} from './schemas/packaging-material-rules.schema';
import {
  CreatePackagingMaterialDto,
  MaterialRuleDto,
  UpdatePackagingMaterialDto,
} from './dto/packaging-material.dto';
import { AppException } from '../../common/exceptions/app-exception';
import { PACKAGING_ERROR_CODES } from './packaging.errors';
import { DEFAULT_MATERIAL_RULES, withBrandBoxRules, type MaterialPlanning, type MaterialRule, type MaterialSpec } from './engine';
import { requireMaterialPhotos } from '../receipt-ocr/receipt-ocr.util';
import type { StockInPackagingMaterialDto } from './dto/packaging-material.dto';

/** Vật tư vừa bị trừ tồn lúc pack — dùng để báo sắp hết. */
export interface ConsumedMaterial {
  code: string;
  name: string;
  before: number;
  after: number;
  reorderLevel: number;
}

/** Thiếu vật tư cho 1 kiện: đóng gói vẫn tiếp tục, chỉ ghi nhận + báo. */
export interface MaterialShortfall {
  planId: Types.ObjectId;
  parcelNo: number;
  code: string;
  missing: number;
}

export interface MaterialConsumption {
  consumed: ConsumedMaterial[];
  shortfalls: MaterialShortfall[];
}

export interface MaterialNeed {
  code: string;
  quantity: number;
  planId: Types.ObjectId;
  parcelNo: number;
  allowReused?: boolean;
}

export interface ActiveMaterialRules {
  /** null = chưa lưu bộ luật nào, đang dùng luật mặc định trong code. */
  version: number | null;
  rules: MaterialRule[];
  isDefault: boolean;
}

/** Vật tư chèn engine dùng được: đang dùng + có loại theo luật + khối lượng. */
const PLANNABLE_MATERIAL_FILTER: Record<string, unknown> = {
  kind: 'cushioning',
  is_active: true,
  material_type: { $ne: null },
  weight_g_per_unit: { $ne: null },
};

function toMaterialSpec(material: PackagingMaterial): MaterialSpec {
  if (material.material_type === null || material.weight_g_per_unit === null) {
    throw new Error(`Vật tư ${material.code} thiếu loại/khối lượng cho engine.`);
  }
  return {
    code: material.code,
    name: material.name,
    type: material.material_type,
    unit: material.unit ?? 'cái',
    weight_g_per_unit: material.weight_g_per_unit,
    price_vnd_per_unit: material.unit_cost_vnd,
    thickness_mm: material.height_cm == null ? null : material.height_cm * 10,
  };
}

function entryToRule(entry: MaterialRuleEntry): MaterialRule {
  return {
    material_type: entry.material_type,
    applies_to: entry.applies_to,
    min_units: entry.min_units,
    basis: entry.basis,
    quantity: entry.quantity,
    ...(entry.void_bands.length > 0 && {
      void_bands: entry.void_bands.map((b) => ({ min_void_ratio: b.min_void_ratio, quantity: b.quantity })),
    }),
    ...(entry.target_fill_ratio != null && { target_fill_ratio: entry.target_fill_ratio }),
    ...(entry.unit_fill_ml != null && { unit_fill_ml: entry.unit_fill_ml }),
  };
}

/**
 * ===================================================================
 * PackagingMaterialService — danh mục, tồn kho và luật vật tư chèn (P1, 28/09/2026)
 * ===================================================================
 * Mượn khuôn PackagingBoxService (tồn chỉ đổi qua stock-in/pack, mỗi lần
 * 1 dòng sổ trong cùng transaction). KHÁC thùng: vật tư rẻ và đếm lẻ nên
 * KHÔNG giữ chỗ mềm và KHÔNG chặn đóng gói khi thiếu — trừ `min(cần, tồn)`,
 * ghi phần thiếu vào recommendation + báo, để kho không tắc vì 1 cái tem.
 * ===================================================================
 */
@Injectable()
export class PackagingMaterialService {
  constructor(
    @InjectModel(PackagingMaterial.name)
    private readonly materialModel: Model<PackagingMaterialDocument>,
    @InjectModel(PackagingMovement.name)
    private readonly movementModel: Model<PackagingMovementDocument>,
    @InjectModel(PackagingMaterialRules.name)
    private readonly rulesModel: Model<PackagingMaterialRulesDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly materialsService: PackagingMaterialsService,
    // 08/11/2026 — báo khi sửa ngưỡng làm tồn hiện có rơi vào mức sắp hết/dưới ngưỡng.
    @Optional() private readonly stockAlerts?: PackagingStockAlertService,
  ) {}

  // ------------------------------------------------------------------
  // Dữ liệu cho engine
  // ------------------------------------------------------------------

  /** Danh mục đang dùng + bộ luật hiện hành, đổi sang kiểu lõi của engine. */
  async planningData(): Promise<MaterialPlanning> {
    const [materials, active] = await Promise.all([
      this.materialModel.find(PLANNABLE_MATERIAL_FILTER).lean(),
      this.getActiveRules(),
    ]);
    return { catalog: materials.map(toMaterialSpec), rules: active.rules };
  }

  async getActiveRules(): Promise<ActiveMaterialRules> {
    const doc = await this.rulesModel.findOne({ is_active: true }).sort({ version: -1 }).lean();
    if (!doc) return { version: null, rules: DEFAULT_MATERIAL_RULES, isDefault: true };
    // AOFP-763 — bộ luật lưu trước khi có phạm vi hộp hãng thì bù luật hộp hãng mặc định.
    return { version: doc.version, rules: withBrandBoxRules(doc.rules.map(entryToRule)), isDefault: false };
  }

  /** Lưu bộ luật MỚI: tạo document version kế tiếp, tắt các bản cũ (giữ lịch sử). */
  async saveRules(rules: MaterialRuleDto[], userId: string): Promise<ActiveMaterialRules> {
    const latest = await this.rulesModel.findOne().sort({ version: -1 }).select('version').lean();
    const version = (latest?.version ?? 0) + 1;
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        await this.rulesModel.create(
          [
            {
              version,
              rules: rules.map((r) => ({
                material_type: r.material_type,
                applies_to: r.applies_to,
                min_units: r.min_units ?? 1,
                basis: r.basis,
                quantity: r.quantity ?? 0,
                void_bands: r.void_bands ?? [],
                target_fill_ratio: r.basis === 'void_fill' ? (r.target_fill_ratio ?? null) : null,
                unit_fill_ml: r.basis === 'void_fill' ? (r.unit_fill_ml ?? null) : null,
              })),
              updated_by: new Types.ObjectId(userId),
              is_active: true,
            },
          ],
          { session },
        );
        await this.rulesModel.updateMany(
          { version: { $ne: version }, is_active: true },
          { $set: { is_active: false } },
          { session },
        );
      });
    } catch (error: unknown) {
      if (this.isDuplicateKeyError(error)) {
        throw new AppException(
          PACKAGING_ERROR_CODES.MATERIAL_RULES_CONFLICT,
          'Bộ luật vừa được người khác lưu — tải lại rồi lưu lại.',
          HttpStatus.CONFLICT,
          { version },
        );
      }
      throw error;
    } finally {
      await session.endSession();
    }
    return this.getActiveRules();
  }

  // ------------------------------------------------------------------
  // Tồn kho
  // ------------------------------------------------------------------

  /** Nhập thêm vật tư — `$inc` + 1 dòng sổ trong cùng transaction. */
  /**
   * 🔄 GỘP (04/10/2026): kho vật tư chung `packaging_materials` (kind =
   * cushioning) — nhập hàng MỚI vào `qty_new`, sổ là `packaging_movements`.
   */
  async stockIn(id: string, quantity: number, userId: string | null, note?: string): Promise<PackagingMaterialDocument> {
    const material = await this.findById(id);
    const updated = await this.materialsService.stockInById(material._id, quantity, userId, note);
    if (!updated) throw this.notFound(id);
    return updated;
  }

  /** 11/11/2026 — route stock-in: nhập từ NCC kèm ảnh phiếu + đối chiếu OCR. */
  async stockInFromSupplier(id: string, dto: StockInPackagingMaterialDto, userId: string): Promise<PackagingMaterialDocument> {
    requireMaterialPhotos(dto.document_photo_urls);
    const material = await this.findById(id);
    const updated = await this.materialsService.receiveFromSupplier(material, dto, userId);
    if (!updated) throw this.notFound(id);
    return updated;
  }

  async listMovements(id: string, limit = 20): Promise<PackagingMovement[]> {
    const material = await this.findById(id);
    return this.movementModel.find({ material_code: material.code }).sort({ created_at: -1 }).limit(limit).lean();
  }

  /**
   * Trừ tồn cho các kiện vừa đóng (gọi TRONG transaction của pack). Thiếu tồn
   * KHÔNG ném lỗi: trừ phần có, trả về phần thiếu để caller ghi + báo.
   */
  /**
   * Trừ vật tư chèn cho các kiện vừa đóng (TRONG transaction của pack). Thiếu
   * KHÔNG chặn đóng gói — trả `shortfalls` để báo. Ưu tiên hàng tái sử dụng.
   */
  async consumeForPack(
    session: ClientSession,
    needs: MaterialNeed[],
    groupId: Types.ObjectId,
    userId: string,
  ): Promise<MaterialConsumption> {
    const result = await this.materialsService.consumeForParcels(session, needs, groupId, userId, { strict: false });
    return {
      consumed: result.consumed.map((c) => ({
        code: c.code,
        name: c.name,
        before: c.before,
        after: c.after,
        reorderLevel: c.reorderLevel,
      })),
      shortfalls: result.shortfalls,
    };
  }

  // ------------------------------------------------------------------
  // CRUD danh mục
  // ------------------------------------------------------------------

  /** `warehouseId` (AOFP-373) = tồn tại kho đó; bỏ trống = tổng mọi kho. */
  async list(activeOnly: boolean, warehouseId?: string): Promise<PackagingMaterialDocument[]> {
    const query: Record<string, unknown> = { kind: 'cushioning' };
    if (activeOnly) query.is_active = true;
    const docs = await this.materialModel.find(query).sort({ code: 1 });
    return warehouseId ? this.materialsService.applyStockAt(docs, warehouseId) : docs;
  }

  async create(dto: CreatePackagingMaterialDto): Promise<PackagingMaterialDocument> {
    try {
      return await this.materialModel.create({
        code: dto.code,
        name: dto.name,
        kind: 'cushioning',
        material_type: dto.type,
        unit: dto.unit,
        weight_g_per_unit: dto.weight_g_per_unit,
        unit_cost_vnd: dto.price_vnd_per_unit,
        // Mặc định dùng 1 lần; (05/10/2026) Admin bật được cho loại thu hồi được khi tháo kiện.
        reusable: dto.reusable ?? false,
        // Tồn ban đầu 0 — nhập qua stock-in để có dòng sổ.
        qty_new: 0,
        qty_reused: 0,
        reorder_level: dto.reorder_level ?? 20,
        storage_location: dto.storage_location?.trim() ? dto.storage_location.trim() : null,
        is_sample: false,
        is_active: true,
      });
    } catch (error: unknown) {
      if (this.isDuplicateKeyError(error)) {
        throw new AppException(
          PACKAGING_ERROR_CODES.MATERIAL_CODE_IN_USE,
          `Mã vật tư "${dto.code}" đã tồn tại — chọn mã khác.`,
          HttpStatus.CONFLICT,
          { code: dto.code },
        );
      }
      throw error;
    }
  }

  async update(id: string, dto: UpdatePackagingMaterialDto): Promise<PackagingMaterialDocument> {
    const material = await this.findById(id);
    const measurementChanged = dto.weight_g_per_unit !== undefined || dto.price_vnd_per_unit !== undefined;
    const updated = await this.materialModel.findByIdAndUpdate(
      material._id,
      {
        $set: {
          ...(dto.name !== undefined && { name: dto.name }),
          ...(dto.unit !== undefined && { unit: dto.unit }),
          ...(dto.weight_g_per_unit !== undefined && { weight_g_per_unit: dto.weight_g_per_unit }),
          ...(dto.price_vnd_per_unit !== undefined && { unit_cost_vnd: dto.price_vnd_per_unit }),
          ...(dto.is_active !== undefined && { is_active: dto.is_active }),
          ...(dto.reusable !== undefined && { reusable: dto.reusable }),
          ...(dto.reorder_level !== undefined && { reorder_level: dto.reorder_level }),
          ...(dto.length_cm !== undefined && { length_cm: dto.length_cm }),
          ...(dto.width_cm !== undefined && { width_cm: dto.width_cm }),
          ...(dto.height_cm !== undefined && { height_cm: dto.height_cm }),
          ...(dto.storage_location !== undefined && {
            storage_location: dto.storage_location?.trim() ? dto.storage_location.trim() : null,
          }),
          // Sửa khối lượng/giá = đã có số thật, bỏ nhãn "giả lập".
          ...(measurementChanged && { is_sample: false }),
        },
      },
      { returnDocument: 'after', runValidators: true },
    );
    if (!updated) throw this.notFound(id);
    if (dto.reorder_level !== undefined && dto.reorder_level !== material.reorder_level) {
      const stock = usableStock(updated);
      await this.stockAlerts?.notifyIfWorse({
        kind: 'material', code: updated.code, name: updated.name, before: stock, after: stock,
        previousReorderLevel: material.reorder_level, reorderLevel: updated.reorder_level, trigger: 'vừa sửa ngưỡng',
      });
    }
    return updated;
  }

  private async findById(id: string): Promise<PackagingMaterialDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(
        PACKAGING_ERROR_CODES.INVALID_MATERIAL_ID,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { id },
      );
    }
    const material = await this.materialModel.findOne({ _id: id, kind: 'cushioning' });
    if (!material) throw this.notFound(id);
    return material;
  }

  private notFound(id: string): AppException {
    return new AppException(
      PACKAGING_ERROR_CODES.MATERIAL_NOT_FOUND,
      `Không tìm thấy vật tư "${id}".`,
      HttpStatus.NOT_FOUND,
      { id },
    );
  }

  private isDuplicateKeyError(error: unknown): boolean {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
  }
}
