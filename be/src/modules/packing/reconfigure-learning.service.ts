import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { UserRole } from '../../common/enums/user-role.enum';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { PackingGuideMemoryService, type BoxPreference, type OrderRule } from './packing-guide-memory.service';
import { PackingSettingsService } from './packing-settings.service';
import { productTypesKey } from './schemas/packing-guide-memory.schema';
import {
  ReconfigureProposal,
  reconfigureKey,
  type ReconfigureKind,
  type ReconfigureProposalDocument,
  type ReconfigureProposalStatus,
} from './schemas/reconfigure-proposal.schema';

/** Một thay đổi của lần cấu hình lại, đã viết theo mã loại sản phẩm. */
export interface LearnedChange {
  kind: ReconfigureKind;
  productTypes: string[];
  from: string;
  to: string;
}

export interface ReconfigureProposalView {
  id: string;
  typeKey: string;
  productTypes: string[];
  kind: ReconfigureKind;
  from: string;
  to: string;
  count: number;
  userCount: number;
  reverseCount: number;
  /** Có người sửa ngược lại: chưa thống nhất, không tự bật. */
  contested: boolean;
  status: ReconfigureProposalStatus;
  autoEnabled: boolean;
  enabledAt: Date | null;
  lastSeenAt: Date;
  lastReasonCode: string | null;
  lastGroupId: string | null;
  /** Chỉ `box` và `order` thành luật được. */
  canBecomeRule: boolean;
}

type Row = ReconfigureProposal & { _id: Types.ObjectId };

const RULE_KINDS: ReconfigureKind[] = ['box', 'order'];

function viewOf(r: Row): ReconfigureProposalView {
  return {
    id: String(r._id),
    typeKey: r.type_key,
    productTypes: r.product_types,
    kind: r.kind,
    from: r.from,
    to: r.to,
    count: r.count,
    userCount: r.users.length,
    reverseCount: r.reverse_count,
    contested: r.reverse_count > 0,
    status: r.status,
    autoEnabled: r.auto_enabled,
    enabledAt: r.enabled_at,
    lastSeenAt: r.last_seen_at,
    lastReasonCode: r.last_reason_code,
    lastGroupId: r.last_group_id ? String(r.last_group_id) : null,
    canBecomeRule: RULE_KINDS.includes(r.kind),
  };
}

/**
 * AOFP-772 — học từ các lần CẤU HÌNH LẠI kế hoạch. Nhân viên chỉ làm một việc (lưu cấu hình), hệ thống tự gom:
 * cách sửa giống hệt nhau cộng vào một đề xuất; đủ ngưỡng thì tự thành luật; luật bị sửa ngược nhiều thì tự tắt.
 * Admin chỉ còn xử lý ca chưa thống nhất hoặc chưa đủ ngưỡng. Ngưỡng lấy từ `packing_settings`.
 */
@Injectable()
export class ReconfigureLearningService {
  private readonly logger = new Logger(ReconfigureLearningService.name);

  constructor(
    @InjectModel(ReconfigureProposal.name) private readonly proposalModel: Model<ReconfigureProposalDocument>,
    private readonly settings: PackingSettingsService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly guideMemory?: PackingGuideMemoryService,
  ) {}

  /**
   * Ghi các thay đổi của một lần cấu hình lại. Trả trạng thái của từng cách sửa để báo cho người vừa lưu
   * ("đã có 12 lần sửa giống bạn" / "đã thành luật"). Lỗi ở đây không được làm hỏng việc lưu kế hoạch — nơi gọi bắt lỗi.
   */
  async record(changes: readonly LearnedChange[], ctx: { userId: string; groupId: string; reasonCode: string }): Promise<ReconfigureProposalView[]> {
    const limits = await this.settings.get();
    const user = new Types.ObjectId(ctx.userId);
    const now = new Date();
    const views: ReconfigureProposalView[] = [];
    for (const change of changes) {
      const typeKey = productTypesKey(change.productTypes);
      if (typeKey === '' || (RULE_KINDS.includes(change.kind) && change.from === change.to)) continue;
      const key = reconfigureKey(typeKey, change.kind, change.from, change.to);
      const reverseKey = reconfigureKey(typeKey, change.kind, change.to, change.from);
      // Cộng đếm bằng $inc + upsert trên khoá unique: hai người lưu cùng lúc vẫn ra 1 đề xuất, đếm đúng.
      let row = await this.upsert(key, {
        $inc: { count: 1 },
        $addToSet: { users: user },
        $set: { last_seen_at: now, last_reason_code: ctx.reasonCode, last_group_id: new Types.ObjectId(ctx.groupId) },
        $setOnInsert: { type_key: typeKey, product_types: [...new Set(change.productTypes)].sort(), kind: change.kind, from: change.from, to: change.to },
      });
      // Cách sửa ngược lại (to → from) đang có: bên kia bị đánh dấu chưa thống nhất, và ngược lại.
      const reverse = await this.proposalModel.findOneAndUpdate(
        { key: reverseKey },
        { $inc: { reverse_count: 1 }, $addToSet: { reverse_users: user } },
        { returnDocument: 'after' },
      );
      if (reverse) {
        if (reverse.status === 'active' && reverse.reverse_count >= limits.autoRuleReverseToDisable && reverse.reverse_users.length >= 2) {
          await this.disableContested(reverse);
        }
        if (row.reverse_count < reverse.count) {
          row = (await this.proposalModel.findOneAndUpdate({ _id: row._id }, { $max: { reverse_count: reverse.count } }, { returnDocument: 'after' })) ?? row;
        }
      }
      await this.disableReviewedRule(change, row, limits.autoRuleReverseToDisable);
      if (
        row.status === 'pending' &&
        RULE_KINDS.includes(row.kind) &&
        row.count >= limits.autoRuleMinCount &&
        row.users.length >= limits.autoRuleMinUsers &&
        row.reverse_count === 0
      ) {
        row = (await this.activate(row._id, { auto: true })) ?? row;
      }
      views.push(viewOf(row));
    }
    return views;
  }

  private async upsert(key: string, update: Record<string, unknown>): Promise<ReconfigureProposalDocument> {
    try {
      return await this.proposalModel.findOneAndUpdate({ key }, update, { upsert: true, returnDocument: 'after' }).orFail();
    } catch (error: unknown) {
      // Hai upsert cùng khoá chạy đồng thời: một bên trúng unique index → document đã có, chạy lại là cộng đếm.
      if (typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000) {
        return this.proposalModel.findOneAndUpdate({ key }, update, { upsert: true, returnDocument: 'after' }).orFail();
      }
      throw error;
    }
  }

  /** Bật luật: đếm sửa ngược về 0 để theo dõi từ lúc luật có hiệu lực. Chỉ đổi khi đang `pending` (tránh hai nơi bật chồng). */
  private async activate(id: Types.ObjectId, by: { auto: true } | { adminId: string }): Promise<ReconfigureProposalDocument | null> {
    const auto = 'auto' in by;
    const row = await this.proposalModel.findOneAndUpdate(
      { _id: id, status: 'pending', kind: { $in: RULE_KINDS } },
      {
        $set: {
          status: 'active',
          auto_enabled: auto,
          enabled_at: new Date(),
          reverse_count: 0,
          reverse_users: [],
          decided_by: auto ? null : new Types.ObjectId(by.adminId),
          decided_at: auto ? null : new Date(),
        },
      },
      { returnDocument: 'after' },
    );
    if (row && auto) {
      await this.tellAdmins(
        'Một cách sửa kế hoạch đã tự thành luật',
        `${describe(row)} — ${String(row.count)} lần từ ${String(row.users.length)} người, không ai sửa ngược. Tắt được ở Cài đặt đóng gói & AI.`,
      );
    }
    return row;
  }

  /** Luật đang bật bị sửa ngược đủ ngưỡng: tự tắt, về danh sách chờ với nhãn chưa thống nhất, báo Admin. */
  private async disableContested(row: ReconfigureProposalDocument): Promise<void> {
    const res = await this.proposalModel.updateOne({ _id: row._id, status: 'active' }, { $set: { status: 'pending', auto_enabled: false, enabled_at: null } });
    if (res.matchedCount === 0) return;
    await this.tellAdmins(
      'Một luật đóng gói đã tự tắt vì bị sửa ngược',
      `${describe(row)} — bị sửa ngược ${String(row.reverse_count)} lần từ ${String(row.reverse_users.length)} người. Luật đã tắt, chờ bạn quyết.`,
    );
  }

  /**
   * Quyết định 22 — luật do Admin duyệt từ GÓP Ý (ưu tiên thùng, thứ tự đặt) cũng tự tắt khi nhân viên liên tục
   * cấu hình lại ra khỏi nó: cách sửa này xuất phát đúng từ kết quả của luật và đã đủ số lần, đủ số người.
   * shortcut: đếm theo từng đích sửa và tính cả lần sửa trước khi luật được duyệt; cần đếm riêng từ lúc bật thì thêm bộ đếm vào bản ghi góp ý.
   */
  private async disableReviewedRule(change: LearnedChange, row: Row, reverseToDisable: number): Promise<void> {
    if (!this.guideMemory || !RULE_KINDS.includes(change.kind) || row.count < reverseToDisable || row.users.length < 2) return;
    const rule =
      change.kind === 'box' ? await this.guideMemory.boxPreferenceFor(change.productTypes) : await this.guideMemory.orderRuleFor(change.productTypes);
    if (!rule) return;
    const result = 'boxCode' in rule ? rule.boxCode : rule.typeOrder.join('>');
    if (result !== change.from || !(await this.guideMemory.setRuleActive(rule.feedbackId, false))) return;
    await this.tellAdmins(
      'Một luật đóng gói đã tự tắt vì bị sửa ngược',
      `${describe(row)} — nhân viên đã sửa ra khỏi luật bạn duyệt ${String(row.count)} lần từ ${String(row.users.length)} người. Luật đã tắt; bật lại ở mục Góp ý hướng dẫn.`,
    );
  }

  private async tellAdmins(title: string, message: string): Promise<void> {
    try {
      await this.notifications?.notify({ type: NotificationType.PACKING_PROPOSAL_REVIEWED, severity: 'info', title, message, recipientRole: UserRole.ADMIN });
    } catch (error: unknown) {
      this.logger.warn(`Không báo được Admin: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Luật ưu tiên thùng đang bật, mới bật nhất, cho đúng tập loại sản phẩm này. */
  async boxRuleFor(productTypes: string[]): Promise<BoxPreference | null> {
    const row = await this.activeRule(productTypes, 'box');
    return row ? { feedbackId: String(row._id), boxCode: row.to, productTypes: row.product_types } : null;
  }

  /** Luật thứ tự đặt món đang bật cho đúng tập loại sản phẩm này. */
  async orderRuleFor(productTypes: string[]): Promise<OrderRule | null> {
    const row = await this.activeRule(productTypes, 'order');
    return row ? { feedbackId: String(row._id), typeOrder: row.to.split('>').filter(Boolean) } : null;
  }

  private async activeRule(productTypes: string[], kind: ReconfigureKind): Promise<Row | null> {
    const typeKey = productTypesKey(productTypes);
    if (typeKey === '') return null;
    return this.proposalModel.findOne({ type_key: typeKey, kind, status: 'active' }).sort({ enabled_at: -1 }).lean();
  }

  /**
   * Danh sách cho Admin. `pending`: ca chưa thống nhất hoặc chưa đủ ngưỡng, nhiều lần nhất trước; đề xuất chỉ có
   * 1 lần mà quá hạn không lặp lại thì không hiện (bản ghi vẫn giữ). `rules`: các luật đang bật.
   */
  async list(view: 'pending' | 'rules', limit = 100): Promise<ReconfigureProposalView[]> {
    if (view === 'rules') {
      return (await this.proposalModel.find({ status: 'active' }).sort({ enabled_at: -1 }).limit(limit).lean()).map(viewOf);
    }
    const { proposalExpireDays } = await this.settings.get();
    const cutoff = new Date(Date.now() - proposalExpireDays * 24 * 60 * 60 * 1000);
    const rows = await this.proposalModel
      .find({ status: 'pending', $or: [{ count: { $gt: 1 } }, { last_seen_at: { $gte: cutoff } }] })
      .sort({ count: -1, last_seen_at: -1 })
      .limit(limit)
      .lean();
    return rows.map(viewOf);
  }

  /** Admin duyệt (thành luật), bỏ, hoặc tắt một luật đang bật (về danh sách chờ). */
  async decide(id: string, action: 'approve' | 'reject' | 'disable', adminId: string): Promise<'ok' | 'missing' | 'not_allowed'> {
    if (!Types.ObjectId.isValid(id)) return 'missing';
    const _id = new Types.ObjectId(id);
    if (action === 'approve') {
      if (await this.activate(_id, { adminId })) return 'ok';
      return (await this.proposalModel.exists({ _id })) ? 'not_allowed' : 'missing';
    }
    const res = await this.proposalModel.updateOne(
      { _id, status: action === 'disable' ? 'active' : 'pending' },
      { $set: { status: action === 'disable' ? 'pending' : 'rejected', auto_enabled: false, enabled_at: null, decided_by: new Types.ObjectId(adminId), decided_at: new Date() } },
    );
    if (res.matchedCount > 0) return 'ok';
    return (await this.proposalModel.exists({ _id })) ? 'not_allowed' : 'missing';
  }
}

function describe(row: Pick<ReconfigureProposal, 'kind' | 'from' | 'to' | 'type_key'>): string {
  const what = row.kind === 'box' ? `đổi thùng ${row.from} → ${row.to}` : `thứ tự đặt ${row.to.replace(/>/g, ' → ')}`;
  return `Kiện gồm ${row.type_key.replace(/\+/g, ' + ')}: ${what}`;
}
