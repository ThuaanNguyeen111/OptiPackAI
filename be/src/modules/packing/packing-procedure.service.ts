import { randomBytes } from 'node:crypto';
import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { User, UserDocument } from '../users/schemas/user.schema';
import { Warehouse, WarehouseDocument } from '../warehouse/schemas/warehouse.schema';
import { PACKING_ERROR_CODES } from './packing.errors';
import { PackingProcedure, PackingProcedureDocument } from './schemas/packing-procedure.schema';
import {
  DEFAULT_PROCEDURES,
  PLACEMENTS_CODE,
  checkProcedure,
  isLockedStep,
  type ProcedureKind,
  type ProcedureReason,
  type ProcedureStep,
} from './utils/procedure.util';

export interface ProcedureStepView extends ProcedureStep {
  /** placements = khối bước đặt món của bộ giải; builtin = bước có sẵn; custom = bước kho tự thêm. */
  type: 'placements' | 'builtin' | 'custom';
  /** true = bước có cổng chặn ở BE: sửa câu được, không xoá được. */
  locked: boolean;
}

export interface ProcedureView {
  kind: ProcedureKind;
  /** Kho đang xem; null = quy trình dùng chung. */
  warehouseId: string | null;
  /** true = kho này chưa có quy trình riêng, các bước đang lấy từ bản dùng chung (hoặc mặc định). */
  inherited: boolean;
  /** Version của CHÍNH phạm vi đang xem (kho, hoặc dùng chung). 0 = chưa ai lưu cho phạm vi này. */
  version: number;
  steps: ProcedureStepView[];
  updatedByName: string | null;
  updatedAt: Date | null;
}

export interface ProcedureHistoryEntry extends ProcedureView {
  reason: ProcedureReason;
  note: string | null;
  revertedFrom: number | null;
  active: boolean;
}

export interface SaveProcedureInput {
  expectedVersion: number;
  steps: readonly { code?: string | null; text?: string | null; tip?: string | null }[];
  reason: ProcedureReason;
  note?: string | null;
}

function viewOfStep(s: ProcedureStep): ProcedureStepView {
  const type = s.code === PLACEMENTS_CODE ? 'placements' : s.code.startsWith('custom_') ? 'custom' : 'builtin';
  return { code: s.code, text: s.text, tip: s.tip, type, locked: isLockedStep(s.code) };
}

type ProcedureRow = Pick<PackingProcedure, 'kind' | 'version' | 'steps' | 'updated_by_name' | 'created_at'>;

function viewOf(kind: ProcedureKind, doc: ProcedureRow | null, warehouseId: string | null = null): ProcedureView {
  if (!doc) return { kind, warehouseId, inherited: warehouseId !== null, version: 0, steps: DEFAULT_PROCEDURES[kind].map(viewOfStep), updatedByName: null, updatedAt: null };
  return {
    kind,
    warehouseId,
    inherited: false,
    version: doc.version,
    steps: doc.steps.map((s) => viewOfStep({ code: s.code, text: s.text, tip: s.tip })),
    updatedByName: doc.updated_by_name,
    updatedAt: doc.created_at ?? null,
  };
}

/** AOFP-772 — quy trình mẫu (bước thao tác) của Thùng / Túi niêm phong: đọc, sửa thẳng, lịch sử, hoàn tác. */
@Injectable()
export class PackingProcedureService {
  constructor(
    @InjectModel(PackingProcedure.name) private readonly procedureModel: Model<PackingProcedureDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectConnection() private readonly connection: Connection,
    @Optional() @InjectModel(Warehouse.name) private readonly warehouseModel?: Model<WarehouseDocument>,
  ) {}

  private scope(warehouseId: string | null): Types.ObjectId | null {
    return warehouseId ? new Types.ObjectId(warehouseId) : null;
  }

  private own(kind: ProcedureKind, warehouseId: string | null): Promise<ProcedureRow | null> {
    return this.procedureModel.findOne({ warehouse_id: this.scope(warehouseId), kind, is_active: true }).sort({ version: -1 }).lean();
  }

  /**
   * Quy trình đang dùng của một kho (null = bản dùng chung). Kho chưa có bản riêng thì trả các bước của bản dùng chung
   * với `inherited: true`, `version: 0` — lưu lần đầu sẽ tạo bản riêng cho kho đó.
   */
  async get(kind: ProcedureKind, warehouseId: string | null = null): Promise<ProcedureView> {
    const own = await this.own(kind, warehouseId);
    if (own || warehouseId === null) return viewOf(kind, own, warehouseId);
    const shared = await this.own(kind, null);
    return { ...viewOf(kind, shared, warehouseId), inherited: true, version: 0, updatedByName: null, updatedAt: null };
  }

  async getAll(warehouseId: string | null = null): Promise<Record<ProcedureKind, ProcedureView>> {
    const [carton, mailer] = await Promise.all([this.get('carton', warehouseId), this.get('mailer', warehouseId)]);
    return { carton, mailer };
  }

  /** Kho đang hoạt động, để chọn sửa quy trình của kho nào (Nhân viên đóng gói không gọi được API kho). */
  async warehouses(): Promise<{ id: string; code: string; name: string }[]> {
    if (!this.warehouseModel) return [];
    const rows = await this.warehouseModel.find({ is_active: true }).select('warehouse_code warehouse_name').sort({ warehouse_code: 1 }).lean();
    return rows.map((w) => ({ id: String(w._id), code: w.warehouse_code, name: w.warehouse_name }));
  }

  /** Các bước chụp vào hướng dẫn của kiện lúc viết: kiện đang đóng giữ nguyên dù quy trình bị sửa sau đó. */
  async snapshot(kind: ProcedureKind, warehouseId: string | null = null): Promise<ProcedureStep[]> {
    return (await this.get(kind, warehouseId)).steps.map((s) => ({ code: s.code, text: s.text, tip: s.tip }));
  }

  /** Sửa thẳng, áp cho kiện sau. Bản đã bị người khác lưu trước → 409 kèm tên và giờ sửa. */
  async save(kind: ProcedureKind, input: SaveProcedureInput, userId: string, revertedFrom: number | null = null, warehouseId: string | null = null): Promise<ProcedureView> {
    const note = input.note?.trim() ?? '';
    if (input.reason === 'other' && note === '') {
      throw new AppException(PACKING_ERROR_CODES.NOTE_REQUIRED, 'Lý do "Khác" phải ghi rõ.', HttpStatus.BAD_REQUEST);
    }
    const checked = checkProcedure(kind, input.steps, () => `custom_${randomBytes(6).toString('hex')}`);
    if (!checked.ok) throw new AppException(PACKING_ERROR_CODES.PROCEDURE_INVALID, checked.message, HttpStatus.BAD_REQUEST);

    const current = await this.get(kind, warehouseId);
    if (input.expectedVersion !== current.version) throw this.conflict(current);
    const user = await this.userModel.findById(userId).select('name').lean();
    const version = current.version + 1;
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        await this.procedureModel.create(
          [
            {
              warehouse_id: this.scope(warehouseId),
              kind,
              version,
              steps: checked.steps,
              reason: input.reason,
              note: note === '' ? null : note,
              reverted_from: revertedFrom,
              updated_by: new Types.ObjectId(userId),
              updated_by_name: user?.name ?? 'Không rõ',
              is_active: true,
            },
          ],
          { session },
        );
        await this.procedureModel.updateMany({ warehouse_id: this.scope(warehouseId), kind, version: { $ne: version }, is_active: true }, { $set: { is_active: false } }, { session });
      });
    } catch (error: unknown) {
      // Hai người cùng lưu: unique (kind, version) chặn người sau.
      if (typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000) throw this.conflict(await this.get(kind, warehouseId));
      throw error;
    } finally {
      await session.endSession();
    }
    return this.get(kind, warehouseId);
  }

  async history(kind: ProcedureKind, warehouseId: string | null = null, limit = 30): Promise<ProcedureHistoryEntry[]> {
    const docs = await this.procedureModel.find({ warehouse_id: this.scope(warehouseId), kind }).sort({ version: -1 }).limit(limit).lean();
    return docs.map((d) => ({ ...viewOf(kind, d, warehouseId), reason: d.reason, note: d.note, revertedFrom: d.reverted_from, active: d.is_active }));
  }

  /** Hoàn tác = lưu lại các bước của một bản cũ thành phiên bản MỚI (lịch sử không bị sửa). `toVersion` 0 = quy trình mặc định. */
  async revert(kind: ProcedureKind, toVersion: number, expectedVersion: number, userId: string, warehouseId: string | null = null): Promise<ProcedureView> {
    const target = toVersion === 0 ? null : await this.procedureModel.findOne({ warehouse_id: this.scope(warehouseId), kind, version: toVersion }).lean();
    if (toVersion !== 0 && !target) {
      throw new AppException(PACKING_ERROR_CODES.PROCEDURE_INVALID, `Không có bản ${String(toVersion)} của quy trình này.`, HttpStatus.NOT_FOUND);
    }
    // Bản 0 của một kho = quy trình dùng chung đang có; bản 0 của phần dùng chung = mặc định trong code.
    const base = warehouseId === null ? DEFAULT_PROCEDURES[kind] : await this.snapshot(kind, null);
    const steps = target ? target.steps.map((s) => ({ code: s.code, text: s.text, tip: s.tip })) : base;
    const note = toVersion !== 0 ? `Hoàn tác về bản ${String(toVersion)}` : warehouseId === null ? 'Hoàn tác về quy trình mặc định' : 'Hoàn tác về quy trình dùng chung';
    return this.save(kind, { expectedVersion, steps, reason: 'other', note }, userId, toVersion, warehouseId);
  }

  private conflict(current: ProcedureView): AppException {
    const at = current.updatedAt
      ? ` lúc ${current.updatedAt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })}`
      : '';
    return new AppException(
      PACKING_ERROR_CODES.PROCEDURE_CONFLICT,
      `Quy trình vừa được ${current.updatedByName ?? 'người khác'} sửa${at}. Đã tải bản mới để bạn sửa tiếp.`,
      HttpStatus.CONFLICT,
      { procedure: current },
    );
  }
}
