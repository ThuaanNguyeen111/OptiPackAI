import { PackagingStockAlertService } from '../packaging-materials/packaging-stock-alert.service';
import type { WasteResult } from '../packaging-materials/packaging-materials.service';
import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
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
import { PackagingStockLedger } from '../packaging-materials/packaging-stock.ledger';
import {
  PackingPlan,
  PackingPlanDocument,
  RESERVING_PLAN_STATUSES,
} from '../packing/schemas/packing-plan.schema';
import { CreatePackagingBoxDto, UpdatePackagingBoxDto } from './dto/packaging-box.dto';
import { AppException } from '../../common/exceptions/app-exception';
import { PACKAGING_ERROR_CODES } from './packaging.errors';
import type { BoxSpec, MailerSpec } from './engine';
import { requireMaterialPhotos } from '../receipt-ocr/receipt-ocr.util';
import type { StockInPackagingBoxDto } from './dto/packaging-box.dto';
import { mmToCm } from '../../common/utils/units';

/** Tồn một loại thùng: `available` = `onHand` − `reserved` (không âm). */
export interface BoxAvailability {
  onHand: number;
  reserved: number;
  available: number;
  reorderLevel: number;
}

/** Thùng vừa bị trừ tồn lúc pack — dùng để báo sắp hết. */
export interface ConsumedBox {
  code: string;
  before: number;
  after: number;
  reorderLevel: number;
  /** (21/10/2026) Kiện nào lấy thùng từ ngăn nào (mới / tái sử dụng). */
  sources?: { parcelNo: number; source: 'new' | 'reused' }[];
}

interface DimensionsMm {
  length_mm: number;
  width_mm: number;
  height_mm: number;
}

/** Thùng engine dùng được: đang dùng + đủ số đo mm/bì/tải. */
const PLANNABLE_BOX_FILTER: Record<string, unknown> = {
  kind: 'box',
  is_active: true,
  inner: { $ne: null },
  outer: { $ne: null },
  tare_g: { $ne: null },
  max_load_g: { $ne: null },
};

/** AOFP-224 — túi niêm phong engine dùng được: đang dùng + đủ số đo trải phẳng/khối lượng/tải. */
const PLANNABLE_MAILER_FILTER: Record<string, unknown> = {
  kind: 'mailer',
  is_active: true,
  flat: { $ne: null },
  tare_g: { $ne: null },
  max_load_g: { $ne: null },
};

function toMailerSpec(m: PackagingMaterial): MailerSpec {
  if (!m.flat || m.tare_g === null || m.max_load_g === null) {
    throw new Error(`Túi niêm phong ${m.code} thiếu số đo cho engine.`);
  }
  return {
    code: m.code,
    name: m.name,
    width_mm: m.flat.width_mm,
    length_mm: m.flat.length_mm,
    tare_g: m.tare_g,
    max_load_g: m.max_load_g,
    price_vnd: m.unit_cost_vnd,
  };
}

function toBoxSpec(box: PackagingMaterial): BoxSpec {
  if (!box.inner || !box.outer || box.tare_g === null || box.max_load_g === null) {
    throw new Error(`Thùng ${box.code} thiếu số đo cho engine.`);
  }
  return {
    code: box.code,
    name: box.name,
    inner: { length_mm: box.inner.length_mm, width_mm: box.inner.width_mm, height_mm: box.inner.height_mm },
    outer: { length_mm: box.outer.length_mm, width_mm: box.outer.width_mm, height_mm: box.outer.height_mm },
    tare_g: box.tare_g,
    max_load_g: box.max_load_g,
    price_vnd: box.unit_cost_vnd,
  };
}

/** Kích thước ngoài (mm) → cm 1 chữ số thập phân — giữ length/width/height_cm của main đồng bộ. */
function outerCm(outer: DimensionsMm): { length_cm: number; width_cm: number; height_cm: number } {
  const cm = (mm: number): number => mmToCm(Math.round(mm));
  return { length_cm: cm(outer.length_mm), width_cm: cm(outer.width_mm), height_cm: cm(outer.height_mm) };
}

/**
 * Danh mục thùng carton cho engine đóng gói 3D.
 *
 * 🔄 GỘP main + thi_dev (04/10/2026): đọc/ghi KHO VẬT TƯ CHUNG
 * `packaging_materials` (kind = box) — không còn collection `packaging_boxes`
 * riêng. Tồn = `qty_new + qty_reused` (thùng tái sử dụng từ hàng hoàn được ưu
 * tiên khi đóng gói, ghi tiết kiệm); sổ biến động là `packaging_movements`.
 * Route `/packaging/boxes` giữ nguyên hình dạng response cho FE.
 */
@Injectable()
export class PackagingBoxService {
  constructor(
    @InjectModel(PackagingMaterial.name)
    private readonly materialModel: Model<PackagingMaterialDocument>,
    @InjectModel(PackagingMovement.name)
    private readonly movementModel: Model<PackagingMovementDocument>,
    @InjectModel(PackingPlan.name)
    private readonly planModel: Model<PackingPlanDocument>,
    private readonly materialsService: PackagingMaterialsService,
    // 08/11/2026 — báo khi sửa ngưỡng làm tồn hiện có rơi vào mức sắp hết/dưới ngưỡng.
    @Optional() private readonly stockAlerts?: PackagingStockAlertService,
    // AOFP-373 — tồn + giữ chỗ theo kho. @Optional: spec cũ không có ledger thì dùng tổng mọi kho.
    @Optional() private readonly ledger?: PackagingStockLedger,
  ) {}

  /**
   * Giữ chỗ mềm: mỗi KIỆN chưa niêm phong của kế hoạch đang hoạt động ở trạng
   * thái `ready`, `approved` hoặc `packing` giữ 1 thùng. `exclude.groupId` = nhóm đang tính lại;
   * `exclude.planId` = kế hoạch đang chỉnh tay.
   *
   * AOFP-373 — tồn và giữ chỗ tính ở MỘT kho: `warehouseId` nếu truyền, không thì kho của
   * nhóm/kế hoạch đang xét. Không truyền gì (danh mục chung) = tổng mọi kho.
   */
  async listAvailability(
    exclude: { groupId?: string; planId?: Types.ObjectId } = {},
    warehouseId?: string,
  ): Promise<Map<string, BoxAvailability>> {
    const wid = await this.availabilityWarehouse(exclude, warehouseId);
    const match: Record<string, unknown> = {
      is_active: true,
      status: { $in: RESERVING_PLAN_STATUSES },
    };
    if (exclude.groupId) match.order_group_id = { $ne: new Types.ObjectId(exclude.groupId) };
    if (exclude.planId) match._id = { $ne: exclude.planId };
    // Chỉ kế hoạch của nhóm thuộc kho này mới giữ thùng của kho này.
    const sameWarehouse = wid
      ? [
          { $lookup: { from: 'order_groups', localField: 'order_group_id', foreignField: '_id', as: 'og', pipeline: [{ $project: { warehouse_id: 1 } }] } },
          { $match: { 'og.warehouse_id': wid } },
        ]
      : [];
    const [boxes, reservedRows, counts] = await Promise.all([
      // AOFP-224 — túi niêm phong giữ chỗ/trừ tồn theo mã giống thùng.
      this.materialModel
        .find({ kind: { $in: ['box', 'mailer'] }, is_active: true })
        .select('code qty_new qty_reused reorder_level')
        .lean(),
      this.planModel.aggregate<{ _id: string; count: number }>([
        { $match: match },
        ...sameWarehouse,
        { $unwind: '$parcels' },
        // (05/10/2026) Kiện đã niêm phong đã TRỪ tồn thật — không giữ chỗ thêm lần nữa;
        // kiện đang/đã tháo không còn cần thùng.
        { $match: { 'parcels.box_consumed': { $ne: true }, 'parcels.status': { $nin: ['to_unpack', 'voided'] } } },
        { $group: { _id: '$parcels.box.code', count: { $sum: 1 } } },
      ]),
      wid && this.ledger ? this.ledger.countsAt(wid) : Promise.resolve(null),
    ]);
    const reservedByCode = new Map(reservedRows.map((r) => [r._id, r.count]));
    return new Map(
      boxes.map((b) => {
        const onHand = usableStock(counts ? (counts.get(b.code) ?? { qty_new: 0, qty_reused: 0 }) : b);
        const reorderLevel = Number.isFinite(b.reorder_level) ? b.reorder_level : 10;
        const reserved = reservedByCode.get(b.code) ?? 0;
        return [b.code, { onHand, reserved, available: Math.max(0, onHand - reserved), reorderLevel }];
      }),
    );
  }

  private async availabilityWarehouse(
    exclude: { groupId?: string; planId?: Types.ObjectId },
    warehouseId?: string,
  ): Promise<Types.ObjectId | null> {
    if (!this.ledger) return null;
    if (warehouseId) return this.ledger.resolveWarehouse(warehouseId);
    if (exclude.groupId) return this.ledger.warehouseOfGroup(new Types.ObjectId(exclude.groupId));
    if (exclude.planId) return this.ledger.warehouseOfPlan(exclude.planId);
    return null;
  }

  /** Nhập thêm thùng MỚI — `$inc qty_new` + 1 dòng sổ trong cùng transaction. */
  async stockIn(id: string, quantity: number, userId: string | null, note?: string): Promise<PackagingMaterialDocument> {
    const box = await this.findById(id);
    const updated = await this.materialsService.stockInById(box._id, quantity, userId, note);
    if (!updated) throw this.notFound(id);
    return updated;
  }

  /** 11/11/2026 — route stock-in: nhập từ NCC kèm ảnh phiếu + đối chiếu OCR. */
  async stockInFromSupplier(id: string, dto: StockInPackagingBoxDto, userId: string): Promise<PackagingMaterialDocument> {
    requireMaterialPhotos(dto.document_photo_urls);
    const box = await this.findById(id);
    const updated = await this.materialsService.receiveFromSupplier(box, dto, userId);
    if (!updated) throw this.notFound(id);
    return updated;
  }

  async listMovements(id: string, limit = 20): Promise<PackagingMovement[]> {
    const box = await this.findById(id);
    return this.movementModel.find({ material_code: box.code }).sort({ created_at: -1 }).limit(limit).lean();
  }

  /**
   * Trừ tồn cho các kiện vừa đóng (gọi TRONG transaction của pack). Thiếu
   * tồn → PKG_BOX_OUT_OF_STOCK, caller rollback toàn bộ (không chuyển packed).
   */
  async consumeForPack(
    session: ClientSession,
    packages: {
      boxCode: string;
      planId: Types.ObjectId;
      parcelNo: number;
      allowReused?: boolean;
      source?: 'new' | 'reused';
      note?: string | null;
    }[],
    groupId: Types.ObjectId,
    userId: string,
  ): Promise<ConsumedBox[]> {
    const result = await this.materialsService.consumeForParcels(
      session,
      packages.map((p) => ({
        code: p.boxCode,
        quantity: 1,
        planId: p.planId,
        parcelNo: p.parcelNo,
        allowReused: p.allowReused,
        source: p.source,
        note: p.note ?? null,
      })),
      groupId,
      userId,
      {
        strict: true,
        onShortage: (need, available) => {
          if (need.source === 'reused') {
            throw new AppException(
              PACKAGING_ERROR_CODES.BOX_OUT_OF_STOCK,
              `Ngăn thùng tái sử dụng "${need.code}" chỉ còn ${String(available)} — chọn "tự động" hoặc "thùng mới" cho kiện ${String(need.parcelNo)}.`,
              HttpStatus.CONFLICT,
              { boxCode: need.code, source: 'reused', available },
            );
          }
          throw new AppException(
            PACKAGING_ERROR_CODES.BOX_OUT_OF_STOCK,
            `Kho đã hết thùng "${need.code}" — nhập thêm thùng hoặc đổi thùng cho kiện ${String(need.parcelNo)} trước khi xác nhận đóng.`,
            HttpStatus.CONFLICT,
            { boxCode: need.code },
          );
        },
      },
    );
    return result.consumed.map((c) => ({
      code: c.code,
      before: c.before,
      after: c.after,
      reorderLevel: c.reorderLevel,
      sources: c.sources.map((s) => ({ parcelNo: s.parcelNo, source: s.source })),
    }));
  }

  /** Thùng hỏng trước khi niêm phong (đổi thùng lúc đóng): trừ tồn + ghi sổ hao hụt. */
  async recordWaste(
    session: ClientSession,
    boxCode: string,
    ref: { groupId: Types.ObjectId; planId: Types.ObjectId; parcelNo: number },
    userId: string,
    note: string,
  ): Promise<WasteResult> {
    return this.materialsService.recordWaste(boxCode, 1, ref, userId, note, session);
  }

  async list(activeOnly: boolean): Promise<PackagingMaterialDocument[]> {
    const query: Record<string, unknown> = { kind: 'box' };
    if (activeOnly) query.is_active = true;
    return this.materialModel.find(query).sort({ code: 1 });
  }

  /** Thùng đang dùng có đủ số đo, đổi sang kiểu lõi của engine. */
  async listActiveSpecs(): Promise<BoxSpec[]> {
    const specs = (await this.materialModel.find(PLANNABLE_BOX_FILTER).lean()).map(toBoxSpec);
    // ADR 0002: không cắt hạ thùng nào thấp hơn thùng thấp nhất đang dùng.
    const floor = Math.min(...specs.map((b) => b.inner.height_mm));
    return specs.map((b) => ({ ...b, min_cut_height_mm: floor }));
  }

  /** AOFP-224 — túi niêm phong đang dùng có đủ số đo, đổi sang kiểu lõi của engine. */
  async listActiveMailerSpecs(): Promise<MailerSpec[]> {
    const mailers = await this.materialModel.find(PLANNABLE_MAILER_FILTER).lean();
    return mailers.map(toMailerSpec);
  }

  async findActiveSpecByCode(code: string): Promise<BoxSpec> {
    // Tra qua cả danh mục để thùng mang đúng sàn cắt hạ (danh mục thùng chỉ vài chục dòng).
    const box = (await this.listActiveSpecs()).find((b) => b.code === code);
    if (!box) {
      throw new AppException(
        PACKAGING_ERROR_CODES.BOX_NOT_FOUND,
        `Không có thùng "${code}" đang dùng (đủ số đo) trong danh mục.`,
        HttpStatus.NOT_FOUND,
        { code },
      );
    }
    return box;
  }

  async create(dto: CreatePackagingBoxDto): Promise<PackagingMaterialDocument> {
    this.assertOuterNotSmaller(dto.inner, dto.outer);
    this.assertLoadAboveTare(dto.tare_g, dto.max_load_g);
    try {
      return await this.materialModel.create({
        code: dto.code,
        name: dto.name,
        kind: 'box',
        ...outerCm(dto.outer),
        inner: dto.inner,
        outer: dto.outer,
        tare_g: dto.tare_g,
        max_load_g: dto.max_load_g,
        unit_cost_vnd: dto.price_vnd ?? 0,
        // Tồn ban đầu 0 — nhập qua stock-in để có dòng sổ.
        qty_new: 0,
        qty_reused: 0,
        reorder_level: dto.reorder_level ?? 10,
        storage_location: dto.storage_location?.trim() ? dto.storage_location.trim() : null,
        fefco_code: dto.fefco_code ?? null,
        ply: dto.ply ?? null,
        is_sample: false,
        is_active: true,
      });
    } catch (error: unknown) {
      if (this.isDuplicateKeyError(error)) {
        throw new AppException(
          PACKAGING_ERROR_CODES.BOX_CODE_IN_USE,
          `Mã "${dto.code}" đã có trong kho vật tư — chọn mã khác.`,
          HttpStatus.CONFLICT,
          { code: dto.code },
        );
      }
      throw error;
    }
  }

  async update(id: string, dto: UpdatePackagingBoxDto): Promise<PackagingMaterialDocument> {
    const box = await this.findById(id);
    const inner = dto.inner ?? box.inner;
    const outer = dto.outer ?? box.outer;
    if (inner && outer) this.assertOuterNotSmaller(inner, outer);
    // 07/12/2026 (10.10) — chỉ kiểm khi lần sửa này đụng tới vỏ hoặc tải (sửa tên không bị chặn vì dữ liệu cũ).
    if (dto.tare_g !== undefined || dto.max_load_g !== undefined) {
      const tare = dto.tare_g ?? box.tare_g;
      const load = dto.max_load_g ?? box.max_load_g;
      if (typeof tare === 'number' && typeof load === 'number') this.assertLoadAboveTare(tare, load);
    }
    const measurementChanged =
      dto.inner !== undefined ||
      dto.outer !== undefined ||
      dto.tare_g !== undefined ||
      dto.max_load_g !== undefined;

    const updated = await this.materialModel.findByIdAndUpdate(
      box._id,
      {
        $set: {
          ...(dto.name !== undefined && { name: dto.name }),
          ...(dto.inner !== undefined && { inner: dto.inner }),
          ...(dto.outer !== undefined && { outer: dto.outer, ...outerCm(dto.outer) }),
          ...(dto.tare_g !== undefined && { tare_g: dto.tare_g }),
          ...(dto.max_load_g !== undefined && { max_load_g: dto.max_load_g }),
          ...(dto.price_vnd !== undefined && { unit_cost_vnd: dto.price_vnd ?? 0 }),
          ...(dto.is_active !== undefined && { is_active: dto.is_active }),
          ...(dto.reorder_level !== undefined && { reorder_level: dto.reorder_level }),
          ...(dto.storage_location !== undefined && {
            storage_location: dto.storage_location?.trim() ? dto.storage_location.trim() : null,
          }),
          ...(dto.fefco_code !== undefined && { fefco_code: dto.fefco_code }),
          ...(dto.ply !== undefined && { ply: dto.ply }),
          // Sửa số đo/bì/tải = đã có số thật, bỏ nhãn "giả lập".
          ...(measurementChanged && { is_sample: false }),
        },
      },
      { returnDocument: 'after', runValidators: true },
    );
    if (!updated) throw this.notFound(id);
    if (dto.reorder_level !== undefined && dto.reorder_level !== box.reorder_level) {
      const stock = usableStock(updated);
      await this.stockAlerts?.notifyIfWorse({
        kind: 'box', code: updated.code, name: updated.name, before: stock, after: stock,
        previousReorderLevel: box.reorder_level, reorderLevel: updated.reorder_level, trigger: 'vừa sửa ngưỡng',
      });
    }
    return updated;
  }

  private async findById(id: string): Promise<PackagingMaterialDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(
        PACKAGING_ERROR_CODES.INVALID_BOX_ID,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { id },
      );
    }
    const box = await this.materialModel.findOne({ _id: id, kind: 'box' });
    if (!box) throw this.notFound(id);
    return box;
  }

  private notFound(id: string): AppException {
    return new AppException(
      PACKAGING_ERROR_CODES.BOX_NOT_FOUND,
      `Không tìm thấy thùng "${id}".`,
      HttpStatus.NOT_FOUND,
      { id },
    );
  }

  private assertOuterNotSmaller(inner: DimensionsMm, outer: DimensionsMm): void {
    if (
      outer.length_mm < inner.length_mm ||
      outer.width_mm < inner.width_mm ||
      outer.height_mm < inner.height_mm
    ) {
      throw new AppException(
        PACKAGING_ERROR_CODES.BOX_INVALID_DIMENSIONS,
        'Kích thước ngoài của thùng phải lớn hơn hoặc bằng lòng thùng ở cả 3 chiều.',
        HttpStatus.BAD_REQUEST,
        { inner, outer },
      );
    }
  }

  /** 07/12/2026 (rà nhập bậy 10.10) — thùng phải chở được nhiều hơn chính nó (VD vỏ 300 g mà tải 100 g là gõ nhầm). */
  private assertLoadAboveTare(tareG: number, maxLoadG: number): void {
    if (maxLoadG <= tareG) {
      throw new AppException(
        PACKAGING_ERROR_CODES.BOX_LOAD_NOT_ABOVE_TARE,
        `Tải tối đa (${String(maxLoadG)} g) phải lớn hơn cân vỏ thùng (${String(tareG)} g).`,
        HttpStatus.BAD_REQUEST,
        { tareG, maxLoadG },
      );
    }
  }

  private isDuplicateKeyError(error: unknown): boolean {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
  }
}
