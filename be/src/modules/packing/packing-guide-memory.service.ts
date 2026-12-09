import { Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MAX_GUIDE_EXAMPLES, type GuideExample, type GuideTrace } from '../packaging/packing-guide-ai.service';
import {
  PackingGuideExample,
  PackingGuideFeedback,
  PackingGuideLog,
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
  guideSource: 'ai' | 'template';
  aiModel: string | null;
  guideSummary: string;
  stepCount: number;
  boxCode: string | null;
  steps: { step: number; instruction: string; tip: string | null }[];
  submittedByEmail: string;
  createdAt: Date | null;
  reviewedAt: Date | null;
}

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
    guideSource: 'ai' | 'template';
    aiModel: string | null;
    summary: string;
    steps: { step: number; instruction: string; tip: string | null }[];
    boxCode: string | null;
    userId: string;
    email: string;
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
      })),
    };
  }

  /** Trả false khi không có góp ý đó. */
  async markFeedbackReviewed(id: string, userId: string): Promise<boolean> {
    if (!this.feedbackModel || !Types.ObjectId.isValid(id)) return false;
    const res = await this.feedbackModel.updateOne(
      { _id: new Types.ObjectId(id), reviewed_at: null },
      { $set: { reviewed_at: new Date(), reviewed_by: new Types.ObjectId(userId) } },
    );
    if (res.matchedCount > 0) return true;
    return Boolean(await this.feedbackModel.exists({ _id: new Types.ObjectId(id) }));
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
