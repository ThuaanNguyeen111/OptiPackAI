import { PackagingStockAlertService } from '../packaging-materials/packaging-stock-alert.service';
import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import {
  PackagingMovement,
  PackagingMovementDocument,
} from '../packaging-materials/schemas/packaging-movement.schema';
import { PackagingBag, PackagingBagDocument } from './schemas/packaging-bag.schema';
import { CreatePackagingBagDto, StockInBagDto, UpdatePackagingBagDto } from './dto/packaging-bag.dto';
import { AppException } from '../../common/exceptions/app-exception';
import { PACKAGING_ERROR_CODES } from './packaging.errors';
import { ReceiptOcrService } from '../receipt-ocr/receipt-ocr.service';
import { materialIntakeFields, NOT_CHECKED, requireMaterialPhotos } from '../receipt-ocr/receipt-ocr.util';
import { PackagingStockLedger } from '../packaging-materials/packaging-stock.ledger';

/**
 * CRUD danh mục túi zip (21/09/2026). Ngừng dùng = xóa mềm (Rule #8);
 * hồ sơ SKU chỉ được chọn túi đang dùng.
 */
@Injectable()
export class PackagingBagService {
  constructor(
    @InjectModel(PackagingBag.name)
    private readonly bagModel: Model<PackagingBagDocument>,
    @InjectModel(PackagingMovement.name)
    private readonly movementModel: Model<PackagingMovementDocument>,
    // 08/11/2026 — cảnh báo tồn túi khi sửa ngưỡng. Tham số cuối + @Optional để spec cũ không vỡ.
    @Optional() private readonly stockAlerts?: PackagingStockAlertService,
    // 11/11/2026 — ảnh phiếu NCC + OCR đối chiếu khi nhập túi. @Optional để spec cũ không vỡ.
    @Optional() private readonly receiptOcr?: ReceiptOcrService,
    // AOFP-373 — tồn túi theo kho; `quantity_on_hand` là tổng mọi kho. @Optional: spec cũ dùng tổng.
    @Optional() private readonly ledger?: PackagingStockLedger,
  ) {}

  /** `warehouseId` (AOFP-373) = tồn tại kho đó (ghi đè quantity_on_hand trong bộ nhớ, không lưu); trống = tổng. */
  async list(activeOnly: boolean, warehouseId?: string): Promise<PackagingBagDocument[]> {
    const query = activeOnly ? { is_active: true } : {};
    const bags = await this.bagModel.find(query).sort({ code: 1 });
    if (!warehouseId || !this.ledger) return bags;
    const counts = await this.ledger.countsAt(await this.ledger.resolveWarehouse(warehouseId), bags.map((b) => b.code));
    for (const b of bags) b.quantity_on_hand = counts.get(b.code)?.qty_new ?? 0;
    return bags;
  }

  /** Tên túi theo mã (kể cả túi đã ngừng dùng) — dùng cho hướng dẫn đóng gói. */
  async namesByCode(codes: string[]): Promise<Map<string, string>> {
    if (codes.length === 0) return new Map();
    const bags = await this.bagModel.find({ code: { $in: codes } }).select('code name').lean();
    return new Map(bags.map((b) => [b.code, b.name]));
  }

  async assertActiveCode(code: string): Promise<void> {
    const exists = await this.bagModel.exists({ code, is_active: true });
    if (!exists) {
      throw new AppException(
        PACKAGING_ERROR_CODES.BAG_NOT_FOUND,
        `Không có túi zip "${code}" đang dùng trong danh mục.`,
        HttpStatus.NOT_FOUND,
        { code },
      );
    }
  }

  async create(dto: CreatePackagingBagDto): Promise<PackagingBagDocument> {
    try {
      return await this.bagModel.create({
        code: dto.code,
        name: dto.name,
        width_mm: dto.width_mm,
        length_mm: dto.length_mm,
        price_vnd: dto.price_vnd ?? null,
        ...(dto.reorder_level !== undefined && { reorder_level: dto.reorder_level }),
        is_sample: false,
        is_active: true,
      });
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
        throw new AppException(
          PACKAGING_ERROR_CODES.BAG_CODE_IN_USE,
          `Mã túi "${dto.code}" đã tồn tại — chọn mã khác.`,
          HttpStatus.CONFLICT,
          { code: dto.code },
        );
      }
      throw error;
    }
  }

  async update(id: string, dto: UpdatePackagingBagDto): Promise<PackagingBagDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(
        PACKAGING_ERROR_CODES.INVALID_BAG_ID,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { id },
      );
    }
    const measurementChanged = dto.width_mm !== undefined || dto.length_mm !== undefined;
    const previous = await this.bagModel.findById(id).select('reorder_level').lean<{ reorder_level: number } | null>();
    const updated = await this.bagModel.findByIdAndUpdate(
      id,
      {
        $set: {
          ...(dto.name !== undefined && { name: dto.name }),
          ...(dto.width_mm !== undefined && { width_mm: dto.width_mm }),
          ...(dto.length_mm !== undefined && { length_mm: dto.length_mm }),
          ...(dto.price_vnd !== undefined && { price_vnd: dto.price_vnd }),
          ...(dto.reorder_level !== undefined && { reorder_level: dto.reorder_level }),
          ...(dto.is_active !== undefined && { is_active: dto.is_active }),
          ...(measurementChanged && { is_sample: false }),
        },
      },
      { returnDocument: 'after', runValidators: true },
    );
    if (!updated) {
      throw new AppException(
        PACKAGING_ERROR_CODES.BAG_NOT_FOUND,
        `Không tìm thấy túi "${id}".`,
        HttpStatus.NOT_FOUND,
        { id },
      );
    }
    if (previous && dto.reorder_level !== undefined && dto.reorder_level !== previous.reorder_level) {
      await this.stockAlerts?.notifyIfWorse({
        kind: 'material', code: updated.code, name: updated.name,
        before: updated.quantity_on_hand, after: updated.quantity_on_hand,
        previousReorderLevel: previous.reorder_level, reorderLevel: updated.reorder_level, trigger: 'vừa sửa ngưỡng',
      });
    }
    return updated;
  }

  /** Nhập thêm túi: tăng tồn + 1 dòng sổ (loại purchase) trong cùng giao dịch. */
  async stockIn(id: string, dto: StockInBagDto, userId: string): Promise<PackagingBagDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(
        PACKAGING_ERROR_CODES.INVALID_BAG_ID,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { id },
      );
    }
    const photos = requireMaterialPhotos(dto.document_photo_urls);
    const current = await this.bagModel.findById(new Types.ObjectId(id)).select({ code: 1 }).lean();
    if (!current) {
      throw new AppException(PACKAGING_ERROR_CODES.BAG_NOT_FOUND, `Không tìm thấy túi "${id}".`, HttpStatus.NOT_FOUND, { id });
    }
    const intake = this.receiptOcr
      ? await this.receiptOcr.prepareMaterialIntake(current.code, dto.quantity, dto)
      : { fields: materialIntakeFields(photos, dto.supplier, NOT_CHECKED), mismatch: null };
    const warehouseId = this.ledger ? await this.ledger.resolveWarehouse(dto.warehouse_id) : null;
    const session = await this.bagModel.db.startSession();
    try {
      let updated = null as PackagingBagDocument | null;
      let balanceAfter = 0;
      await session.withTransaction(async () => {
        if (this.ledger && warehouseId) {
          await this.ledger.put(session, warehouseId, current.code, 'qty_new', dto.quantity, 'bag');
          updated = await this.bagModel.findById(id).session(session);
          balanceAfter = (await this.ledger.counts(warehouseId, current.code, session)).qty_new;
        } else {
          updated = await this.bagModel.findByIdAndUpdate(
            id,
            { $inc: { quantity_on_hand: dto.quantity } },
            { returnDocument: 'after', session },
          );
          balanceAfter = updated?.quantity_on_hand ?? 0;
        }
        if (!updated) return;
        await this.movementModel.create(
          [
            {
              material_code: updated.code,
              condition: 'new',
              type: 'purchase',
              delta: dto.quantity,
              saving_vnd: 0,
              ref_type: 'zip_bag',
              ref_id: null,
              note: dto.note?.trim() ? dto.note.trim() : null,
              actor_id: userId,
              warehouse_id: warehouseId,
              balance_after: balanceAfter,
              created_at: new Date(),
              ...intake.fields,
            },
          ],
          { session },
        );
      });
      if (!updated) {
        throw new AppException(
          PACKAGING_ERROR_CODES.BAG_NOT_FOUND,
          `Không tìm thấy túi "${id}".`,
          HttpStatus.NOT_FOUND,
          { id },
        );
      }
      if (intake.mismatch && this.receiptOcr) await this.receiptOcr.notifyMaterialMismatch(current.code, intake.mismatch);
      if (this.receiptOcr) await this.receiptOcr.afterMaterialIntake(current.code, intake.fields);
      return updated;
    } finally {
      await session.endSession();
    }
  }

  /**
   * Trừ túi cho các kiện vừa niêm phong (gọi TRONG transaction của niêm phong).
   * KHÔNG chặn khi thiếu — túi đã bọc trên món rồi; trừ được bao nhiêu trừ bấy
   * nhiêu, phần thiếu trả về để ghi `materials_shortfall` + báo Admin.
   */
  async consumeForParcels(
    session: ClientSession,
    needs: { code: string; quantity: number; parcelNo: number }[],
    ref: { groupId: Types.ObjectId; planId: Types.ObjectId },
    actorId: string,
  ): Promise<{
    consumed: { code: string; name: string; before: number; after: number; reorderLevel: number }[];
    shortfalls: { parcelNo: number; code: string; missing: number }[];
    /** Tiền túi của từng kiện theo giá trong danh mục lúc này (chưa có giá thì 0). */
    costs: { parcelNo: number; code: string; name: string; quantity: number; costVnd: number }[];
  }> {
    const consumed = new Map<string, { code: string; name: string; before: number; after: number; reorderLevel: number }>();
    const shortfalls: { parcelNo: number; code: string; missing: number }[] = [];
    const costs: { parcelNo: number; code: string; name: string; quantity: number; costVnd: number }[] = [];
    // AOFP-373 — trừ túi ở kho đang đóng gói nhóm này.
    const warehouseId = this.ledger && needs.some((n) => n.quantity > 0) ? await this.ledger.warehouseOfGroup(ref.groupId, session) : null;
    for (const need of needs) {
      if (need.quantity <= 0) continue;
      const bag = await this.bagModel.findOne({ code: need.code }).session(session);
      if (!bag) {
        shortfalls.push({ parcelNo: need.parcelNo, code: need.code, missing: need.quantity });
        continue;
      }
      costs.push({ parcelNo: need.parcelNo, code: bag.code, name: bag.name, quantity: need.quantity, costVnd: (bag.price_vnd ?? 0) * need.quantity });
      // lần đọc nào cũng thấy số đã trừ ở các dòng trước (cùng giao dịch)
      const onHand = this.ledger && warehouseId ? (await this.ledger.counts(warehouseId, bag.code, session)).qty_new : bag.quantity_on_hand;
      const take = Math.min(need.quantity, onHand);
      let taken = 0;
      if (take > 0) {
        if (this.ledger && warehouseId) {
          if (await this.ledger.take(session, warehouseId, bag.code, 'qty_new', take, 'bag')) taken = take;
        } else {
          const ok = await this.bagModel.updateOne(
            { _id: bag._id, quantity_on_hand: { $gte: take } },
            { $inc: { quantity_on_hand: -take } },
            { session },
          );
          if (ok.modifiedCount === 1) taken = take;
        }
      }
      if (taken > 0) {
        const before = consumed.get(bag.code)?.before ?? onHand;
        consumed.set(bag.code, {
          code: bag.code,
          name: bag.name,
          before,
          after: onHand - taken,
          reorderLevel: bag.reorder_level,
        });
        await this.movementModel.create(
          [
            {
              material_code: bag.code,
              condition: 'new',
              type: 'consume',
              delta: -taken,
              saving_vnd: 0,
              ref_type: 'order_group',
              ref_id: ref.groupId.toString(),
              note: null,
              actor_id: actorId,
              packing_plan_id: ref.planId,
              parcel_no: need.parcelNo,
              warehouse_id: warehouseId,
              balance_after: onHand - taken,
              created_at: new Date(),
            },
          ],
          { session },
        );
      }
      if (taken < need.quantity) shortfalls.push({ parcelNo: need.parcelNo, code: bag.code, missing: need.quantity - taken });
    }
    return { consumed: [...consumed.values()], shortfalls, costs };
  }
}
