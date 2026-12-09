import { Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MAX_GUIDE_EXAMPLES, type GuideExample, type GuideTrace } from '../packaging/packing-guide-ai.service';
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
}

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

function parseSteps(raw: string): GuideFeedbackView['steps'] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as GuideFeedbackView['steps']) : [];
  } catch {
    return [];
  }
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
    return {
      unreviewed,
      items: rows.map((r) => ({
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
      })),
    };
  }

  /**
   * AOFP-490 — Admin duyệt / từ chối 1 góp ý chưa quyết định. Duyệt góp ý chọn thùng thì bật luật ưu tiên;
   * duyệt chủ đề khác thì `note` (mặc định = nội dung góp ý) thành lưu ý cho AI viết hướng dẫn.
   * 'missing' = không có góp ý; 'decided' = đã quyết định rồi (không đổi lại, tránh hai Admin bấm chồng).
   */
  async decideFeedback(
    id: string,
    input: { decision: FeedbackDecision; note?: string | null },
    userId: string,
  ): Promise<'ok' | 'missing' | 'decided'> {
    if (!this.feedbackModel || !Types.ObjectId.isValid(id)) return 'missing';
    const _id = new Types.ObjectId(id);
    const row = await this.feedbackModel.findById(_id).select('topic comment decision suggested_box_code').lean();
    if (!row) return 'missing';
    if (row.decision) return 'decided';
    const approved = input.decision === 'approved';
    const isRule = row.topic === 'box_choice' && row.suggested_box_code !== null;
    const edited = input.note?.trim() ?? '';
    const note = (edited === '' ? row.comment : edited).slice(0, MAX_NOTE_LENGTH);
    const res = await this.feedbackModel.updateOne(
      { _id, decision: null },
      {
        $set: {
          decision: input.decision,
          ai_note: approved && !isRule ? note : null,
          rule_active: approved && isRule,
          reviewed_at: new Date(),
          reviewed_by: new Types.ObjectId(userId),
        },
      },
    );
    return res.matchedCount > 0 ? 'ok' : 'decided';
  }

  /** AOFP-490 — Admin tắt / bật lại luật ưu tiên thùng (chỉ góp ý chọn thùng đã duyệt). */
  async setRuleActive(id: string, active: boolean): Promise<boolean> {
    if (!this.feedbackModel || !Types.ObjectId.isValid(id)) return false;
    const res = await this.feedbackModel.updateOne(
      { _id: new Types.ObjectId(id), topic: 'box_choice', decision: 'approved' },
      { $set: { rule_active: active } },
    );
    return res.matchedCount > 0;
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
