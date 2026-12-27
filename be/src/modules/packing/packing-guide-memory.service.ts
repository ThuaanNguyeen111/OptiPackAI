import { Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MAX_GUIDE_EXAMPLES, type GuideExample, type GuideTrace } from '../packaging/packing-guide-ai.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import {
  PackingGuideExample,
  PackingGuideFeedback,
  PackingGuideLog,
  productTypesKey,
  type FeedbackDecision,
  type GuideFeedbackTopic,
  type PackingGuideExampleDocument,
  type PackingGuideFeedbackDocument,
  type PackingGuideLogDocument,
} from './schemas/packing-guide-memory.schema';

/** Kiện mẫu dài hơn chừng này bước thì không làm ví dụ (prompt quá dài). */
export const MAX_EXAMPLE_STEPS = 8;
/** Số ví dụ gần nhất đem ra chọn (đọc có giới hạn, chọn trong RAM). */
const EXAMPLE_POOL = 30;

export interface PickedExample {
  /** `plan_id:parcel_no` của kiện mẫu — ghi vào nhật ký để truy ngược. */
  ref: string;
  example: GuideExample;
}

export interface GuideLogEntry {
  planId: Types.ObjectId;
  groupId: Types.ObjectId;
  parcelNo: number;
  source: 'ai' | 'template';
  model: string | null;
  fallbackReason: string | null;
  trace: GuideTrace;
  exampleRefs: string[];
}

export interface GuideLogView {
  source: 'ai' | 'template';
  model: string | null;
  fallback_reason: string | null;
  system_prompt: string;
  user_payload: string;
  raw_response: string | null;
  examples_used: number;
  example_refs: string[];
  latency_ms: number;
  created_at: Date | null;
}

export interface GuideFeedbackView {
  id: string;
  planId: string;
  orderGroupId: string;
  parcelNo: number;
  topic: GuideFeedbackTopic;
  comment: string;
  guideSource: 'ai' | 'template' | null;
  aiModel: string | null;
  guideSummary: string;
  stepCount: number;
  boxCode: string | null;
  steps: { step: number; instruction: string; tip: string | null }[];
  submittedByEmail: string;
  createdAt: Date | null;
  reviewedAt: Date | null;
  /** AOFP-490 */
  productTypes: string[];
  suggestedBoxCode: string | null;
  decision: FeedbackDecision | null;
  aiNote: string | null;
  ruleActive: boolean;
  /** AOFP-772 */
  typeKey: string;
  stepNo: number | null;
  stepEdits: StepEdit[];
  orderItemKeys: string[];
  orderTypes: string[];
  reasonCode: string | null;
  approvedSteps: number[];
  orderApproved: boolean;
  /** Lý do Admin từ chối. */
  decisionNote: string | null;
  supportCount: number;
  /** Người đang xem đã "+1" chưa (chỉ có ở danh sách của nhân viên). */
  supportedByMe: boolean;
}

/** AOFP-772 — câu của một bước đặt món trước và sau khi nhân viên sửa. */
export interface StepEdit {
  step: number;
  sku: string;
  before: { instruction: string; tip: string | null };
  after: { instruction: string; tip: string | null };
}

/** AOFP-772 — luật thứ tự đặt món lấy từ đề xuất đã duyệt (hoặc tự bật). */
export interface OrderRule {
  feedbackId: string;
  /** Mã loại sản phẩm theo thứ tự đặt. */
  typeOrder: string[];
}

export interface DecideFeedbackInput {
  decision: FeedbackDecision;
  /** Duyệt: lưu ý cho AI (góp ý chữ tự do). Từ chối: lý do. */
  note?: string | null;
  /** `step_edit`: các bước có câu được duyệt; bỏ trống = duyệt mọi câu đã sửa. */
  approveSteps?: number[];
  /** `step_edit`: có duyệt thứ tự mới không; bỏ trống = duyệt nếu đề xuất có đổi thứ tự. */
  approveOrder?: boolean;
  /** `step_edit`: Admin sửa lại câu trước khi duyệt. */
  editedSteps?: { step: number; instruction: string; tip?: string | null }[];
}

export type DecideFeedbackResult = 'ok' | 'missing' | 'decided' | 'reason_required' | 'nothing_approved';

/** AOFP-490 — luật ưu tiên thùng lấy từ góp ý chọn thùng đã duyệt. */
export interface BoxPreference {
  feedbackId: string;
  boxCode: string;
  productTypes: string[];
}

/** Số lưu ý đã duyệt tối đa đưa vào 1 prompt — giữ prompt ngắn. */
export const MAX_GUIDE_NOTES = 3;
/** Lưu ý quá dài thì cắt — Admin sửa lại được lúc duyệt. */
export const MAX_NOTE_LENGTH = 300;

function parseArray<T>(raw: string | null | undefined): T[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

const parseSteps = (raw: string): GuideFeedbackView['steps'] => parseArray(raw);

type FeedbackRow = PackingGuideFeedback & { _id: Types.ObjectId };

function viewOf(r: FeedbackRow, viewerId?: string): GuideFeedbackView {
  const supporters = r.supporters ?? [];
  return {
    id: String(r._id),
    planId: String(r.plan_id),
    orderGroupId: String(r.order_group_id),
    parcelNo: r.parcel_no,
    topic: r.topic,
    comment: r.comment,
    guideSource: r.guide_source,
    aiModel: r.ai_model,
    guideSummary: r.guide_summary,
    stepCount: r.step_count,
    boxCode: r.box_code,
    steps: parseSteps(r.steps_snapshot),
    submittedByEmail: r.submitted_by_email,
    createdAt: r.created_at ?? null,
    reviewedAt: r.reviewed_at ?? null,
    productTypes: r.product_types ?? [],
    suggestedBoxCode: r.suggested_box_code ?? null,
    decision: r.decision ?? null,
    aiNote: r.ai_note ?? null,
    ruleActive: r.rule_active ?? false,
    typeKey: r.type_key ?? '',
    stepNo: r.step_no ?? null,
    stepEdits: parseArray<StepEdit>(r.step_edits),
    orderItemKeys: r.order_item_keys ?? [],
    orderTypes: r.order_types ?? [],
    reasonCode: r.reason_code ?? null,
    approvedSteps: r.approved_steps ?? [],
    orderApproved: r.order_approved ?? false,
    decisionNote: r.decision_note ?? null,
    supportCount: supporters.length,
    supportedByMe: viewerId !== undefined && supporters.some((id) => String(id) === viewerId),
  };
}

const refOf = (planId: Types.ObjectId, parcelNo: number): string => `${planId.toString()}:${String(parcelNo)}`;

/**
 * Nhật ký dữ liệu đã gửi cho AI + bộ ví dụ mẫu được nhân viên chấm tốt
 * (05/11/2026, xem schemas/packing-guide-memory.schema.ts).
 */
@Injectable()
export class PackingGuideMemoryService {
  constructor(
    @InjectModel(PackingGuideLog.name) private readonly logModel: Model<PackingGuideLogDocument>,
    @InjectModel(PackingGuideExample.name) private readonly exampleModel: Model<PackingGuideExampleDocument>,
    @Optional() @InjectModel(PackingGuideFeedback.name) private readonly feedbackModel?: Model<PackingGuideFeedbackDocument>,
    // AOFP-772 — báo kết quả duyệt cho người gửi (thiếu = không báo).
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  /** AOFP-489 — lưu 1 góp ý (chỉ thêm). */
  async addFeedback(input: {
    planId: Types.ObjectId;
    groupId: Types.ObjectId;
    parcelNo: number;
    topic: GuideFeedbackTopic;
    comment: string;
    guideSource: 'ai' | 'template' | null;
    aiModel: string | null;
    summary: string;
    steps: { step: number; instruction: string; tip: string | null }[];
    boxCode: string | null;
    userId: string;
    email: string;
    productTypes: string[];
    suggestedBoxCode: string | null;
    /** AOFP-772 — góp ý cho đúng một bước đặt món. */
    stepNo?: number | null;
  }): Promise<void> {
    await this.feedbackModel?.create({
      plan_id: input.planId,
      order_group_id: input.groupId,
      parcel_no: input.parcelNo,
      topic: input.topic,
      comment: input.comment,
      guide_source: input.guideSource,
      ai_model: input.aiModel,
      guide_summary: input.summary,
      step_count: input.steps.length,
      box_code: input.boxCode,
      steps_snapshot: JSON.stringify(input.steps),
      submitted_by: new Types.ObjectId(input.userId),
      submitted_by_email: input.email,
      product_types: [...new Set(input.productTypes)],
      type_key: productTypesKey(input.productTypes),
      suggested_box_code: input.suggestedBoxCode,
      step_no: input.stepNo ?? null,
    });
  }

  /** AOFP-772 — lưu 1 đề xuất sửa bước đặt món (câu chữ và / hoặc thứ tự). Chờ Admin duyệt thì AI mới học. */
  async addStepProposal(input: {
    planId: Types.ObjectId;
    groupId: Types.ObjectId;
    parcelNo: number;
    comment: string;
    reasonCode: string;
    guideSource: 'ai' | 'template';
    aiModel: string | null;
    summary: string;
    steps: { step: number; instruction: string; tip: string | null }[];
    boxCode: string;
    userId: string;
    email: string;
    productTypes: string[];
    stepEdits: StepEdit[];
    orderItemKeys: string[];
    orderTypes: string[];
    factsPayload: string | null;
  }): Promise<void> {
    await this.feedbackModel?.create({
      plan_id: input.planId,
      order_group_id: input.groupId,
      parcel_no: input.parcelNo,
      topic: 'step_edit',
      comment: input.comment,
      reason_code: input.reasonCode,
      guide_source: input.guideSource,
      ai_model: input.aiModel,
      guide_summary: input.summary,
      step_count: input.steps.length,
      box_code: input.boxCode,
      steps_snapshot: JSON.stringify(input.steps),
      submitted_by: new Types.ObjectId(input.userId),
      submitted_by_email: input.email,
      product_types: [...new Set(input.productTypes)],
      type_key: productTypesKey(input.productTypes),
      step_edits: JSON.stringify(input.stepEdits),
      order_item_keys: input.orderItemKeys,
      order_types: input.orderTypes,
      facts_payload: input.factsPayload,
    });
  }

  /** AOFP-489 — danh sách góp ý mới nhất trước; `unreviewed` chỉ lấy cái chưa đánh dấu đã xem. */
  async listFeedback(opts: { unreviewed: boolean; limit: number }): Promise<{ items: GuideFeedbackView[]; unreviewed: number }> {
    if (!this.feedbackModel) return { items: [], unreviewed: 0 };
    const filter = opts.unreviewed ? { reviewed_at: null } : {};
    const [rows, unreviewed] = await Promise.all([
      this.feedbackModel.find(filter).sort({ created_at: -1 }).limit(opts.limit).lean(),
      this.feedbackModel.countDocuments({ reviewed_at: null }),
    ]);
    // AOFP-772 — nhiều người "+1" nhất lên đầu để Admin thấy việc nào lặp lại nhiều; còn lại mới nhất trước.
    const items = rows.map((r) => viewOf(r)).sort((a, b) => b.supportCount - a.supportCount);
    return { unreviewed, items };
  }

  /**
   * AOFP-490 — Admin duyệt / từ chối 1 góp ý chưa quyết định. Duyệt góp ý chọn thùng thì bật luật ưu tiên;
   * duyệt chủ đề chữ tự do thì `note` (mặc định = nội dung góp ý) thành lưu ý cho AI viết hướng dẫn.
   * AOFP-772 — đề xuất bước đặt món (`step_edit`) duyệt được TỪNG PHẦN: câu của từng bước (thành ví dụ mẫu cho AI)
   * và thứ tự (thành luật thứ tự theo tập loại sản phẩm). Từ chối `step_edit` phải ghi lý do. Người gửi được báo kết quả.
   * 'decided' = đã quyết định rồi (không đổi lại, tránh hai Admin bấm chồng).
   */
  async decideFeedback(id: string, input: DecideFeedbackInput, userId: string): Promise<DecideFeedbackResult> {
    if (!this.feedbackModel || !Types.ObjectId.isValid(id)) return 'missing';
    const _id = new Types.ObjectId(id);
    const row = await this.feedbackModel.findById(_id).lean();
    if (!row) return 'missing';
    if (row.decision) return 'decided';
    const approved = input.decision === 'approved';
    const proposal = row.topic === 'step_edit';
    const edited = input.note?.trim() ?? '';
    if (proposal && !approved && edited === '') return 'reason_required';

    const set: Record<string, unknown> = { decision: input.decision, reviewed_at: new Date(), reviewed_by: new Types.ObjectId(userId) };
    let example: Parameters<PackingGuideMemoryService['saveExample']>[0] | null = null;
    if (proposal) {
      const edits = parseArray<StepEdit>(row.step_edits);
      const hasOrder = (row.order_item_keys ?? []).length > 0;
      const steps = approved ? (input.approveSteps ?? edits.map((e) => e.step)).filter((n) => edits.some((e) => e.step === n)) : [];
      const order = approved && hasOrder && (input.approveOrder ?? true);
      if (approved && steps.length === 0 && !order) return 'nothing_approved';
      set.approved_steps = steps;
      set.order_approved = order;
      // Thứ tự chỉ thành luật khi viết được theo loại sản phẩm (mọi món đã phân loại).
      set.rule_active = order && (row.order_types ?? []).length > 0;
      set.ai_note = null;
      set.decision_note = approved ? null : edited.slice(0, MAX_NOTE_LENGTH);
      if (steps.length > 0 && row.facts_payload) {
        // Câu đã duyệt thành ví dụ mẫu: hướng dẫn lúc đó + các câu được duyệt (Admin sửa lại được trước khi duyệt).
        const admin = new Map((input.editedSteps ?? []).map((e) => [e.step, e]));
        const after = new Map(edits.filter((e) => steps.includes(e.step)).map((e) => [e.step, e.after]));
        example = {
          planId: row.plan_id,
          parcelNo: row.parcel_no,
          boxCode: row.box_code ?? '',
          productTypes: row.product_types ?? [],
          userPayload: row.facts_payload,
          summary: row.guide_summary,
          steps: parseSteps(row.steps_snapshot).map((s) => {
            const fixed = after.get(s.step);
            const override = fixed ? admin.get(s.step) : undefined;
            return fixed
              ? { step: s.step, instruction: override?.instruction.trim() ? override.instruction.trim() : fixed.instruction, tip: override ? (override.tip ?? null) : fixed.tip }
              : s;
          }),
          ratedBy: userId,
        };
      }
    } else {
      const isRule = row.topic === 'box_choice' && row.suggested_box_code !== null;
      set.ai_note = approved && !isRule ? (edited === '' ? row.comment : edited).slice(0, MAX_NOTE_LENGTH) : null;
      set.rule_active = approved && isRule;
      set.decision_note = approved || edited === '' ? null : edited.slice(0, MAX_NOTE_LENGTH);
    }
    const res = await this.feedbackModel.updateOne({ _id, decision: null }, { $set: set });
    if (res.matchedCount === 0) return 'decided';
    if (example) await this.saveExample(example);
    await this.notifyDecision(row, approved, typeof set.decision_note === 'string' ? set.decision_note : null);
    return 'ok';
  }

  /** Báo người gửi kết quả duyệt; lỗi gửi thông báo không làm hỏng việc duyệt. */
  private async notifyDecision(row: FeedbackRow, approved: boolean, reason: string | null): Promise<void> {
    if (!this.notifications) return;
    const what = row.topic === 'step_edit' ? 'Đề xuất sửa bước đặt món' : 'Góp ý cho hướng dẫn';
    try {
      await this.notifications.notify({
        type: NotificationType.PACKING_PROPOSAL_REVIEWED,
        severity: approved ? 'info' : 'warning',
        title: approved ? `${what} đã được duyệt` : `${what} bị từ chối`,
        message: approved
          ? `${what} của bạn (kiện ${String(row.parcel_no)}) đã được duyệt. AI sẽ dùng cho các kiện cùng loại hàng.`
          : `${what} của bạn (kiện ${String(row.parcel_no)}) bị từ chối${reason ? `: ${reason}` : '.'}`,
        recipientUserId: row.submitted_by.toString(),
        relatedEntityType: 'order_group',
        relatedEntityId: row.order_group_id.toString(),
      });
    } catch {
      // Thông báo là phụ.
    }
  }

  /** AOFP-490 / AOFP-772 — Admin tắt / bật lại luật ưu tiên thùng hoặc luật thứ tự của một góp ý đã duyệt. */
  async setRuleActive(id: string, active: boolean): Promise<boolean> {
    if (!this.feedbackModel || !Types.ObjectId.isValid(id)) return false;
    const res = await this.feedbackModel.updateOne(
      { _id: new Types.ObjectId(id), decision: 'approved', $or: [{ topic: 'box_choice' }, { topic: 'step_edit', order_approved: true }] },
      { $set: { rule_active: active } },
    );
    return res.matchedCount > 0;
  }

  /** AOFP-772 — luật thứ tự đang bật, mới duyệt nhất, cho đúng tập loại sản phẩm này. */
  async orderRuleFor(productTypes: string[]): Promise<OrderRule | null> {
    const key = productTypesKey(productTypes);
    if (!this.feedbackModel || key === '') return null;
    const row = await this.feedbackModel
      .findOne({ type_key: key, topic: 'step_edit', rule_active: true })
      .sort({ reviewed_at: -1 })
      .select('order_types')
      .lean();
    if (!row?.order_types?.length) return null;
    return { feedbackId: String(row._id), typeOrder: row.order_types };
  }

  /** AOFP-772 — "Đề xuất của tôi": góp ý và đề xuất của chính người này, mới nhất trước. */
  async listMine(userId: string, limit = 30): Promise<GuideFeedbackView[]> {
    if (!this.feedbackModel || !Types.ObjectId.isValid(userId)) return [];
    const rows = await this.feedbackModel.find({ submitted_by: new Types.ObjectId(userId) }).sort({ created_at: -1 }).limit(limit).lean();
    return rows.map((r) => viewOf(r, userId));
  }

  /**
   * AOFP-772 — góp ý câu chữ đã có cho ĐÚNG bước này của kiện cùng tập loại sản phẩm (chưa bị từ chối), nhiều người
   * "+1" nhất trước: giống ý mình thì bấm +1, không phải viết lại.
   */
  async similarFeedback(productTypes: string[], stepNo: number, userId: string): Promise<GuideFeedbackView[]> {
    const key = productTypesKey(productTypes);
    if (!this.feedbackModel || key === '') return [];
    const rows = await this.feedbackModel
      .find({ type_key: key, step_no: stepNo, topic: { $nin: ['box_choice', 'step_edit'] }, decision: { $ne: 'rejected' } })
      .sort({ created_at: -1 })
      .limit(EXAMPLE_POOL)
      .lean();
    return rows
      .map((r) => viewOf(r, userId))
      .sort((a, b) => b.supportCount - a.supportCount)
      .slice(0, 10);
  }

  /** AOFP-772 — "+1 Tôi cũng thấy vậy": mỗi người chỉ tính một lần (`$addToSet`); người gửi không +1 góp ý của chính mình. */
  async support(id: string, userId: string): Promise<number | null> {
    if (!this.feedbackModel || !Types.ObjectId.isValid(id)) return null;
    const row = await this.feedbackModel.findOneAndUpdate(
      { _id: new Types.ObjectId(id), submitted_by: { $ne: new Types.ObjectId(userId) } },
      { $addToSet: { supporters: new Types.ObjectId(userId) } },
      { returnDocument: 'after' },
    );
    if (row) return (row.supporters ?? []).length;
    const own = await this.feedbackModel.findById(id).select('supporters').lean();
    return own ? (own.supporters ?? []).length : null;
  }

  /** AOFP-490 — luật ưu tiên thùng đang bật, mới duyệt nhất, cho đúng tập loại sản phẩm này. */
  async boxPreferenceFor(productTypes: string[]): Promise<BoxPreference | null> {
    const key = productTypesKey(productTypes);
    if (!this.feedbackModel || key === '') return null;
    const row = await this.feedbackModel
      .findOne({ type_key: key, topic: 'box_choice', rule_active: true })
      .sort({ reviewed_at: -1 })
      .select('suggested_box_code product_types')
      .lean();
    if (!row?.suggested_box_code) return null;
    return { feedbackId: String(row._id), boxCode: row.suggested_box_code, productTypes: row.product_types ?? [] };
  }

  /**
   * AOFP-490 — lưu ý đã duyệt gửi kèm prompt viết hướng dẫn: góp ý cùng loại sản phẩm (trùng nhiều nhất, mới nhất),
   * hoặc góp ý chung (kiện không ghi loại). Tối đa MAX_GUIDE_NOTES câu.
   */
  async pickGuideNotes(productTypes: string[]): Promise<string[]> {
    if (!this.feedbackModel) return [];
    const pool = await this.feedbackModel
      .find({ decision: 'approved', topic: { $ne: 'box_choice' }, ai_note: { $ne: null } })
      .sort({ reviewed_at: -1 })
      .limit(EXAMPLE_POOL)
      .select('ai_note product_types')
      .lean();
    const wanted = new Set(productTypes);
    return pool
      .map((r, order) => ({ note: r.ai_note ?? '', order, types: r.product_types ?? [] }))
      .map((r) => ({ ...r, overlap: r.types.filter((t) => wanted.has(t)).length }))
      .filter((r) => r.note !== '' && (r.overlap > 0 || r.types.length === 0))
      .sort((a, b) => b.overlap - a.overlap || a.order - b.order)
      .slice(0, MAX_GUIDE_NOTES)
      .map((r) => r.note);
  }

  async recordLog(entry: GuideLogEntry): Promise<void> {
    await this.logModel.create({
      plan_id: entry.planId,
      order_group_id: entry.groupId,
      parcel_no: entry.parcelNo,
      source: entry.source,
      ai_model: entry.model,
      fallback_reason: entry.fallbackReason,
      system_prompt: entry.trace.system_prompt,
      user_payload: entry.trace.user_payload,
      raw_response: entry.trace.raw_response,
      examples_used: entry.trace.examples_used,
      example_refs: entry.exampleRefs,
      latency_ms: entry.trace.latency_ms,
    });
  }

  /** Lần viết gần nhất của 1 kiện (null = chưa viết hoặc nhật ký đã hết hạn 30 ngày). */
  async latestLog(planId: Types.ObjectId, parcelNo: number): Promise<GuideLogView | null> {
    const doc = await this.logModel
      .findOne({ plan_id: planId, parcel_no: parcelNo })
      .sort({ created_at: -1 })
      .select('source ai_model fallback_reason system_prompt user_payload raw_response examples_used example_refs latency_ms created_at')
      .lean();
    if (!doc) return null;
    return {
      source: doc.source,
      model: doc.ai_model,
      fallback_reason: doc.fallback_reason,
      system_prompt: doc.system_prompt,
      user_payload: doc.user_payload,
      raw_response: doc.raw_response,
      examples_used: doc.examples_used,
      example_refs: doc.example_refs,
      latency_ms: doc.latency_ms,
      created_at: doc.created_at ?? null,
    };
  }

  /**
   * Chọn tối đa MAX_GUIDE_EXAMPLES ví dụ giống kiện cần viết nhất: nhiều loại sản
   * phẩm trùng nhất, rồi mới nhất. Không lấy chính kiện đang viết.
   */
  async pickExamples(productTypes: string[], self: { planId: Types.ObjectId; parcelNo: number }): Promise<PickedExample[]> {
    const pool = await this.exampleModel
      .find({ step_count: { $lte: MAX_EXAMPLE_STEPS } })
      .sort({ created_at: -1 })
      .limit(EXAMPLE_POOL)
      .select('plan_id parcel_no product_types user_payload summary steps created_at')
      .lean();
    const wanted = new Set(productTypes);
    const selfRef = refOf(self.planId, self.parcelNo);
    return pool
      .map((e, order) => ({ e, order, overlap: e.product_types.filter((t) => wanted.has(t)).length }))
      .filter(({ e }) => refOf(e.plan_id, e.parcel_no) !== selfRef)
      .sort((a, b) => b.overlap - a.overlap || a.order - b.order)
      .slice(0, MAX_GUIDE_EXAMPLES)
      .map(({ e }) => ({
        ref: refOf(e.plan_id, e.parcel_no),
        example: {
          user_payload: e.user_payload,
          guide: { summary: e.summary, steps: e.steps.map((s) => ({ step: s.step, instruction: s.instruction, tip: s.tip })) },
        },
      }));
  }

  /** Lưu (hoặc thay) 1 kiện làm ví dụ mẫu. Bỏ qua kiện quá dài. */
  async saveExample(input: {
    planId: Types.ObjectId;
    parcelNo: number;
    boxCode: string;
    productTypes: string[];
    userPayload: string;
    summary: string;
    steps: { step: number; instruction: string; tip: string | null }[];
    ratedBy: string;
  }): Promise<boolean> {
    if (input.steps.length === 0 || input.steps.length > MAX_EXAMPLE_STEPS) return false;
    await this.exampleModel.updateOne(
      { plan_id: input.planId, parcel_no: input.parcelNo },
      {
        $set: {
          box_code: input.boxCode,
          product_types: [...new Set(input.productTypes)],
          step_count: input.steps.length,
          user_payload: input.userPayload,
          summary: input.summary,
          steps: input.steps.map((s) => ({ step: s.step, instruction: s.instruction, tip: s.tip ?? '' })),
          rated_by: new Types.ObjectId(input.ratedBy),
        },
      },
      { upsert: true },
    );
    return true;
  }

  async removeExample(planId: Types.ObjectId, parcelNo: number): Promise<void> {
    await this.exampleModel.deleteOne({ plan_id: planId, parcel_no: parcelNo });
  }

  async countExamples(): Promise<number> {
    return this.exampleModel.countDocuments({});
  }
}
