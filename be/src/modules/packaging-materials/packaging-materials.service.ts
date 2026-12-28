import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { PackagingStockAlertService } from './packaging-stock-alert.service';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { PackagingMaterial, PackagingMaterialDocument, usableStock, type PackagingMaterialKind } from './schemas/packaging-material.schema';
import { PackagingMovement, PackagingMovementDocument } from './schemas/packaging-movement.schema';
import { MaterialLook, type MaterialLookKind } from './schemas/material-look.schema';
import type { SetMaterialLookDto } from './dto/packaging-material.dto';
import { ProductModel } from '../product-models/schemas/product-model.schema';
import { toSnapshot, type ModelSnapshot, type ProductModelLean } from '../product-models/product-models.service';
import {
  CreatePackagingMaterialDto, InternalUseDto, PackagingInspectionLineDto, PurchasePackagingDto, TransferPackagingDto, UpdatePackagingMaterialDto,
} from './dto/packaging-material.dto';
import { MaterialCondition, MaterialMovementType } from './schemas/packaging-movement.schema';
import { PACKAGING_MATERIAL_ERROR_CODES as E } from './packaging-materials.errors';
import { ReceiptOcrService } from '../receipt-ocr/receipt-ocr.service';
import { MATERIAL_INTAKE_CAPS, materialIntakeFields, NOT_CHECKED, requireMaterialPhotos, type MaterialIntakeFields } from '../receipt-ocr/receipt-ocr.util';
import { RECEIPT_OCR_ERROR_CODES } from '../receipt-ocr/receipt-ocr.errors';
import type { SupplierReceiptEvidenceDto } from '../receipt-ocr/dto/supplier-receipt-evidence.dto';
import type { OcrStatus } from '../receipt-ocr/schemas/receipt-ocr-scan.schema';
import { cmToMm } from '../../common/utils/units';
import { PackagingStockLedger, type PoolCounts, type StockCatalog } from './packaging-stock.ledger';
import type { StockPool } from './schemas/packaging-stock.schema';

export interface ConsumptionResult {
  consumed: { materialCode: string; condition: 'new' | 'reused'; quantity: number; savingVnd: number }[];
  warnings: string[];
}

/** 1 dòng cần trừ khi đóng gói: vật tư/thùng của 1 kiện trong kế hoạch. */
export interface ParcelMaterialNeed {
  code: string;
  quantity: number;
  planId: Types.ObjectId;
  parcelNo: number;
  /**
   * (05/10/2026) false = chỉ lấy hàng MỚI (kiện có hàng dễ vỡ mà cài đặt không
   * cho dùng thùng tái sử dụng). Không gửi = được dùng hàng tái sử dụng.
   */
  allowReused?: boolean;
  /**
   * (21/10/2026) Nhân viên chọn nguồn thùng: `new` = chỉ lấy hàng MỚI; `reused` = chỉ lấy
   * hàng TÁI SỬ DỤNG (thiếu → coi như hết hàng). Không gửi = tự động (tái sử dụng trước).
   */
  source?: 'new' | 'reused';
  /** Ghi vào sổ kho cho dòng trừ tồn này (VD lý do chọn thùng mới thay tái sử dụng). */
  note?: string | null;
}

/** (21/10/2026) Kiện nào đã lấy từ ngăn nào (mới / tái sử dụng) và bao nhiêu. */
export interface ParcelSourceTaken {
  parcelNo: number;
  source: 'new' | 'reused';
  quantity: number;
}

/** Tồn trước/sau của 1 mã sau khi trừ (để báo sắp hết). */
export interface ParcelConsumed {
  code: string;
  name: string;
  before: number;
  after: number;
  reorderLevel: number;
  savingVnd: number;
  /** (21/10/2026) Chi tiết từng kiện lấy từ ngăn nào. */
  sources: ParcelSourceTaken[];
}

export interface ParcelConsumption {
  consumed: ParcelConsumed[];
  shortfalls: { planId: Types.ObjectId; parcelNo: number; code: string; missing: number }[];
}

export interface RecoveryResult {
  line: PackagingInspectionLineDto;
  recoveredToReuse: boolean;
  outcome: string;
}

/**
 * ===================================================================
 * G4 (27/09/2026) — VẬT LIỆU ĐÓNG GÓI + TÁI SỬ DỤNG
 * ===================================================================
 * - Nhập vật liệu mới (purchase) -> qty_new.
 * - pack -> tự TRỪ vật liệu theo gợi ý đóng gói ĐANG HIỆU LỰC của nhóm đơn:
 *   ưu tiên hàng tái sử dụng (ghi số tiền tiết kiệm), TRỪ khi hàng dễ vỡ (gợi ý
 *   dùng Bubble Wrap) -> thùng chỉ dùng hàng MỚI. KHÔNG chặn pack nếu thiếu vật
 *   liệu/chưa khai danh mục (dữ liệu cũ) — chỉ trả cảnh báo.
 * - Kiểm hàng hoàn (G3) -> thu hồi vật liệu hạng A (đã gỡ nhãn, chưa quá số lần)
 *   vào qty_reused, CÙNG transaction với phiếu hoàn.
 * ===================================================================
 */
/** AOFP-224 — trường riêng của túi niêm phong (cm trên form → mm cho engine). */
function mailerFields(dto: CreatePackagingMaterialDto): Record<string, unknown> {
  const mm = (cm: number | undefined): number => cmToMm(cm ?? 0);
  return {
    length_cm: dto.length_cm ?? null,
    width_cm: dto.width_cm ?? null,
    height_cm: null,
    flat: { width_mm: mm(dto.width_cm), length_mm: mm(dto.length_cm) },
    tare_g: dto.tare_g ?? null,
    max_load_g: dto.max_load_g ?? DEFAULT_MAILER_MAX_LOAD_G,
  };
}

/** Tải hàng tối đa mặc định của 1 túi niêm phong (giả định — PACKAGING_STANDARD §4.3). */
export const DEFAULT_MAILER_MAX_LOAD_G = 3000;

/** 08/11/2026 — kết quả ghi hao hụt; `stock` dùng để báo tồn sau khi giao dịch lưu xong. */
export interface WasteResult {
  taken: number;
  unitCostVnd: number;
  stock: { code: string; name: string; before: number; after: number; reorderLevel: number } | null;
}

export interface MaterialLookRow {
  code: string;
  kind: MaterialLookKind;
  material_type: string | null;
  color: string | null;
  opacity: number | null;
  fold: boolean;
  animate: boolean;
  speed: number;
}

@Injectable()
export class PackagingMaterialsService {
  constructor(
    @InjectModel(PackagingMaterial.name) private readonly materialModel: Model<PackagingMaterialDocument>,
    @InjectModel(PackagingMovement.name) private readonly movementModel: Model<PackagingMovementDocument>,
    @InjectConnection() private readonly connection: Connection,
    // 08/11/2026 — báo khi sửa ngưỡng làm tồn hiện có rơi vào mức cảnh báo. @Optional để spec cũ không vỡ.
    @Optional() private readonly stockAlerts?: PackagingStockAlertService,
    // 11/11/2026 — ảnh phiếu NCC + OCR đối chiếu. @Optional để spec cũ không vỡ.
    @Optional() private readonly receiptOcr?: ReceiptOcrService,
    // 27/11/2026 — đọc thư viện mô hình 3D để gắn hình cho vật tư. @Optional để spec cũ không vỡ.
    @Optional() @InjectModel(ProductModel.name) private readonly productModelModel?: Model<ProductModel>,
    // 27/11/2026 — cấu hình hình 3D theo mã. @Optional để spec cũ không vỡ.
    @Optional() @InjectModel(MaterialLook.name) private readonly lookModel?: Model<MaterialLook>,
    // AOFP-373 — tồn theo kho. @Optional: spec cũ không có ledger thì đọc/ghi tổng trên danh mục.
    @Optional() private readonly ledger?: PackagingStockLedger,
  ) {}

  // ------------------------------------------------------------ danh mục

  async create(dto: CreatePackagingMaterialDto): Promise<PackagingMaterialDocument> {
    if (dto.kind === 'box' && (!dto.length_cm || !dto.width_cm || !dto.height_cm || dto.height_cm < 1)) {
      this.fail(E.INVALID_DEFINITION, 'Thùng phải khai đủ 3 kích thước (dài, rộng, cao).', HttpStatus.BAD_REQUEST);
    }
    if (dto.kind === 'mailer' && (!dto.length_cm || !dto.width_cm || dto.tare_g === undefined)) {
      this.fail(
        E.INVALID_DEFINITION,
        'Túi niêm phong phải khai rộng (width_cm), dài (length_cm) trải phẳng và khối lượng túi (tare_g).',
        HttpStatus.BAD_REQUEST,
      );
    }
    if (dto.kind === 'cushioning' && !dto.match_material_type) {
      this.fail(E.INVALID_DEFINITION, 'Vật liệu đệm phải khai match_material_type (VD "Bubble Wrap").', HttpStatus.BAD_REQUEST);
    }
    try {
      return await this.materialModel.create({
        code: dto.code,
        name: dto.name,
        kind: dto.kind,
        unit_cost_vnd: dto.unit_cost_vnd,
        reusable: dto.kind === 'mailer' ? false : (dto.reusable ?? true),
        max_reuse_cycles: dto.max_reuse_cycles ?? 3,
        // Thùng bắt buộc đủ 3 số; vật liệu đệm khai được kích thước một đơn vị (không bắt buộc), `height_cm` là độ dày.
        length_cm: dto.kind === 'box' || dto.kind === 'cushioning' ? (dto.length_cm ?? null) : null,
        width_cm: dto.kind === 'box' || dto.kind === 'cushioning' ? (dto.width_cm ?? null) : null,
        height_cm: dto.kind === 'box' || dto.kind === 'cushioning' ? (dto.height_cm ?? null) : null,
        match_material_type: dto.kind === 'cushioning' ? dto.match_material_type : null,
        fefco_code: dto.kind === 'box' ? (dto.fefco_code ?? null) : null,
        ply: dto.kind === 'box' ? (dto.ply ?? null) : null,
        ...(dto.kind === 'mailer' ? mailerFields(dto) : {}),
      });
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
        this.fail(E.CODE_IN_USE, `Mã vật liệu "${dto.code}" đã tồn tại.`, HttpStatus.CONFLICT);
      }
      throw error;
    }
  }

  async list(includeInactive = false): Promise<PackagingMaterialDocument[]> {
    return this.materialModel.find(includeInactive ? {} : { is_active: true }).sort({ kind: 1, code: 1 });
  }

  async get(code: string): Promise<PackagingMaterialDocument> {
    const m = await this.materialModel.findOne({ code });
    if (!m) this.fail(E.NOT_FOUND, `Không tìm thấy vật liệu "${code}".`, HttpStatus.NOT_FOUND);
    return m;
  }

  /**
   * 27/11/2026 — gắn / bỏ mô hình 3D cho vật tư (thùng, túi niêm phong, vật liệu chống sốc).
   * Chỉ là hình hiển thị trong hướng dẫn đóng gói; engine chọn thùng không đọc trường này.
   */
  async setModel(code: string, modelId: string | null): Promise<PackagingMaterialDocument> {
    const material = await this.get(code);
    let id: Types.ObjectId | null = null;
    if (modelId) {
      id = new Types.ObjectId(modelId);
      const model = await this.models().exists({ _id: id, status: 'active' });
      if (!model) this.fail(E.MODEL_NOT_USABLE, 'Mô hình 3D không tồn tại hoặc đã ngừng dùng.', HttpStatus.BAD_REQUEST);
      // Chỉ nhận mô hình vật tư cùng loại (thùng ↔ thùng…) — mô hình áo / giày không thay được hình thùng.
      const fits = await this.models().exists({ _id: id, used_for: 'material', material_kind: material.kind });
      if (!fits) this.fail(E.MODEL_NOT_USABLE, 'Chỉ gắn được mô hình vật tư cùng loại với mã này.', HttpStatus.BAD_REQUEST);
    }
    return (await this.materialModel.findOneAndUpdate({ code }, { $set: { model_id: id } }, { returnDocument: 'after' })) ?? (await this.get(code));
  }

  /** Bảng mã vật tư → ảnh chụp mô hình 3D hiện tại, cho màn hướng dẫn đóng gói và trang vật liệu. */
  async modelMap(): Promise<{ code: string; kind: string; material_type: string | null; model: ModelSnapshot & { name: string } }[]> {
    const rows = await this.materialModel.find({ model_id: { $ne: null } }, { code: 1, kind: 1, material_type: 1, model_id: 1 }).lean();
    const ids = rows.map((r) => r.model_id).filter((x): x is Types.ObjectId => x != null);
    const models = await this.models().find({ _id: { $in: ids } }).lean<ProductModelLean[]>();
    const byId = new Map(models.map((m) => [m._id.toString(), m]));
    return rows.flatMap((r) => {
      const m = r.model_id ? byId.get(r.model_id.toString()) : undefined;
      return m ? [{ code: r.code, kind: r.kind, material_type: r.material_type ?? null, model: { ...toSnapshot(m), name: m.name } }] : [];
    });
  }

  /** 27/11/2026 — cấu hình hình 3D đã lưu của mọi mã (thiếu = mặc định). */
  async looks(): Promise<MaterialLookRow[]> {
    const rows = await this.looks_().find({}).lean();
    return rows.map((r) => ({
      code: r.code, kind: r.kind, material_type: r.material_type ?? null,
      color: r.color ?? null, opacity: r.opacity ?? null, fold: r.fold, animate: r.animate, speed: r.speed,
    }));
  }

  /** Lưu cấu hình hình 3D cho mã thùng / túi niêm phong / chống sốc (packaging_materials) hoặc túi zip (packaging_bags). */
  async setLook(code: string, dto: SetMaterialLookDto): Promise<MaterialLookRow> {
    let kind: MaterialLookKind;
    let materialType: string | null = null;
    const material = await this.materialModel.findOne({ code }, { kind: 1, material_type: 1 }).lean();
    if (material) {
      kind = material.kind;
      materialType = material.material_type ?? null;
    } else if (await this.connection.collection('packaging_bags').findOne({ code }, { projection: { _id: 1 } })) {
      kind = 'zip';
    } else {
      this.fail(E.NOT_FOUND, `Không tìm thấy vật liệu "${code}".`, HttpStatus.NOT_FOUND);
    }
    const set = { kind, material_type: materialType, color: dto.color, opacity: dto.opacity, fold: dto.fold, animate: dto.animate, speed: dto.speed };
    await this.looks_().updateOne({ code }, { $set: set }, { upsert: true });
    return { code, ...set };
  }

  async update(code: string, dto: UpdatePackagingMaterialDto): Promise<PackagingMaterialDocument> {
    const set: Record<string, unknown> = {};
    if (dto.name !== undefined) set.name = dto.name;
    if (dto.unit_cost_vnd !== undefined) set.unit_cost_vnd = dto.unit_cost_vnd;
    if (dto.reusable !== undefined) set.reusable = dto.reusable;
    if (dto.max_reuse_cycles !== undefined) set.max_reuse_cycles = dto.max_reuse_cycles;
    if (dto.reorder_level !== undefined) set.reorder_level = dto.reorder_level;
    if (dto.fefco_code !== undefined) set.fefco_code = dto.fefco_code;
    if (dto.ply !== undefined) set.ply = dto.ply;
    if (dto.length_cm !== undefined) set.length_cm = dto.length_cm;
    if (dto.width_cm !== undefined) set.width_cm = dto.width_cm;
    if (dto.height_cm !== undefined) set.height_cm = dto.height_cm;
    if (Object.keys(set).length === 0) this.fail(E.NOTHING_TO_UPDATE, 'Không có trường nào để cập nhật.', HttpStatus.BAD_REQUEST);
    const before = await this.get(code);
    // AOFP-881 — kích thước thùng / túi đã nằm trong các kế hoạch đã tính nên không sửa tại chỗ; chỉ vật liệu đệm sửa được.
    if (before.kind !== 'cushioning' && (dto.length_cm !== undefined || dto.width_cm !== undefined || dto.height_cm !== undefined)) {
      this.fail(E.INVALID_DEFINITION, 'Chỉ vật liệu đệm sửa được kích thước; thùng và túi cần tạo mã mới.', HttpStatus.BAD_REQUEST);
    }
    const updated = (await this.materialModel.findOneAndUpdate({ code }, { $set: set }, { returnDocument: 'after' })) ?? (await this.get(code));
    if (dto.reorder_level !== undefined && dto.reorder_level !== before.reorder_level) {
      const stock = usableStock(updated);
      await this.stockAlerts?.notifyIfWorse({
        kind: updated.kind === 'box' ? 'box' : 'material', code: updated.code, name: updated.name,
        before: stock, after: stock, previousReorderLevel: before.reorder_level, reorderLevel: updated.reorder_level,
        trigger: 'vừa sửa ngưỡng',
      });
    }
    return updated;
  }

  async setActive(code: string, active: boolean): Promise<PackagingMaterialDocument> {
    const m = await this.get(code);
    if (!active && m.qty_new + m.qty_reused > 0) {
      this.fail(E.HAS_STOCK, `Vật liệu "${code}" còn ${String(m.qty_new + m.qty_reused)} đơn vị — dùng hết trước khi vô hiệu hóa.`, HttpStatus.CONFLICT);
    }
    await this.materialModel.updateOne({ code }, { $set: { is_active: active } });
    return this.get(code);
  }

  async purchase(code: string, dto: PurchasePackagingDto, actorId: string): Promise<PackagingMaterialDocument> {
    requireMaterialPhotos(dto.document_photo_urls);
    const m = await this.get(code);
    if (!m.is_active) this.fail(E.INACTIVE, `Vật liệu "${code}" đã bị vô hiệu hóa.`, HttpStatus.CONFLICT);
    return (await this.receiveFromSupplier(m, dto, actorId)) ?? m;
  }

  /**
   * 11/11/2026 — nhập hàng MỚI từ NCC (mua vật liệu, stock-in thùng / vật tư): bắt ảnh phiếu,
   * đối chiếu số AI đọc trên phiếu, `$inc qty_new` + 1 dòng sổ cùng transaction, báo khi lệch.
   * null = vật liệu vừa bị xoá.
   */
  async receiveFromSupplier(
    material: { _id: Types.ObjectId; code: string; kind?: PackagingMaterialKind },
    dto: SupplierReceiptEvidenceDto & { quantity: number; note?: string; warehouse_id?: string },
    actorId: string,
  ): Promise<PackagingMaterialDocument | null> {
    this.assertIntakeCap(material, dto.quantity);
    const warehouseId = await this.pickWarehouse(dto.warehouse_id);
    const intake = this.receiptOcr
      ? await this.receiptOcr.prepareMaterialIntake(material.code, dto.quantity, dto)
      : { fields: materialIntakeFields(requireMaterialPhotos(dto.document_photo_urls), dto.supplier, NOT_CHECKED), mismatch: null };
    const updated = await this.writeStockIn(material._id, dto.quantity, actorId, dto.note, intake.fields, warehouseId);
    if (updated && intake.mismatch && this.receiptOcr) await this.receiptOcr.notifyMaterialMismatch(material.code, intake.mismatch);
    if (updated && this.receiptOcr) await this.receiptOcr.afterMaterialIntake(material.code, intake.fields);
    return updated;
  }

  /** 07/12/2026 (10.6) — trần mỗi lần nhập theo loại: thùng 2.000, túi 5.000, vật tư chèn 10.000. */
  private assertIntakeCap(material: { code: string; kind?: PackagingMaterialKind }, quantity: number): void {
    const kind = material.kind; // caller luôn truyền document vật tư đầy đủ (purchase, stock-in thùng / vật tư)
    if (!kind) return;
    const cap = MATERIAL_INTAKE_CAPS[kind];
    if (quantity <= cap) return;
    const unit = kind === 'box' ? 'thùng' : kind === 'mailer' ? 'túi' : 'đơn vị vật tư chèn';
    throw new AppException(
      RECEIPT_OCR_ERROR_CODES.MATERIAL_QUANTITY_TOO_LARGE,
      `Tối đa ${cap.toLocaleString('vi-VN')} ${unit} mỗi lần nhập (${material.code}). Phiếu lớn hơn thì nhập nhiều lần.`,
      HttpStatus.BAD_REQUEST,
      { code: material.code, kind, quantity, max: cap },
    );
  }

  async listMovements(code?: string, limit = 100, ocrStatus?: OcrStatus): Promise<PackagingMovementDocument[]> {
    const filter = { ...(code ? { material_code: code } : {}), ...(ocrStatus ? { ocr_status: ocrStatus } : {}) };
    return this.movementModel.find(filter).sort({ created_at: -1 }).limit(Math.min(500, Math.max(1, limit)));
  }

  /** AOFP-780 — các dòng TRỪ KHO của 1 kế hoạch đóng gói (cũ → mới), để hiện tồn trước/sau từng kiện. */
  async consumedByPlan(planId: Types.ObjectId): Promise<Pick<PackagingMovement, 'material_code' | 'parcel_no' | 'delta' | 'balance_after'>[]> {
    return this.movementModel
      .find({ packing_plan_id: planId, type: 'consume' })
      .select('material_code parcel_no delta balance_after')
      .sort({ created_at: 1, _id: 1 })
      .lean();
  }

  /** Số liệu cho Dashboard: tiết kiệm, tỷ lệ dùng lại, tỷ lệ làm theo gợi ý đóng gói. */
  async savingsSummary(): Promise<{
    totalSavingVnd: number; unitsConsumedNew: number; unitsConsumedReused: number; unitsRecovered: number; reuseRate: number;
    unitsRecoveredInternal: number; unitsInternalUsed: number; unitsDiscarded: number;
    groupsPacked: number; groupsFollowedRecommendation: number; recommendationFollowRate: number;
  }> {
    const rows = await this.movementModel.aggregate<{ _id: { type: string; condition: string }; units: number; saving: number }>([
      { $match: { type: { $in: ['consume', 'recover', 'internal_use', 'discard'] } } },
      { $group: { _id: { type: '$type', condition: '$condition' }, units: { $sum: { $abs: '$delta' } }, saving: { $sum: '$saving_vnd' } } },
    ]);
    const pick = (t: string, c: string): number => rows.find((r) => r._id.type === t && r._id.condition === c)?.units ?? 0;
    const unitsConsumedNew = pick('consume', 'new');
    const unitsConsumedReused = pick('consume', 'reused');
    const total = unitsConsumedNew + unitsConsumedReused;
    const groups = await this.movementModel.aggregate<{ _id: string; followed: boolean | null }>([
      { $match: { type: 'consume', ref_type: 'order_group', followed_recommendation: { $ne: null } } },
      { $group: { _id: '$ref_id', followed: { $first: '$followed_recommendation' } } },
    ]);
    const groupsFollowed = groups.filter((g) => g.followed === true).length;
    return {
      totalSavingVnd: rows.reduce((sum, r) => sum + r.saving, 0),
      unitsConsumedNew,
      unitsConsumedReused,
      unitsRecovered: pick('recover', 'reused'),
      reuseRate: total > 0 ? Math.round((unitsConsumedReused / total) * 1000) / 10 : 0,
      unitsRecoveredInternal: pick('recover', 'internal'),
      unitsInternalUsed: pick('internal_use', 'internal'),
      unitsDiscarded: pick('discard', 'discarded'),
      groupsPacked: groups.length,
      groupsFollowedRecommendation: groupsFollowed,
      recommendationFollowRate: groups.length > 0 ? Math.round((groupsFollowed / groups.length) * 1000) / 10 : 0,
    };
  }

  // ----------------------------------------------------- trừ khi đóng gói

  /** Chạy 1 đoạn việc trong transaction (dùng cho pack: đổi trạng thái + trừ vật liệu cùng lúc). */
  async withTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
    return this.runTx(work);
  }

  /**
   * Trừ vật liệu cho 1 nhóm đơn vừa "packed".
   * - Có `session`: chạy CHUNG transaction với bước đổi trạng thái pack (khuyến nghị).
   * - Có `materialsUsed`: trừ ĐÚNG vật liệu nhân viên khai (mới/tái sử dụng) và ghi
   *   nhận có làm theo gợi ý hay không. Không có: trừ theo gợi ý (ưu tiên tái sử dụng,
   *   hàng dễ vỡ chỉ dùng thùng mới).
   * - Idempotent theo nhóm đơn. Thiếu vật liệu KHÔNG chặn pack — chỉ trả cảnh báo.
   */
  /**
   * GỘP main + thi_dev (04/10/2026) — trừ tồn cho các kiện vừa đóng của kế
   * hoạch đóng gói (gọi TRONG transaction của PackingPlanService.pack). Mỗi
   * dòng ưu tiên hàng TÁI SỬ DỤNG nếu vật tư cho phép (ghi tiết kiệm), thiếu
   * mới lấy hàng mới.
   * - `strict` (thùng): thiếu → ném lỗi để caller rollback (không đóng gói khi
   *   kho không còn thùng).
   * - không strict (vật tư chèn): trừ được bao nhiêu trừ bấy nhiêu, phần thiếu
   *   trả trong `shortfalls` để báo, KHÔNG chặn đóng gói.
   */
  async consumeForParcels(
    session: ClientSession,
    needs: ParcelMaterialNeed[],
    groupId: Types.ObjectId,
    actorId: string,
    options: { strict: boolean; onShortage?: (need: ParcelMaterialNeed, available: number) => never },
  ): Promise<ParcelConsumption> {
    const balances = new Map<string, ParcelConsumed>();
    const shortfalls: ParcelConsumption['shortfalls'] = [];
    // AOFP-373 — trừ ở kho đang đóng gói nhóm này.
    const warehouseId = needs.some((n) => n.quantity > 0) ? await this.groupWarehouse(groupId, session) : null;
    for (const need of needs) {
      if (need.quantity <= 0) continue;
      const m = await this.materialModel.findOne({ code: need.code }).session(session);
      const pools = m ? await this.poolsAt(m, warehouseId, session) : null;
      const available = pools ? usableStock(pools) : 0;
      // Ngăn được phép lấy: kiện cấm tái sử dụng hoặc nhân viên chọn "mới" → chỉ hàng MỚI;
      // nhân viên chọn "tái sử dụng" → chỉ hàng TÁI SỬ DỤNG (21/10/2026).
      const reusedAllowed = need.allowReused !== false && need.source !== 'new';
      const reusedPool = m && pools && m.reusable && reusedAllowed ? pools.qty_reused : 0;
      const newPool = pools && need.source !== 'reused' ? pools.qty_new : 0;
      const usable = Math.min(available, reusedPool + newPool);
      const sources: ParcelSourceTaken[] = [];
      if (options.strict && (!m || usable < need.quantity)) {
        if (options.onShortage) options.onShortage(need, usable);
        this.fail(E.INSUFFICIENT_STOCK, `Kho chỉ còn ${String(usable)} "${need.code}", cần ${String(need.quantity)}.`, HttpStatus.CONFLICT);
      }
      let remaining = m ? Math.min(need.quantity, usable) : 0;
      let saving = 0;
      if (m && remaining > 0 && reusedPool > 0) {
        const take = Math.min(remaining, reusedPool);
        if (await this.takeFrom(session, m, warehouseId, 'qty_reused', take)) {
          saving = take * m.unit_cost_vnd;
          await this.recordParcel(m, 'reused', -take, saving, groupId, need, available - take, actorId, session, warehouseId);
          sources.push({ parcelNo: need.parcelNo, source: 'reused', quantity: take });
          remaining -= take;
        }
      }
      let taken = m ? Math.min(need.quantity, usable) - remaining : 0;
      if (m && remaining > 0) {
        if (await this.takeFrom(session, m, warehouseId, 'qty_new', remaining)) {
          await this.recordParcel(m, 'new', -remaining, 0, groupId, need, available - taken - remaining, actorId, session, warehouseId);
          sources.push({ parcelNo: need.parcelNo, source: 'new', quantity: remaining });
          taken += remaining;
        } else if (options.strict) {
          if (options.onShortage) options.onShortage(need, available - taken);
          this.fail(E.INSUFFICIENT_STOCK, `Kho vừa hết "${need.code}" trong lúc đóng gói — tải lại rồi thử lại.`, HttpStatus.CONFLICT);
        }
      }
      if (m && taken > 0) {
        const previous = balances.get(m.code);
        balances.set(m.code, {
          code: m.code,
          name: m.name,
          before: previous?.before ?? available,
          after: available - taken,
          reorderLevel: m.reorder_level,
          savingVnd: (previous?.savingVnd ?? 0) + saving,
          sources: [...(previous?.sources ?? []), ...sources],
        });
      }
      if (taken < need.quantity) {
        shortfalls.push({ planId: need.planId, parcelNo: need.parcelNo, code: need.code, missing: need.quantity - taken });
      }
    }
    return { consumed: [...balances.values()], shortfalls };
  }

  /**
   * (05/10/2026) Thu hồi khi THÁO kiện (đơn hủy sau khi đã đóng): thùng + vật tư
   * chèn còn dùng được. Gọi TRONG transaction của tháo kiện.
   * - `reusable` + loại tái sử dụng được → cộng `qty_reused`, sổ `recover`.
   * - `damaged`, hoặc thùng loại không tái sử dụng → sổ `discard`.
   * - `strict` (vật tư chèn người dùng chủ động khai thu hồi) mà loại không tái
   *   sử dụng được → 400 PKG_MATERIAL_NOT_REUSABLE (không âm thầm bỏ).
   */
  async recoverFromUnpack(
    lines: { code: string; quantity: number; condition: 'reusable' | 'damaged'; strict?: boolean }[],
    ref: { groupId: Types.ObjectId; planId: Types.ObjectId; parcelNo: number },
    actorId: string,
    session: ClientSession,
  ): Promise<{ code: string; quantity: number; outcome: 'reused' | 'discarded' | 'unknown' }[]> {
    const out: { code: string; quantity: number; outcome: 'reused' | 'discarded' | 'unknown' }[] = [];
    const warehouseId = lines.some((l) => l.quantity > 0) ? await this.groupWarehouse(ref.groupId, session) : null;
    for (const line of lines) {
      if (line.quantity <= 0) continue;
      const m = await this.materialModel.findOne({ code: line.code }).session(session);
      if (!m) {
        out.push({ code: line.code, quantity: line.quantity, outcome: 'unknown' });
        continue;
      }
      if (line.strict && line.condition === 'reusable' && !m.reusable) {
        this.fail(E.NOT_REUSABLE, `Vật tư "${m.code}" không tái sử dụng được — bật "reusable" trong danh mục trước khi thu hồi.`, HttpStatus.BAD_REQUEST);
      }
      const reused = line.condition === 'reusable' && m.reusable;
      const before = usableStock(await this.poolsAt(m, warehouseId, session));
      if (reused) await this.putInto(session, m, warehouseId, 'qty_reused', line.quantity);
      await this.movementModel.create([{
        material_code: m.code, condition: reused ? 'reused' : 'discarded', type: reused ? 'recover' : 'discard',
        delta: line.quantity, saving_vnd: 0, ref_type: 'order_group', ref_id: ref.groupId.toString(),
        note: reused ? 'Thu hồi khi tháo kiện (đơn hủy sau khi đóng)' : 'Hỏng/không dùng lại khi tháo kiện — bỏ',
        actor_id: actorId, packing_plan_id: ref.planId, parcel_no: ref.parcelNo, warehouse_id: warehouseId,
        balance_after: before + (reused ? line.quantity : 0), created_at: new Date(),
      }], { session });
      out.push({ code: m.code, quantity: line.quantity, outcome: reused ? 'reused' : 'discarded' });
    }
    return out;
  }

  /**
   * (08/10/2026) Ghi HAO HỤT: vật tư/thùng đã lấy khỏi kho nhưng hỏng trước khi
   * được tính vào kiện (vd đổi thùng lúc đóng, thùng cũ rách). Trừ tồn thật —
   * ưu tiên hàng mới — và ghi sổ `waste`. Tồn không đủ thì trừ phần có, ghi chú
   * phần thiếu (không chặn: hàng đã hỏng ngoài đời rồi). Gọi TRONG transaction.
   */
  async recordWaste(
    code: string,
    quantity: number,
    ref: { groupId: Types.ObjectId; planId: Types.ObjectId; parcelNo: number },
    actorId: string,
    note: string,
    session: ClientSession,
  ): Promise<WasteResult> {
    const m = await this.materialModel.findOne({ code }).session(session);
    if (!m || quantity <= 0) return { taken: 0, unitCostVnd: 0, stock: null };
    const warehouseId = await this.groupWarehouse(ref.groupId, session);
    const pools = await this.poolsAt(m, warehouseId, session);
    let remaining = quantity;
    let taken = 0;
    const fromNew = Math.min(remaining, pools.qty_new);
    if (fromNew > 0 && (await this.takeFrom(session, m, warehouseId, 'qty_new', fromNew))) {
      taken += fromNew;
      remaining -= fromNew;
    }
    const fromReused = Math.min(remaining, pools.qty_reused);
    if (fromReused > 0 && (await this.takeFrom(session, m, warehouseId, 'qty_reused', fromReused))) taken += fromReused;
    const before = usableStock(pools);
    await this.movementModel.create([{
      material_code: m.code, condition: 'discarded', type: 'waste', delta: -taken, saving_vnd: 0,
      ref_type: 'order_group', ref_id: ref.groupId.toString(),
      note: taken < quantity ? `${note} (tồn chỉ đủ trừ ${String(taken)}/${String(quantity)})` : note,
      actor_id: actorId, packing_plan_id: ref.planId, parcel_no: ref.parcelNo, warehouse_id: warehouseId,
      balance_after: before - taken, created_at: new Date(),
    }], { session });
    return {
      taken,
      unitCostVnd: m.unit_cost_vnd,
      stock: { code: m.code, name: m.name, before, after: before - taken, reorderLevel: m.reorder_level },
    };
  }

  /** Nhập thêm hàng MỚI theo _id, không phiếu NCC — chỉ script seed dùng (route dùng receiveFromSupplier). */
  async stockInById(
    id: Types.ObjectId, quantity: number, actorId: string | null, note?: string, warehouseId?: string,
  ): Promise<PackagingMaterialDocument | null> {
    return this.writeStockIn(id, quantity, actorId, note, null, await this.pickWarehouse(warehouseId));
  }

  private async writeStockIn(
    id: Types.ObjectId, quantity: number, actorId: string | null, note: string | undefined, evidence: MaterialIntakeFields | null,
    warehouseId: Types.ObjectId | null,
  ): Promise<PackagingMaterialDocument | null> {
    return this.runTx(async (session) => {
      let updated: PackagingMaterialDocument | null;
      if (this.ledger && warehouseId) {
        const m = await this.materialModel.findOne({ _id: id }).session(session);
        if (!m) return null;
        await this.ledger.put(session, warehouseId, m.code, 'qty_new', quantity);
        updated = await this.materialModel.findOne({ _id: id }).session(session);
      } else {
        updated = await this.materialModel.findOneAndUpdate({ _id: id }, { $inc: { qty_new: quantity } }, { returnDocument: 'after', session });
      }
      if (!updated) return null;
      await this.movementModel.create([{
        material_code: updated.code, condition: 'new', type: 'purchase', delta: quantity, saving_vnd: 0,
        ref_type: null, ref_id: null, note: note?.trim() ? note.trim() : null, actor_id: actorId ?? 'system', warehouse_id: warehouseId,
        balance_after: usableStock(await this.poolsAt(updated, warehouseId, session)), created_at: new Date(), ...evidence,
      }], { session });
      return updated;
    });
  }

  private async recordParcel(
    m: PackagingMaterialDocument, condition: 'new' | 'reused', delta: number, saving: number,
    groupId: Types.ObjectId, need: ParcelMaterialNeed, balanceAfter: number, actorId: string, session: ClientSession,
    warehouseId: Types.ObjectId | null,
  ): Promise<void> {
    await this.movementModel.create([{
      material_code: m.code, condition, type: 'consume', delta, saving_vnd: saving, warehouse_id: warehouseId,
      ref_type: 'order_group', ref_id: groupId.toString(), note: need.note ?? null, actor_id: actorId,
      packing_plan_id: need.planId, parcel_no: need.parcelNo, balance_after: balanceAfter, created_at: new Date(),
    }], { session });
  }

  /** Xuất vật liệu hạng B dùng nội bộ (đựng hàng, chia khu...). */
  async internalUse(code: string, dto: InternalUseDto, actorId: string): Promise<PackagingMaterialDocument> {
    const m = await this.get(code);
    const warehouseId = await this.pickWarehouse(dto.warehouse_id);
    return this.runTx(async (session) => {
      if (!(await this.takeFrom(session, m, warehouseId, 'qty_internal', dto.quantity))) {
        const left = (await this.poolsAt(m, warehouseId, session)).qty_internal;
        this.fail(E.INSUFFICIENT_INTERNAL, `Tồn nội bộ (hạng B) của "${code}" chỉ còn ${String(left)}.`, HttpStatus.CONFLICT);
      }
      await this.record(code, 'internal', 'internal_use', -dto.quantity, 0, null, null, dto.purpose, actorId, session, warehouseId);
      return (await this.materialModel.findOne({ code }).session(session)) ?? m;
    });
  }

  // ------------------------------------------------ thu hồi từ hàng hoàn

  /** Gọi TRONG transaction của ReturnsService.inspect. */
  async recoverFromReturn(lines: PackagingInspectionLineDto[], returnRequestId: string, actorId: string, session: ClientSession): Promise<RecoveryResult[]> {
    const out: RecoveryResult[] = [];
    for (const line of lines) {
      const m = await this.get(line.material_code);
      // AOFP-373 — thùng thu hồi vào kho NHẬN hàng hoàn (hạng C không vào kho nào).
      const warehouseId = line.grade === 'C' ? null : await this.pickWarehouse(line.warehouse_id, session);
      if (line.grade === 'B') {
        // Hạng B -> ngăn NỘI BỘ (không bao giờ dùng để giao hàng).
        await this.putInto(session, m, warehouseId, 'qty_internal', line.quantity);
        await this.record(m.code, 'internal', 'recover', line.quantity, 0, 'return_request', returnRequestId, 'Thu hồi hạng B — dùng nội bộ', actorId, session, warehouseId);
        out.push({ line, recoveredToReuse: false, outcome: 'Hạng B — vào kho vật liệu nội bộ' });
        continue;
      }
      if (line.grade === 'C') {
        await this.record(m.code, 'discarded', 'discard', line.quantity, 0, 'return_request', returnRequestId, 'Không dùng lại được — loại bỏ', actorId, session);
        out.push({ line, recoveredToReuse: false, outcome: 'Không dùng lại được — loại bỏ' });
        continue;
      }
      if (!m.reusable) this.fail(E.NOT_REUSABLE, `Vật liệu "${m.code}" không tái sử dụng được — đánh dấu không dùng lại được.`, HttpStatus.BAD_REQUEST);
      // Nhãn cũ có tên/SĐT/địa chỉ khách trước — dùng lại mà còn nhãn là lộ dữ liệu cá nhân.
      if (line.old_label_removed !== true) {
        this.fail(E.OLD_LABEL_NOT_REMOVED, `"${m.code}": phải gỡ/che nhãn vận chuyển cũ trước khi nhập lại tồn.`, HttpStatus.BAD_REQUEST);
      }
      if ((line.reuse_cycle_seen ?? 0) >= m.max_reuse_cycles) {
        await this.record(m.code, 'discarded', 'discard', line.quantity, 0, 'return_request', returnRequestId, 'Quá số lần tái sử dụng — loại bỏ', actorId, session);
        out.push({ line, recoveredToReuse: false, outcome: `Đã dùng ${String(line.reuse_cycle_seen)}/${String(m.max_reuse_cycles)} lần — loại bỏ` });
        continue;
      }
      await this.putInto(session, m, warehouseId, 'qty_reused', line.quantity);
      await this.record(m.code, 'reused', 'recover', line.quantity, 0, 'return_request', returnRequestId, 'Thu hồi — dùng lại được', actorId, session, warehouseId);
      out.push({ line, recoveredToReuse: true, outcome: 'Dùng lại được — đã nhập vào tồn' });
    }
    return out;
  }

  // ------------------------------------------------------------ nội bộ

  private async record(
    code: string, condition: MaterialCondition, type: MaterialMovementType, delta: number, saving: number,
    refType: string | null, refId: string | null, note: string | null, actorId: string, session: ClientSession,
    warehouseId: Types.ObjectId | null = null,
  ): Promise<void> {
    await this.movementModel.create([{
      material_code: code, condition, type, delta, saving_vnd: saving, ref_type: refType, ref_id: refId, note, actor_id: actorId,
      warehouse_id: warehouseId, created_at: new Date(),
    }], { session });
  }

  private looks_(): Model<MaterialLook> {
    if (!this.lookModel) throw new Error('MaterialLook chưa được đăng ký trong PackagingMaterialsModule.');
    return this.lookModel;
  }

  private models(): Model<ProductModel> {
    if (!this.productModelModel) throw new Error('ProductModel chưa được đăng ký trong PackagingMaterialsModule.');
    return this.productModelModel;
  }

  // ------------------------------------------------- tồn theo kho (AOFP-373)

  /** Kho của thao tác nhập/xuất tay (xem PackagingStockLedger.resolveWarehouse). */
  private async pickWarehouse(id?: string | null, session?: ClientSession): Promise<Types.ObjectId | null> {
    if (this.ledger) return this.ledger.resolveWarehouse(id, session);
    return id && Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null;
  }

  private async groupWarehouse(groupId: Types.ObjectId, session?: ClientSession): Promise<Types.ObjectId | null> {
    return this.ledger ? this.ledger.warehouseOfGroup(groupId, session) : null;
  }

  /** Tồn 3 ngăn của vật tư tại kho; không có ledger = tổng trên danh mục. */
  private async poolsAt(m: PackagingMaterial, warehouseId: Types.ObjectId | null, session?: ClientSession): Promise<PoolCounts> {
    if (this.ledger && warehouseId) return this.ledger.counts(warehouseId, m.code, session);
    return { qty_new: m.qty_new, qty_reused: m.qty_reused, qty_internal: m.qty_internal };
  }

  private async takeFrom(
    session: ClientSession, m: PackagingMaterialDocument, warehouseId: Types.ObjectId | null, pool: StockPool, qty: number,
  ): Promise<boolean> {
    if (this.ledger && warehouseId) return this.ledger.take(session, warehouseId, m.code, pool, qty);
    const ok = await this.materialModel.updateOne({ _id: m._id, [pool]: { $gte: qty } }, { $inc: { [pool]: -qty } }, { session });
    return ok.modifiedCount === 1;
  }

  private async putInto(
    session: ClientSession, m: PackagingMaterialDocument, warehouseId: Types.ObjectId | null, pool: StockPool, qty: number,
  ): Promise<void> {
    if (this.ledger && warehouseId) return this.ledger.put(session, warehouseId, m.code, pool, qty);
    await this.materialModel.updateOne({ _id: m._id }, { $inc: { [pool]: qty } }, { session });
  }

  /** Danh mục kèm tồn tại 1 kho (qty_* thay bằng số của kho đó). */
  async listAt(warehouseId: string, includeInactive = false): Promise<PackagingMaterialDocument[]> {
    return this.applyStockAt(await this.list(includeInactive), warehouseId);
  }

  /** Danh mục kèm tồn tại kho của nhóm đơn (phiên đóng gói xem trước nguồn thùng). */
  async listForGroup(groupId: Types.ObjectId, includeInactive = false): Promise<PackagingMaterialDocument[]> {
    return this.overlay(await this.list(includeInactive), await this.groupWarehouse(groupId));
  }

  /** Thay qty_* của các vật tư bằng tồn tại 1 kho — chỉ trong bộ nhớ để trả về, KHÔNG lưu. */
  async applyStockAt<T extends PackagingMaterial>(docs: T[], warehouseId: string): Promise<T[]> {
    return this.overlay(docs, await this.pickWarehouse(warehouseId));
  }

  private async overlay<T extends PackagingMaterial>(docs: T[], wid: Types.ObjectId | null): Promise<T[]> {
    if (!this.ledger || !wid) return docs;
    const counts = await this.ledger.countsAt(wid, docs.map((m) => m.code));
    for (const d of docs) Object.assign(d, counts.get(d.code) ?? { qty_new: 0, qty_reused: 0, qty_internal: 0 });
    return docs;
  }

  /** Tồn 1 mã ở từng kho đang dùng (kho chưa có dòng = 0). */
  async stockByWarehouse(code: string): Promise<{ warehouseId: string; warehouseCode: string; warehouseName: string; counts: PoolCounts }[]> {
    await this.requireCatalog(code);
    const [warehouses, rows] = await Promise.all([
      this.connection.collection('warehouses')
        .find({ is_active: { $ne: false } }, { projection: { warehouse_code: 1, warehouse_name: 1 } })
        .sort({ warehouse_code: 1 })
        .toArray(),
      this.ledger ? this.ledger.byWarehouse(code) : Promise.resolve([]),
    ]);
    const byId = new Map(rows.map((r) => [String(r.warehouseId), r.counts]));
    return warehouses.map((w) => ({
      warehouseId: String(w._id), warehouseCode: String(w.warehouse_code), warehouseName: String(w.warehouse_name),
      counts: byId.get(String(w._id)) ?? { qty_new: 0, qty_reused: 0, qty_internal: 0 },
    }));
  }

  /** Vật tư hoặc túi zip có mã này; không có → 404. */
  private async requireCatalog(code: string): Promise<StockCatalog> {
    if (!this.ledger) {
      await this.get(code);
      return 'material';
    }
    const catalog = await this.ledger.catalogOf(code);
    if (!catalog) this.fail(E.NOT_FOUND, `Không tìm thấy vật liệu "${code}".`, HttpStatus.NOT_FOUND);
    return catalog;
  }

  /** Chuyển vật tư giữa 2 kho: 2 dòng sổ trong 1 transaction, tổng tồn không đổi. */
  async transfer(code: string, dto: TransferPackagingDto, actorId: string): Promise<{ from: PoolCounts; to: PoolCounts }> {
    const ledger = this.ledger;
    if (!ledger) throw new Error('PackagingStockLedger chưa được nạp.');
    const catalog = await this.requireCatalog(code);
    if (catalog === 'bag' && dto.pool !== 'qty_new') this.fail(E.INVALID_DEFINITION, `Túi zip "${code}" chỉ có ngăn mới.`, HttpStatus.BAD_REQUEST);
    const from = await ledger.resolveWarehouse(dto.from_warehouse_id);
    const to = await ledger.resolveWarehouse(dto.to_warehouse_id);
    if (from.equals(to)) this.fail(E.SAME_WAREHOUSE, 'Kho đi và kho đến phải khác nhau.', HttpStatus.BAD_REQUEST);
    const condition: MaterialCondition = dto.pool === 'qty_new' ? 'new' : dto.pool === 'qty_reused' ? 'reused' : 'internal';
    const note = dto.note?.trim() ? dto.note.trim() : null;
    return this.runTx(async (session) => {
      if (!(await ledger.take(session, from, code, dto.pool, dto.quantity, catalog))) {
        const left = (await ledger.counts(from, code, session))[dto.pool];
        this.fail(E.INSUFFICIENT_STOCK, `Kho đi chỉ còn ${String(left)} "${code}" ở ngăn này, cần ${String(dto.quantity)}.`, HttpStatus.CONFLICT);
      }
      await ledger.put(session, to, code, dto.pool, dto.quantity, catalog);
      const fromAfter = await ledger.counts(from, code, session);
      const toAfter = await ledger.counts(to, code, session);
      const at = new Date();
      await this.movementModel.create([
        {
          material_code: code, condition, type: 'transfer_out', delta: -dto.quantity, saving_vnd: 0, ref_type: 'warehouse', ref_id: to.toString(),
          note, actor_id: actorId, warehouse_id: from, balance_after: usableStock(fromAfter), created_at: at,
        },
        {
          material_code: code, condition, type: 'transfer_in', delta: dto.quantity, saving_vnd: 0, ref_type: 'warehouse', ref_id: from.toString(),
          note, actor_id: actorId, warehouse_id: to, balance_after: usableStock(toAfter), created_at: at,
        },
      ], { session, ordered: true });
      return { from: fromAfter, to: toAfter };
    });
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
