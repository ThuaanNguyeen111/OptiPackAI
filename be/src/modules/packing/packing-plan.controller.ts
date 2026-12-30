import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, HttpStatus, NotFoundException, Param, ParseIntPipe, Post, Put, Query, UseGuards, UseInterceptors } from '@nestjs/common';
import { ReconfigureInstructionAiService, type ReconfigureInstruction } from './reconfigure-instruction-ai.service';
import { NotifyGroupChangedInterceptor, SkipGroupNotify } from '../order-groups/notify-group-changed.interceptor';
import { ChoiceExplanationService } from './choice-explanation.service';
import { stripMoneyComparison } from './solver/choice-explanation';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-request.interface';
import { UserRole } from '../../common/enums/user-role.enum';
import { PackingPlanService, type PlanVerification, type ReconfigureOptions, type ReconfigurePreview } from './packing-plan.service';
import type { PlanTotals } from './utils/plan-edit.util';
import type { ReconfigureProposalView } from './reconfigure-learning.service';

/** AOFP-772 — bỏ lớp bọc mongoose của tổng vật tư trước khi trả. */
function totalsOf(t: PlanTotals): PlanTotals {
  return {
    parcels: t.parcels,
    packaging_cost_vnd: t.packaging_cost_vnd,
    box_cost_vnd: t.box_cost_vnd,
    materials_cost_vnd: t.materials_cost_vnd,
    zip_bags: t.zip_bags,
    estimated_weight_g: t.estimated_weight_g,
    avg_fill_ratio: t.avg_fill_ratio,
  };
}
import {
  PackingSessionService,
  type BoxSourcePreview,
  type ReplacementWarehouse,
  type ScanOutcome,
  type SessionResult,
} from './packing-session.service';
import type { BoxSourcePlan } from './utils/box-source.util';
import type { PackagingUsageLine } from './utils/packaging-usage.util';
import { PackingSettingsService, type ActivePackingSettings } from './packing-settings.service';
import { allowedWeightRangeG, type WeightRangeG } from './utils/weight-tolerance.util';
import { PackingReportService, type PackingReport } from './packing-report.service';
import { PackingEstimateService, type PackingEstimate, type SkuCostPage } from './packing-estimate.service';
import { PackingFeedbackService, type FeedbackReport } from './packing-feedback.service';
import { PackerAssignmentService } from './packer-assignment.service';
import { PackerAccessGuard } from './packer-access.guard';
import { PackingGuideMemoryService, type GuideFeedbackView } from './packing-guide-memory.service';
import { effectiveParcelStatus, packagingCostOf } from './utils/parcels.util';
import { orderIdsOf } from './utils/shared-parcel.util';
import { PackingQueueService, type GroupQueueInfo } from './packing-queue.service';
import { averageFill } from './utils/stock-suggestion.util';
import { billableWeightG, DEFAULT_CHARGE_RULE } from './solver/objective';
import { kgToGCeil } from '../../common/utils/units';
import type { PackingPlanDocument, PlanBoxComparison, PlanItemModel, PlanProofLabel } from './schemas/packing-plan.schema';
import {
  ApprovePlanDto,
  ChangeBoxDto,
  ChangeBoxInSessionDto,
  GuideDto,
  BackToPickingDto,
  MoveItemDto,
  PackPlanDto,
  RateGuideDto,
  GuideFeedbackDto,
  DecideGuideFeedbackDto,
  FeedbackRuleDto,
  EstimatePackingDto,
  SkuCostsQueryDto,
  RecomputePlanDto,
  ReconfigurePlanDto,
  ReconfigureInstructionDto,
  ReconfigurePreviewDto,
  StepProposalDto,
  VersionedDto,
} from './dto/packing-plan.dto';
import {
  AssignPackerDto,
  FinishPackingDto,
  ReportIssueDto,
  ReviewParcelDto,
  ScanItemDto,
  SealParcelDto,
  SlipsPrintedDto,
  StartPackingDto,
  UnpackParcelDto,
  UnsealParcelDto,
  UnscanItemDto,
  UpdatePackingSettingsDto,
} from './dto/packing-session.dto';
import { Features } from '../role-permissions/feature-scope';
import { placementLayers } from '../packaging/engine/packing-guide';
import { type SolvePreference } from './solver/types';
import type { ArrangementAlternative } from './solver/arrangement-alternatives';

interface DimsResponse {
  lengthMm: number;
  widthMm: number;
  heightMm: number;
}

export interface BoxSourceOverrideResponse {
  source: 'new' | 'reused';
  planned: 'new' | 'reused';
  reason: string;
  note: string | null;
  by: string;
  at: Date;
}

export interface BoxSourcesResponse {
  orderGroupId: string;
  version: number;
  allowReusedForFragile: boolean;
  parcels: (BoxSourcePlan & { boxSourceOverride: BoxSourceOverrideResponse | null })[];
  stock: BoxSourcePreview['stock'];
}

/** (05/11/2026) Bảng so sánh thùng của 1 kiện — "vì sao thùng này mà không phải thùng khác". */
/** AOFP-597 — GET …/parcels/:parcelNo/explanation. */
export interface ChoiceExplanationResponse {
  source: 'ai' | 'template';
  model: string | null;
  fallbackReason: 'no_api_key' | 'ai_error' | 'ai_invalid_output' | null;
  summary: string;
  points: { title: string; body: string }[];
}

export interface BoxComparisonResponse {
  prefer: SolvePreference;
  /** Trọng số điểm tổng (tổng = 1). */
  weights: { billable: number; packaging: number; fill: number; handling: number };
  /** Thùng dùng được theo thứ hạng (rank 1 = tốt nhất theo luật bậc), sau đó thùng không dùng được. */
  rows: {
    boxCode: string;
    boxName: string;
    kind: 'box' | 'mailer';
    isChosen: boolean;
    eligible: boolean;
    /** (08/11/2026) Số thùng loại này cần để chứa hết; >1 = phải tách kiện; null = không xếp được. */
    parcels: number | null;
    rank: number | null;
    /** 0–10, 1 chữ số thập phân; 0 khi không dùng được. */
    score: number;
    criteria: { billable: number; packaging: number; fill: number; handling: number } | null;
    billableWeightG: number | null;
    packagingCostVnd: number | null;
    fillRatio: number | null;
    /** Số kiện carton dưới 80% / số thùng cắt hạ — 2 bậc ngay sau số kiện; null = không dùng được / kế hoạch cũ. */
    lowFill: number | null;
    cuts: number | null;
    folds: number | null;
    estimatedWeightG: number | null;
    available: number | null;
    verdict: string;
    /** null = hạng 1 / dữ liệu cũ. */
    rankReason: string | null;
  }[];
  /** false = có thùng điểm tổng cao hơn thùng xếp trên nó (điểm chỉ tham khảo). */
  scoresConsistent: boolean;
  summary: string;
  generatedAt: Date;
}

// Lý do và tóm tắt của kế hoạch đã lưu có thể chứa cặp số tiền do bộ giải ghi.
function comparisonText(text: string): string {
  return stripMoneyComparison(text);
}

export function toBoxComparisonResponse(c: PlanBoxComparison | null | undefined): BoxComparisonResponse | null {
  if (!c) return null;
  return {
    prefer: c.prefer,
    weights: { billable: c.weights.billable, packaging: c.weights.packaging, fill: c.weights.fill, handling: c.weights.handling },
    rows: c.rows.map((r) => ({
      boxCode: r.box_code,
      boxName: r.box_name,
      kind: r.kind,
      isChosen: r.is_chosen,
      eligible: r.eligible,
      parcels: r.parcels ?? null,
      rank: r.rank,
      score: r.score,
      criteria: r.criteria
        ? { billable: r.criteria.billable, packaging: r.criteria.packaging, fill: r.criteria.fill, handling: r.criteria.handling }
        : null,
      billableWeightG: r.billable_weight_g,
      packagingCostVnd: r.packaging_cost_vnd,
      fillRatio: r.fill_ratio,
      lowFill: r.low_fill ?? null,
      cuts: r.cuts ?? null,
      folds: r.folds,
      estimatedWeightG: r.estimated_weight_g,
      available: r.available,
      verdict: comparisonText(r.verdict),
      rankReason: r.rank_reason == null ? null : comparisonText(r.rank_reason),
    })),
    scoresConsistent: c.scores_consistent,
    summary: comparisonText(c.summary),
    generatedAt: c.generated_at,
  };
}

/** AOFP-699 — cách xếp khác trong cùng thùng của 1 kiện. */
export interface ArrangementAlternativesResponse {
  prefer: string;
  /** Nhãn chứng minh của đơn chứa kiện: optimal_global / optimal_in_model / heuristic. */
  proof: string | null;
  /** null = đã dựng; có chuỗi = lý do không dựng được (kiện đóng tay, dữ liệu cũ). */
  unavailableReason: string | null;
  rows: {
    kind: ArrangementAlternative['kind'];
    title: string;
    verdict: ArrangementAlternative['verdict'];
    reason: string;
    violationCodes: string[];
    fillRatio: number | null;
    tier: string | null;
    /** Thùng của cách này (đã cắt hạ) — null = không có cảnh 3D. */
    box: {
      code: string;
      name: string;
      kind: 'box' | 'mailer';
      innerMm: DimsResponse;
      outerMm: DimsResponse;
      cutFromInnerHeightMm: number | null;
    } | null;
    /** Tọa độ theo thứ tự bước (step 1..n). */
    placements: {
      itemKey: string;
      sku: string;
      step: number;
      x: number;
      y: number;
      z: number;
      dx: number;
      dy: number;
      dz: number;
      orientation: string;
      folded: boolean;
      foldCount: number;
    }[];
    /** Bước đầu tiên sai luật (1-based); null = đi hết mọi bước. */
    failedStep: number | null;
    failedItemKeys: string[];
  }[];
  /** Luật + cách đặt của từng mã hàng trong kiện (vì sao xếp thế này). */
  itemRules: {
    sku: string;
    quantity: number;
    productCategory: string | null;
    fragile: boolean;
    foldable: boolean;
    uprightOnly: boolean;
    maxStackLoadG: number | null;
    minSupportPct: number;
    foldCount: number;
    loadOnTopG: number;
    onFloor: boolean;
    onTop: boolean;
  }[];
  /** Luật cứng của cách đang chọn, kiểm lại bằng validator độc lập. */
  checks: { code: string; label: string; pass: boolean }[];
  /** Cách xếp thông thường (đồ to trước) so với cách đang chọn; null = không dựng được. */
  greedyCompare: {
    greedy: ComparedSideResponse;
    chosen: ComparedSideResponse;
    verdict: 'worse' | 'tie' | 'better';
    /** Tiêu chí đầu tiên hai cách khác nhau (tier = khoá luật bậc: parcels, billable_g, fill, folds, imbalance, cog…); null = hòa. */
    decidedBy: { tier: string; greedy: number; chosen: number } | null;
  } | null;
  /** Thùng lòng nhỏ hơn thùng đang chọn + số đo vì sao không dùng được. */
  smallerBoxes: {
    boxCode: string;
    boxName: string;
    innerVolumeMm3: number;
    itemsVolumeMm3: number;
    maxLoadG: number;
    itemsWeightG: number;
    longestInnerMm: number;
    longestItemMm: number;
    /** null = không xếp được vào 1 thùng; số = số kiện khi dùng thùng này. */
    parcels: number | null;
    reason: string;
  }[];
}

export interface ComparedSideResponse {
  parcels: number;
  boxCodes: string[];
  fillRatio: number;
  billableG: number;
}

/** AOFP-575 — kiểm lại kế hoạch đã lưu (Admin). */
export interface PlanVerificationResponse {
  prefer: string;
  parcels: {
    parcelNo: number;
    boxCode: string;
    itemCount: number;
    /** null = đã kiểm hình học; có chuỗi = lý do không kiểm được. */
    uncheckedReason: string | null;
    /** null = không kiểm (xem uncheckedReason); [] = hợp lệ. */
    violations: { code: string; itemKey: string | null; message: string }[] | null;
    formula: {
      outerMm: { lengthMm: number; widthMm: number; heightMm: number };
      divisor: number;
      volumetricG: number;
      storedVolumetricG: number;
      weightG: number;
      weightSource: 'actual' | 'estimated';
      stepG: number;
      billableG: number;
      matches: boolean;
      /** false = kế hoạch cũ chưa lưu hệ số chia lúc tính; divisor là luật hiện tại. */
      ruleSnapshot: boolean;
    };
  }[];
}

export function toVerificationResponse(v: PlanVerification): PlanVerificationResponse {
  return {
    prefer: v.prefer,
    parcels: v.parcels.map((p) => ({
      parcelNo: p.parcel_no,
      boxCode: p.box_code,
      itemCount: p.item_count,
      uncheckedReason: p.unchecked_reason,
      violations: p.violations?.map((x) => ({ code: x.code, itemKey: x.item_key ?? null, message: x.message })) ?? null,
      formula: {
        outerMm: {
          lengthMm: p.formula.outer_mm.length_mm,
          widthMm: p.formula.outer_mm.width_mm,
          heightMm: p.formula.outer_mm.height_mm,
        },
        divisor: p.formula.divisor,
        volumetricG: p.formula.volumetric_g,
        storedVolumetricG: p.formula.stored_volumetric_g,
        weightG: p.formula.weight_g,
        weightSource: p.formula.weight_source,
        stepG: p.formula.step_g,
        billableG: p.formula.billable_g,
        matches: p.formula.matches,
        ruleSnapshot: p.formula.rule_snapshot,
      },
    })),
  };
}

/** (05/11/2026) Dữ liệu đã đưa cho AI ở lần viết hướng dẫn gần nhất của 1 kiện. */
export interface GuideTraceResponse {
  source: 'ai' | 'template';
  model: string | null;
  fallbackReason: string | null;
  systemPrompt: string;
  /** Chuỗi JSON dữ kiện gửi trong user message (box, fill_ratio, materials, steps). */
  userPayload: string;
  rawResponse: string | null;
  examplesUsed: number;
  /** `planId:parcelNo` của các kiện mẫu đã gửi kèm (few-shot). */
  exampleRefs: string[];
  latencyMs: number;
  createdAt: Date | null;
}

export interface PackingPlanResponse {
  id: string;
  orderGroupId: string;
  revision: number;
  version: number;
  /**
   * 23/10/2026 — true khi hồ sơ SKU được xác nhận lại SAU lúc tính kế hoạch (kế hoạch `ready`/`approved`).
   * CHỈ `GET .../packing-plan` tính cờ này; mọi route ghi trả false — FE lấy cờ từ GET.
   */
  profileStale: boolean;
  /**
   * 05/11/2026 — true khi Admin đổi danh mục thùng / túi / vật tư / luật vật tư / luật cước
   * SAU lúc tính (kế hoạch `ready`/`approved`); `catalogChanges` nêu đích danh. Chỉ GET tính.
   */
  catalogStale: boolean;
  catalogChanges: string[];
  status: string;
  failureReason: string | null;
  /** Nhãn YẾU NHẤT trong các đơn (cả nhóm chỉ "tối ưu" khi mọi đơn tối ưu). */
  proof: PlanProofLabel | null;
  /** Còn đơn đang chờ CP-SAT chứng minh (chạy nền). */
  cpSatPending: boolean;
  orders: {
    orderId: string;
    platformOrderId: string | null;
    /** Tên người nhận (null với kế hoạch tạo trước 23/10/2026). */
    recipientName: string | null;
    status: string;
    unplaced: { itemKey: string; code: string; reason: string }[];
    proof: PlanProofLabel;
    lowerBoundParcels: number;
    explanation: string[];
    strategy: string;
    /** AOFP-575 — vết bộ giải: tìm (vét cạn/BRKGA) + phép đo. null: kế hoạch cũ hoặc đã chỉnh tay. */
    search: {
      evaluations: number;
      generations: number;
      populationSize: number | null;
      bestAt: number | null;
      improvements: number;
      byParcels: { parcels: number; count: number }[];
      incomplete: number;
      rejectedByMeasure: number;
      openAfterMeasure: number;
      /** Cỡ không gian tìm: số món × cách đặt mỗi món × loại thùng (null: kế hoạch trước AOFP-597). */
      space: { units: number; variants: number; boxes: number; perUnit: { sku: string; plain: number; half: number; quarter: number }[] } | null;
    } | null;
    /** AOFP-575 — CP-SAT kiểm từng tổ hợp còn mở, theo thứ tự (tối đa 50 dòng; tổng ở cpSatChecked). */
    cpSatChecks: { boxes: string[]; status: 'feasible' | 'infeasible' | 'unknown'; wallMs: number }[];
    cpSatChecked: number;
    cpSat: string;
    overParcelLimit: boolean;
    stockSuggestion: {
      parcels: number;
      packagingCostVnd: number;
      avgFill: number;
      currentParcels: number;
      currentAvgFill: number;
      savingVnd: number;
      missing: { boxCode: string; boxName: string; needed: number; available: number }[];
    } | null;
  }[];
  parcels: {
    parcelNo: number;
    orderId: string;
    platformOrderId: string | null;
    /** Tên người nhận của đơn sở hữu kiện — in lên kiện để không dán nhầm trong đơn gộp. */
    recipientName: string | null;
    /** AOFP-224 — mọi đơn có hàng trong kiện (kiện gộp nhiều đơn cùng người nhận có ≥ 2). */
    orderIds: string[];
    platformOrderIds: (string | null)[];
    shareGroup: string | null;
    box: {
      code: string;
      name: string;
      /** AOFP-224 — 'mailer' = túi niêm phong. */
      kind: 'box' | 'mailer';
      innerMm: DimsResponse;
      outerMm: DimsResponse;
      tareG: number;
      maxLoadG: number;
      priceVnd: number | null;
      /** (08/11/2026) Thùng đã cắt hạ: chiều cao lòng GỐC (mm); innerMm/outerMm là số sau cắt. null = không cắt. */
      cutFromInnerHeightMm: number | null;
    };
    placements: {
      itemKey: string;
      sku: string;
      step: number;
      x: number;
      y: number;
      z: number;
      dx: number;
      dy: number;
      dz: number;
      orientation: string;
      folded: boolean;
      /** AOFP-224 — đơn sở hữu món (kiện gộp); kiện 1 đơn = orderId của kiện. */
      orderId: string;
      /** (16/11/2026) Lớp xếp: sát đáy = 1, món khác = 1 + lớp cao nhất của món đỡ ngay dưới. */
      layer: number;
    }[];
    fillRatio: number;
    /** (17/11/2026) Thùng đầy < 80% vì danh mục thiếu cỡ: lòng thùng nhỏ nhất xếp vừa kiện (mm). null = không có gợi ý. */
    fillHint: {
      suggestInnerMm: { lengthMm: number; widthMm: number; heightMm: number };
      suggestFill: number;
    } | null;
    /** true = kiện nhập tay, không có tọa độ xếp thật (3D không dựng được). */
    manualLayout: boolean;
    /** AOFP-772 — luật thứ tự đặt món có áp cho kiện này không (null = không có luật nào khớp). */
    orderRule: { feedbackId: string; applied: boolean; reason: string | null } | null;
    /** AOFP-881 — lớp lót đáy thùng; toạ độ z của món tính từ mặt trên lớp lót. null = không lót. */
    bottomPad: { materialType: string; code: string; name: string; layers: number; thicknessMm: number; cushionCreditMm: number } | null;
    /** AOFP-881 — true = người đóng tự chọn vật tư của kiện (không theo luật chọn vật tư). */
    materialsCustom: boolean;
    itemsWeightG: number;
    estimatedWeightG: number;
    /** Cân được cho qua theo cài đặt đang dùng (g); null = không có cân ước tính. */
    allowedWeightG: WeightRangeG | null;
    volumetricWeightG: number;
    /**
     * AOFP-357 — cân tính cước (g) = max(cân thật nếu đã cân, không thì ước tính; cân quy đổi),
     * làm tròn lên bậc của hãng. FE chỉ đọc, không tự tính.
     */
    billableWeightG: number;
    materials: {
      type: string;
      code: string | null;
      name: string;
      unit: string;
      quantity: number;
      weightG: number;
      costVnd: number;
    }[];
    materialsWeightG: number;
    materialsCostVnd: number;
    shippingCostVnd: number | null;
    guide: {
      source: 'ai' | 'template';
      model: string | null;
      fallbackReason: string | null;
      summary: string;
      steps: { step: number; instruction: string; tip: string | null }[];
      generatedAt: Date;
      /** 05/11/2026 — số ví dụ mẫu (đã được chấm tốt) gửi kèm cho AI. */
      examplesUsed: number;
      /** 05/11/2026 — nhân viên chấm hướng dẫn; null = chưa chấm. */
      rating: { helpful: boolean; comment: string | null; by: string; at: Date } | null;
    } | null;
    actualWeightKg: number | null;
    isAbnormal: boolean;
    materialsShortfall: { code: string; missing: number }[];
    /** (05/11/2026) Bảng so sánh thùng; null = kiện nhập tay hoặc dữ liệu trước 05/11. */
    boxComparison: BoxComparisonResponse | null;
    /** pending | sealed | held | to_unpack | voided (05/10/2026). */
    status: string;
    hasFragile: boolean;
    boxConsumed: boolean;
    /** (21/10/2026) Thùng đã lấy từ ngăn nào lúc trừ tồn: new | reused | null (chưa trừ / dữ liệu cũ). */
    boxSourceUsed: 'new' | 'reused' | null;
    /** (21/10/2026) Nhân viên chọn khác nguồn gợi ý — null = theo gợi ý. */
    boxSourceOverride: BoxSourceOverrideResponse | null;
    scannedCount: number;
    itemCount: number;
    scans: { itemKey: string; sku: string; method: string; by: string | null; at: Date }[];
    sealedBy: string | null;
    sealedAt: Date | null;
    /** AOFP-474 — lần in phiếu đơn hàng gần nhất; null = chưa in (chưa niêm phong được). */
    slipPrintedAt: Date | null;
    slipPrintedBy: string | null;
    /** (13/11/2026) Ảnh bằng chứng lúc niêm phong; [] = không chụp / dữ liệu cũ. */
    sealPhotoUrls: string[];
    weighings: { weightKg: number; kind: string; isAbnormal: boolean; by: string | null; at: Date }[];
    reviews: { action: string; reason: string; note: string | null; by: string; at: Date }[];
    unpack: {
      reason: string;
      requestedAt: Date;
      boxCondition: string | null;
      unitsRestocked: number;
      recoveredMaterials: { code: string; quantity: number; outcome: string }[];
      note: string | null;
      by: string | null;
      doneAt: Date | null;
    } | null;
  }[];
  itemProfiles: {
    sku: string;
    productCategory: string | null;
    zipBagCode: string | null;
    zipBagFolded: boolean;
    /** AOFP-352 — ảnh chụp mô hình 3D lúc tính kế hoạch; null = kế hoạch cũ, FE dùng mô hình theo loại. */
    model: PlanItemModel | null;
  }[];
  adjustments: { kind: string; detail: string; reason: string; note: string | null; at: Date; skus: string[]; boxCodes: string[]; oldBoxOutcome: 'unused' | 'damaged' | null; wasteCostVnd: number }[];
  issues: {
    parcelNo: number;
    itemKey: string;
    sku: string;
    issue: string;
    resolution: string;
    note: string | null;
    by: string;
    at: Date;
    /** 10/11/2026 — ảnh món lỗi. */
    photoUrls: string[];
  }[];
  /** photoUrls: ảnh niêm phong của lần trước (hoàn tác / mở lại kiện); [] nếu không có. */
  activity: { kind: string; parcelNo: number | null; detail: string; reason: string | null; by: string | null; at: Date; photoUrls: string[] }[];
  session: {
    assignedPackerId: string | null;
    /** 22/10/2026 — tên người đóng (null với kế hoạch giao trước 22/10). */
    assignedPackerName: string | null;
    assignedPackerAt: Date | null;
    startedBy: string | null;
    startedAt: Date | null;
    packMode: string | null;
    approveOverrideReason: string | null;
    /** Số kiện theo trạng thái — FE dựng tiến độ đóng. */
    parcelCounts: Record<string, number>;
  };
  solver: {
    engineVersion: string;
    computationMs: number;
    options: { excludeBoxCodes: string[]; prefer: string; fragileCushionMm: number };
    /** 05/11/2026 — danh mục bộ giải đã đọc từ DB lúc tính; null = kế hoạch trước 05/11. */
    inputs: {
      boxCodes: string[];
      mailerCodes: string[];
      materialCodes: string[];
      materialRulesVersion: number | null;
      volumetricDivisor: number;
      billingStepG: number;
    } | null;
  };
  totals: { parcels: number; packagingCostVnd: number; estimatedWeightG: number; avgFill: number };
  approvedAt: Date | null;
  rejectedAt: Date | null;
  rejectionReason: string | null;
  /** Mã lý do từ chối + người xử lý + hạn + đã xử lý bằng cách nào (null = chưa). */
  rejection: {
    reasonCode: string | null;
    /** (AOFP-322) Người từ chối — tên lưu lúc từ chối; kế hoạch từ chối trước 19/11 không có tên. */
    rejectedBy: string | null;
    rejectedByName: string | null;
    ownerId: string | null;
    dueAt: Date | null;
    overdue: boolean;
    resolution: 'recompute' | 'manual' | 'back_to_picking' | null;
    resolvedAt: Date | null;
  } | null;
  /** solver = bộ giải tính; edited = người đóng cấu hình lại (AOFP-772); manual = đóng thủ công sau khi từ chối (chỉ còn ở dữ liệu cũ). */
  source: 'solver' | 'manual' | 'edited';
  /** AOFP-772 — chỉ có khi source = edited: lý do, các thay đổi và vật tư chênh lệch so với bản bộ giải tính. */
  edit: {
    reasonCode: string | null;
    note: string | null;
    changes: { kind: 'box' | 'move' | 'parcel_count' | 'order'; from: string; to: string; skus: string[]; detail: string }[];
    materialsDelta: { before: PlanTotals; after: PlanTotals } | null;
  } | null;
  packedAt: Date | null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

const PROOF_RANK: Record<PlanProofLabel, number> = {
  optimal_global: 2,
  optimal_in_model: 1,
  heuristic: 0,
};

const dims = (d: { length_mm: number; width_mm: number; height_mm: number }): DimsResponse => ({
  lengthMm: d.length_mm,
  widthMm: d.width_mm,
  heightMm: d.height_mm,
});

export function toPlanResponse(
  plan: PackingPlanDocument,
  profileStale = false,
  catalogChanges: string[] = [],
): PackingPlanResponse {
  const weakest = plan.orders.reduce<PlanProofLabel | null>(
    (acc, o) => (acc === null || PROOF_RANK[o.proof] < PROOF_RANK[acc] ? o.proof : acc),
    null,
  );
  const recipientByOrder = new Map(plan.orders.map((o) => [o.order_id.toString(), o.recipient_name ?? null]));
  const billingStepG = plan.solver.inputs?.billing_step_g ?? DEFAULT_CHARGE_RULE.billingStepG;
  return {
    id: plan._id.toString(),
    orderGroupId: plan.order_group_id.toString(),
    revision: plan.revision,
    version: plan.version,
    profileStale,
    catalogStale: catalogChanges.length > 0,
    catalogChanges,
    status: plan.status,
    failureReason: plan.failure_reason,
    proof: weakest,
    cpSatPending: plan.orders.some((o) => o.cp_sat === 'pending'),
    orders: plan.orders.map((o) => ({
      orderId: o.order_id.toString(),
      platformOrderId: o.platform_order_id,
      recipientName: o.recipient_name ?? null,
      status: o.status,
      unplaced: o.unplaced.map((u) => ({ itemKey: u.item_key, code: u.code, reason: u.reason })),
      proof: o.proof,
      lowerBoundParcels: o.lower_bound_parcels,
      explanation: o.explanation,
      strategy: o.strategy,
      search: o.search
        ? {
            evaluations: o.search.evaluations,
            generations: o.search.generations,
            populationSize: o.search.population_size,
            bestAt: o.search.best_at,
            improvements: o.search.improvements,
            byParcels: o.search.by_parcels.map((b) => ({ parcels: b.parcels, count: b.count })),
            incomplete: o.search.incomplete,
            rejectedByMeasure: o.search.rejected_by_measure,
            openAfterMeasure: o.search.open_after_measure,
            space: o.search.space
              ? {
                  units: o.search.space.units,
                  variants: o.search.space.variants,
                  boxes: o.search.space.boxes,
                  perUnit: (o.search.space.per_unit ?? []).map((u) => ({ sku: u.sku, plain: u.plain, half: u.half, quarter: u.quarter })),
                }
              : null,
          }
        : null,
      cpSatChecks: (o.cp_sat_checks ?? []).map((c) => ({ boxes: c.boxes, status: c.status, wallMs: c.wall_ms })),
      cpSatChecked: o.cp_sat_checked ?? 0,
      cpSat: o.cp_sat,
      overParcelLimit: o.over_parcel_limit,
      // Bản ghi trước 04/10/2026 không có field này.
      stockSuggestion: o.stock_suggestion
        ? {
            parcels: o.stock_suggestion.parcels,
            packagingCostVnd: o.stock_suggestion.packaging_cost_vnd,
            avgFill: o.stock_suggestion.avg_fill,
            currentParcels: o.stock_suggestion.current_parcels,
            currentAvgFill: o.stock_suggestion.current_avg_fill,
            savingVnd: o.stock_suggestion.saving_vnd,
            missing: o.stock_suggestion.missing.map((m) => ({
              boxCode: m.box_code,
              boxName: m.box_name,
              needed: m.needed,
              available: m.available,
            })),
          }
        : null,
    })),
    parcels: plan.parcels.map((p) => ({
      parcelNo: p.parcel_no,
      orderId: p.order_id.toString(),
      platformOrderId: p.platform_order_id,
      recipientName: recipientByOrder.get(p.order_id.toString()) ?? null,
      orderIds: orderIdsOf(p).map((id) => id.toString()),
      platformOrderIds: orderIdsOf(p).map(
        (id) => plan.orders.find((o) => o.order_id.equals(id))?.platform_order_id ?? null,
      ),
      shareGroup: p.share_group ?? null,
      box: {
        code: p.box.code,
        name: p.box.name,
        kind: p.box.kind ?? 'box',
        innerMm: dims(p.box.inner_mm),
        outerMm: dims(p.box.outer_mm),
        tareG: p.box.tare_g,
        maxLoadG: p.box.max_load_g,
        priceVnd: p.box.price_vnd,
        cutFromInnerHeightMm: p.box.cut_from_inner_height_mm ?? null,
      },
      placements: p.placements.map((q) => ({
        itemKey: q.item_key,
        sku: q.sku,
        step: q.step,
        x: q.x,
        y: q.y,
        z: q.z,
        dx: q.dx,
        dy: q.dy,
        dz: q.dz,
        orientation: q.orientation,
        folded: q.folded,
        foldCount: q.folded ? (q.fold_count ?? 1) : 0,
        orderId: (q.order_id ?? p.order_id).toString(),
        layer: placementLayers(p.placements).get(q.item_key) ?? 1,
      })),
      fillRatio: p.fill_ratio,
      fillHint: p.fill_hint
        ? {
            suggestInnerMm: {
              lengthMm: p.fill_hint.suggest_inner_mm.length_mm,
              widthMm: p.fill_hint.suggest_inner_mm.width_mm,
              heightMm: p.fill_hint.suggest_inner_mm.height_mm,
            },
            suggestFill: p.fill_hint.suggest_fill,
          }
        : null,
      manualLayout: p.manual_layout,
      orderRule: p.order_rule ? { feedbackId: p.order_rule.feedback_id.toString(), applied: p.order_rule.applied, reason: p.order_rule.reason } : null,
      bottomPad: p.bottom_pad ? { materialType: p.bottom_pad.material_type, code: p.bottom_pad.code, name: p.bottom_pad.name, layers: p.bottom_pad.layers, thicknessMm: p.bottom_pad.thickness_mm, cushionCreditMm: p.bottom_pad.cushion_credit_mm ?? 0 } : null,
      materialsCustom: p.materials_custom === true,
      itemsWeightG: p.items_weight_g,
      estimatedWeightG: p.estimated_weight_g,
      allowedWeightG: null,
      volumetricWeightG: p.volumetric_weight_g,
      billableWeightG: billableWeightG(
        p.actual_weight_kg !== null ? kgToGCeil(p.actual_weight_kg) : p.estimated_weight_g,
        p.volumetric_weight_g,
        billingStepG,
      ),
      materials: p.materials.map((m) => ({
        type: m.type,
        code: m.code,
        name: m.name,
        unit: m.unit,
        quantity: m.quantity,
        weightG: m.weight_g,
        costVnd: m.cost_vnd,
      })),
      materialsWeightG: p.materials_weight_g,
      materialsCostVnd: p.materials_cost_vnd,
      shippingCostVnd: p.shipping_cost_vnd,
      guide: p.guide
        ? {
            source: p.guide.source,
            model: p.guide.model,
            fallbackReason: p.guide.fallback_reason,
            summary: p.guide.summary,
            steps: p.guide.steps.map((s) => ({ step: s.step, instruction: s.instruction, tip: s.tip })),
            ...(p.guide.procedure && p.guide.procedure.length > 0 && { procedure: p.guide.procedure.map((s) => ({ code: s.code, text: s.text, tip: s.tip })) }),
            generatedAt: p.guide.generated_at,
            examplesUsed: p.guide.examples_used ?? 0,
            rating: p.guide.rating
              ? {
                  helpful: p.guide.rating.helpful,
                  comment: p.guide.rating.comment,
                  by: p.guide.rating.by.toString(),
                  at: p.guide.rating.at,
                }
              : null,
          }
        : null,
      actualWeightKg: p.actual_weight_kg,
      isAbnormal: p.is_abnormal,
      materialsShortfall: p.materials_shortfall.map((s) => ({ code: s.code, missing: s.missing })),
      boxComparison: toBoxComparisonResponse(p.box_comparison),
      status: effectiveParcelStatus(plan.status, p),
      hasFragile: p.has_fragile,
      boxConsumed: p.box_consumed || plan.status === 'packed',
      boxSourceUsed: p.box_source_used ?? null,
      boxSourceOverride: p.box_source_override
        ? {
            source: p.box_source_override.source,
            planned: p.box_source_override.planned,
            reason: p.box_source_override.reason,
            note: p.box_source_override.note,
            by: p.box_source_override.by.toString(),
            at: p.box_source_override.at,
          }
        : null,
      scannedCount: p.scans.length,
      itemCount: p.placements.length,
      scans: p.scans.map((x) => ({ itemKey: x.item_key, sku: x.sku, method: x.method, by: x.by?.toString() ?? null, at: x.at })),
      sealedBy: p.sealed_by?.toString() ?? null,
      sealedAt: p.sealed_at,
      slipPrintedAt: p.slip_printed_at ?? null,
      slipPrintedBy: p.slip_printed_by?.toString() ?? null,
      sealPhotoUrls: p.seal_photo_urls ?? [],
      weighings: p.weighings.map((w) => ({
        weightKg: w.weight_kg,
        kind: w.kind,
        isAbnormal: w.is_abnormal,
        by: w.by?.toString() ?? null,
        at: w.at,
      })),
      reviews: p.reviews.map((r) => ({ action: r.action, reason: r.reason, note: r.note, by: r.by.toString(), at: r.at })),
      unpack: p.unpack
        ? {
            reason: p.unpack.reason,
            requestedAt: p.unpack.requested_at,
            boxCondition: p.unpack.box_condition,
            unitsRestocked: p.unpack.units_restocked,
            recoveredMaterials: p.unpack.recovered_materials.map((m) => ({
              code: m.code,
              quantity: m.quantity,
              outcome: m.outcome,
            })),
            note: p.unpack.note,
            by: p.unpack.by?.toString() ?? null,
            doneAt: p.unpack.done_at,
          }
        : null,
    })),
    itemProfiles: plan.item_profiles.map((i) => ({
      sku: i.sku,
      productCategory: i.product_category,
      zipBagCode: i.zip_bag_code,
      zipBagFolded: i.zip_bag_folded,
      model: i.model ?? null,
    })),
    adjustments: plan.adjustments.map((a) => ({
      kind: a.kind,
      detail: a.detail,
      reason: a.reason,
      note: a.note,
      at: a.at,
      skus: a.skus,
      boxCodes: a.box_codes,
      oldBoxOutcome: a.old_box_outcome ?? null,
      wasteCostVnd: a.waste_cost_vnd ?? 0,
    })),
    issues: plan.issues.map((i) => ({
      parcelNo: i.parcel_no,
      itemKey: i.item_key,
      sku: i.sku,
      issue: i.issue,
      resolution: i.resolution,
      note: i.note,
      by: i.by.toString(),
      at: i.at,
      photoUrls: i.photo_urls ?? [],
    })),
    activity: plan.activity.map((a) => ({
      kind: a.kind,
      parcelNo: a.parcel_no,
      detail: a.detail,
      reason: a.reason,
      by: a.by?.toString() ?? null,
      at: a.at,
      photoUrls: a.photo_urls ?? [],
    })),
    session: {
      assignedPackerId: plan.assigned_packer_id?.toString() ?? null,
      assignedPackerName: plan.assigned_packer_name ?? null,
      assignedPackerAt: plan.assigned_packer_at,
      startedBy: plan.packing_started_by?.toString() ?? null,
      startedAt: plan.packing_started_at,
      packMode: plan.pack_mode,
      approveOverrideReason: plan.approve_override_reason,
      parcelCounts: plan.parcels.reduce<Record<string, number>>((acc, p) => {
        const status = effectiveParcelStatus(plan.status, p);
        acc[status] = (acc[status] ?? 0) + 1;
        return acc;
      }, {}),
    },
    solver: {
      engineVersion: plan.solver.engine_version,
      computationMs: plan.solver.computation_ms,
      options: {
        excludeBoxCodes: plan.solver.options.exclude_box_codes,
        prefer: plan.solver.options.prefer,
        fragileCushionMm: plan.solver.options.fragile_cushion_mm,
      },
      inputs: plan.solver.inputs
        ? {
            boxCodes: plan.solver.inputs.boxes.map((b) => b.code),
            mailerCodes: plan.solver.inputs.mailers.map((m) => m.code),
            materialCodes: plan.solver.inputs.materials.map((m) => m.code),
            materialRulesVersion: plan.solver.inputs.material_rules_version,
            volumetricDivisor: plan.solver.inputs.volumetric_divisor,
            billingStepG: plan.solver.inputs.billing_step_g,
          }
        : null,
    },
    // Tổng chỉ tính kiện CÒN GIAO (kiện đang/đã tháo vì đơn hủy không tính).
    totals: (() => {
      const live = plan.parcels.filter((p) => p.status !== 'to_unpack' && p.status !== 'voided');
      return {
        parcels: live.length,
        packagingCostVnd: live.reduce((s, p) => s + packagingCostOf(p, plan.item_profiles), 0),
        estimatedWeightG: live.reduce((s, p) => s + p.estimated_weight_g, 0),
        avgFill: averageFill(live.map((p) => ({ box: { inner: p.box.inner_mm }, placements: p.placements }))),
      };
    })(),
    approvedAt: plan.approved_at,
    rejectedAt: plan.rejected_at,
    rejectionReason: plan.rejection_reason,
    rejection: plan.rejected_at
      ? {
          reasonCode: plan.rejection_reason_code,
          rejectedBy: plan.rejected_by?.toString() ?? null,
          rejectedByName: plan.rejected_by_name ?? null,
          ownerId: plan.rejection_owner_id?.toString() ?? null,
          dueAt: plan.rejection_due_at,
          overdue:
            plan.status === 'rejected' && plan.rejection_due_at !== null && plan.rejection_due_at.getTime() < Date.now(),
          resolution: plan.rejection_resolution,
          resolvedAt: plan.rejection_resolved_at,
        }
      : null,
    source: plan.source,
    edit:
      plan.source === 'edited'
        ? {
            reasonCode: plan.edit_reason_code ?? null,
            note: plan.edit_note ?? null,
            changes: (plan.edit_changes ?? []).map((c) => ({ kind: c.kind, from: c.from, to: c.to, skus: c.skus, detail: c.detail })),
            materialsDelta: plan.materials_delta ? { before: totalsOf(plan.materials_delta.before), after: totalsOf(plan.materials_delta.after) } : null,
          }
        : null,
    packedAt: plan.packed_at,
    createdAt: plan.created_at ?? null,
    updatedAt: plan.updated_at ?? null,
  };
}

/**
 * ===================================================================
 * Kế hoạch đóng gói của 1 nhóm đơn (04/10/2026, đợt 3 làm lại)
 * ===================================================================
 * Thay toàn bộ route cũ `order-groups/:groupId/packaging/*` và
 * `order-groups/:groupId/fulfillment/pack`. Kế hoạch được TỰ TÍNH khi
 * nhóm lấy hàng xong (cron 10 giây) — không còn nút "generate".
 * ===================================================================
 */
@ApiTags('Packing plan')
@ApiBearerAuth('JWT-auth')
@Features('packing', 'picking', 'shipping', 'order_groups')
@Controller('order-groups/:groupId/packing-plan')
@UseGuards(JwtAuthGuard, RolesGuard, PackerAccessGuard)
// AOFP-874 — mọi thao tác ghi lên kế hoạch báo «nhóm vừa đổi» để màn Đóng gói đang mở ở máy khác tự tải lại.
@UseInterceptors(NotifyGroupChangedInterceptor)
export class PackingPlanController {
  constructor(
    private readonly planService: PackingPlanService,
    private readonly sessionService: PackingSessionService,
    private readonly instructionAi: ReconfigureInstructionAiService,
    private readonly packerAssignment: PackerAssignmentService,
    private readonly settingsService: PackingSettingsService,
    private readonly choiceExplanation: ChoiceExplanationService,
    private readonly estimateService: PackingEstimateService,
  ) {}

  /** Mọi response kế hoạch đi qua đây để kiện nào cũng kèm khoảng cân cho qua. */
  private async present(
    ...args: Parameters<typeof toPlanResponse>
  ): Promise<PackingPlanResponse> {
    const response = toPlanResponse(...args);
    const settings = await this.settingsService.get();
    return {
      ...response,
      parcels: response.parcels.map((parcel) => ({
        ...parcel,
        allowedWeightG: allowedWeightRangeG(parcel.estimatedWeightG, settings),
      })),
    };
  }

  /** Trạng thái đóng gói chỉ ghi trong OptiPack (quyết định 10/10/2026). */
  private async toSessionResponse(
    result: SessionResult,
  ): Promise<{ plan: PackingPlanResponse; completed: boolean }> {
    return { plan: await this.present(result.plan), completed: result.completed };
  }

  @Get('estimate')
  @Roles(
    UserRole.PACKAGING_STAFF,
    UserRole.WAREHOUSE_STAFF,
    UserRole.SHIPPING_COORDINATOR,
    UserRole.STORE_OWNER,
    UserRole.ADMIN,
  )
  @ApiOperation({
    summary:
      'AOFP-763 — ước tính số kiện và tiền bao bì của nhóm bằng cách cho bộ giải chạy thử theo số ĐẶT (dùng trước khi có kế hoạch). Không ghi gì. SKU chưa đo trả ở `notReady`.',
  })
  async estimate(@Param('groupId') groupId: string): Promise<{ estimate: PackingEstimate }> {
    return { estimate: await this.estimateService.estimateGroup(groupId) };
  }

  @Get()
  @Roles(
    UserRole.PACKAGING_STAFF,
    UserRole.WAREHOUSE_STAFF,
    UserRole.SHIPPING_COORDINATOR,
    UserRole.STORE_OWNER,
    UserRole.ADMIN,
  )
  @ApiOperation({ summary: 'Kế hoạch đóng gói đang hoạt động của nhóm (null nếu chưa có).' })
  async get(@Param('groupId') groupId: string): Promise<{ plan: PackingPlanResponse | null }> {
    const plan = await this.planService.getActivePlan(groupId);
    if (!plan) return { plan: null };
    const [profileStale, catalogChanges] = await Promise.all([
      this.planService.isProfileStale(plan),
      this.planService.catalogChanges(plan),
    ]);
    return { plan: await this.present(plan, profileStale, catalogChanges) };
  }

  @Get('replacement-warehouses')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({ summary: "kho đang hoạt động để chọn chỗ lấy món thay khi báo sự cố lúc đóng.", description: "Chỉ đọc." })
  replacementWarehouses(): Promise<ReplacementWarehouse[]> {
    return this.sessionService.replacementWarehouses();
  }

  @Get('packaging-usage')
  @Roles(
    UserRole.PACKAGING_STAFF,
    UserRole.WAREHOUSE_STAFF,
    UserRole.SHIPPING_COORDINATOR,
    UserRole.STORE_OWNER,
    UserRole.ADMIN,
  )
  @ApiOperation({
    summary: 'Tồn trước → sau của thùng, túi, vật tư mà từng kiện dùng (AOFP-780).',
    description: 'Chỉ đọc. consumed = true: số thật lúc niêm phong (sổ kho); false: dự kiến trên tồn hiện tại.',
  })
  packagingUsage(@Param('groupId') groupId: string): Promise<{ version: number; lines: PackagingUsageLine[] }> {
    return this.sessionService.packagingUsagePreview(groupId);
  }

  @Get('box-sources')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({
    summary:
      "Mỗi kiện sẽ lấy thùng từ ngăn nào nếu niêm phong ngay (tái sử dụng trước, dễ vỡ chỉ thùng mới), kiện đã niêm phong lấy từ ngăn nào, tồn mới/tái sử dụng của từng mã thùng.", description: "Chỉ đọc.",
  })
  async boxSources(@Param('groupId') groupId: string): Promise<BoxSourcesResponse> {
    const preview = await this.sessionService.boxSourcePreview(groupId);
    const full = await this.present(preview.plan);
    const overrideOf = new Map(full.parcels.map((p) => [p.parcelNo, p.boxSourceOverride]));
    return {
      orderGroupId: full.orderGroupId,
      version: full.version,
      allowReusedForFragile: preview.allowReusedForFragile,
      parcels: preview.parcels.map((p) => ({ ...p, boxSourceOverride: overrideOf.get(p.parcelNo) ?? null })),
      stock: preview.stock,
    };
  }

  @Post('recompute')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Tính lại (có thể loại trừ thùng, ưu tiên ít kiện nhất hoặc đầy thùng nhất). Kế hoạch cũ bị thay, nhóm quay về picked rồi tính ngay; CP-SAT chạy nền.',
  })
  async recompute(
    @Param('groupId') groupId: string,
    @Body() dto: RecomputePlanDto,
  ): Promise<{ plan: PackingPlanResponse }> {
    const { plan, tasks } = await this.planService.recompute(groupId, dto);
    this.planService.runCpSatInBackground(tasks);
    return { plan: await this.present(plan) };
  }

  @Post('approve')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: 'Chấp nhận và bắt đầu đóng ngay (ready → packing); nhóm → approved_for_packing. Mọi đơn phải xếp hết món.' })
  async approve(
    @Param('groupId') groupId: string,
    @Body() dto: ApprovePlanDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ plan: PackingPlanResponse }> {
    return {
      plan: await this.present(
        await this.planService.approve(groupId, dto.expected_version, user.userId, dto.override_reason),
      ),
    };
  }

  @Post('undo-approve')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: 'Quay lại chờ chấp nhận trước khi từng niêm phong: packing/approved → ready, nhóm → pending_approval. Giữ kế hoạch và phân công, xóa lượt quét.' })
  async undoApprove(
    @Param('groupId') groupId: string,
    @Body() dto: VersionedDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ plan: PackingPlanResponse }> {
    return { plan: await this.present(await this.planService.undoApprove(groupId, dto.expected_version, user.userId)) };
  }

  @Post('back-to-picking')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Trả nhóm về bước lấy hàng khi kế hoạch chờ chấp nhận hoặc tính lỗi (AOFP-772: gọi thẳng, không qua từ chối). Khai món phải lấy lại (restock=true: món lấy nhầm còn tốt, cộng lại đúng ô; mặc định: món hỏng, loại bỏ). Kế hoạch cũ superseded, nhóm về picking; kho quét bù rồi xác nhận lấy xong, cron tự tính kế hoạch mới.',
  })
  async backToPicking(
    @Param('groupId') groupId: string,
    @Body() dto: BackToPickingDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ plan: PackingPlanResponse }> {
    return { plan: await this.present(await this.planService.backToPicking(groupId, dto, user.userId)) };
  }

  @Post('reconfigure')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'AOFP-772 — cấu hình lại kế hoạch (thay Từ chối + Đóng thủ công) khi kế hoạch chờ chấp nhận hoặc tính lỗi: chọn thùng / túi cho từng kiện và món nào vào kiện nào (thêm, bớt kiện). Bộ giải xếp lại vị trí trong đúng thùng đã chọn; không vừa → 422 nêu kiện + thùng. Lưu là áp ngay: kế hoạch mới (source = edited) ở ready, người sửa tự chấp nhận được. Các thay đổi được TỰ ghi cho AI học; `learned[]` cho biết mỗi cách sửa đã lặp bao nhiêu lần và đã thành luật chưa.',
  })
  async reconfigure(
    @Param('groupId') groupId: string,
    @Body() dto: ReconfigurePlanDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ plan: PackingPlanResponse; learned: ReconfigureProposalView[] }> {
    const { plan, learned } = await this.planService.reconfigureAndLearn(groupId, dto, user.userId);
    return { plan: await this.present(plan), learned };
  }

  @Post('reconfigure-instruction')
  @SkipGroupNotify()
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.PACKAGING_STAFF, UserRole.ADMIN)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: 'AOFP-881 — dịch câu nói của người đóng thành chỉ dẫn cấu hình (hiện: lót đáy thùng)',
    description:
      'Chỉ gửi câu chữ + số kiện cho AI; AI không thấy đơn hàng và không quyết định cách xếp. Trả `action` (`set_bottom_pad` / `remove_bottom_pad` / `none`), `parcel_no` (null = mọi kiện thùng), `material_type`, `layers`, và `unsupported` (những ý trong câu hệ thống chưa làm được). Không ghi gì: web áp vào bản đang sửa rồi gọi `reconfigure-preview`. AI lỗi / chưa cấu hình → 503 `PACKING_INSTRUCTION_AI_UNAVAILABLE`.',
  })
  async reconfigureInstruction(@Body() dto: ReconfigureInstructionDto): Promise<ReconfigureInstruction> {
    return this.instructionAi.translate(dto.text, dto.parcel_count);
  }

  @Post('reconfigure-preview')
  @SkipGroupNotify()
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.PACKAGING_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'AOFP-848 — xem thử một bản cấu hình lại: xếp thử từng kiện (kiện để `auto` thì hệ thống chọn bao bì nhỏ nhất chứa vừa) và trả từng kiện vừa hay không, độ đầy, cân, tiền bao bì. Không ghi gì, không cần lý do.',
  })
  async reconfigurePreview(@Param('groupId') groupId: string, @Body() dto: ReconfigurePreviewDto): Promise<ReconfigurePreview> {
    return this.planService.reconfigurePreview(groupId, dto);
  }

  @Get('reconfigure-options')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary: 'AOFP-772 — dữ liệu cho màn Cấu hình lại: mọi món của nhóm (đơn, kiện hiện tại) và thùng / túi đang bật kèm số còn trống. Chỉ đọc.',
  })
  async reconfigureOptions(@Param('groupId') groupId: string): Promise<ReconfigureOptions> {
    return this.planService.reconfigureOptions(groupId);
  }

  @Post('parcels/:parcelNo/change-box')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: 'Đổi thùng cho 1 kiện — xếp lại và phải qua validator.' })
  async changeBox(
    @Param('groupId') groupId: string,
    @Param('parcelNo', ParseIntPipe) parcelNo: number,
    @Body() dto: ChangeBoxDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ plan: PackingPlanResponse }> {
    return { plan: await this.present(await this.planService.changeBox(groupId, parcelNo, dto, user.userId)) };
  }

  @Post('parcels/:parcelNo/change-box-in-session')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Đổi thùng khi ĐANG đóng (kế hoạch approved/packing, kiện chưa niêm phong). Bắt buộc khai thùng cũ: unused = trả kệ, không trừ; damaged = trừ tồn + ghi hao hụt. Giữ các lần quét đã có.',
  })
  async changeBoxInSession(
    @Param('groupId') groupId: string,
    @Param('parcelNo', ParseIntPipe) parcelNo: number,
    @Body() dto: ChangeBoxInSessionDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ plan: PackingPlanResponse }> {
    return { plan: await this.present(await this.planService.changeBoxInSession(groupId, parcelNo, dto, user.userId)) };
  }

  @Post('parcels/:parcelNo/move-item')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: 'Chuyển 1 món sang kiện khác cùng đơn, hoặc tách ra kiện mới.' })
  async moveItem(
    @Param('groupId') groupId: string,
    @Param('parcelNo', ParseIntPipe) parcelNo: number,
    @Body() dto: MoveItemDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ plan: PackingPlanResponse }> {
    return { plan: await this.present(await this.planService.moveItem(groupId, parcelNo, dto, user.userId)) };
  }

  @Post('parcels/:parcelNo/guide')
  // Hướng dẫn sinh lười rồi lưu đệm, màn nào mở kiện cũng tự xin: không phải thay đổi cần báo.
  @SkipGroupNotify()
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Hướng dẫn đóng gói từng bước cho 1 kiện (AI viết lời, có câu mẫu dự phòng).' })
  async guide(
    @Param('groupId') groupId: string,
    @Param('parcelNo', ParseIntPipe) parcelNo: number,
    @Body() dto: GuideDto,
  ): Promise<{ plan: PackingPlanResponse }> {
    return {
      plan: await this.present(await this.planService.getOrCreateGuide(groupId, parcelNo, dto.regenerate === true)),
    };
  }

  @Post('parcels/:parcelNo/guide/rating')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      "Chấm hướng dẫn của 1 kiện: helpful=true + do AI viết → thành ví dụ mẫu gửi kèm AI ở lần sau; false → gỡ khỏi bộ ví dụ.",
  })
  async rateGuide(
    @Param('groupId') groupId: string,
    @Param('parcelNo', ParseIntPipe) parcelNo: number,
    @Body() dto: RateGuideDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ plan: PackingPlanResponse; savedAsExample: boolean }> {
    const result = await this.planService.rateGuide(groupId, parcelNo, dto, user.userId);
    return { plan: await this.present(result.plan), savedAsExample: result.savedAsExample };
  }

  @Post('parcels/:parcelNo/guide/feedback')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Góp ý cho hướng dẫn AI của 1 kiện (chủ đề + nội dung). Hiện ở Cài đặt đóng gói & AI.',
  })
  async guideFeedback(
    @Param('groupId') groupId: string,
    @Param('parcelNo', ParseIntPipe) parcelNo: number,
    @Body() dto: GuideFeedbackDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ ok: true }> {
    await this.planService.submitGuideFeedback(groupId, parcelNo, dto, user);
    return { ok: true };
  }

  @Post('parcels/:parcelNo/guide/step-proposal')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'AOFP-772 — đề xuất sửa các bước đặt món của 1 kiện: câu chữ từng bước (phải giữ mã SKU) và / hoặc thứ tự đặt (vị trí giữ theo bộ giải; đặt món nằm trên trước món đỡ → 400 PACKING_ORDER_INVALID nêu bước sai). Kiện đang đóng không đổi; Admin duyệt thì AI mới học.',
  })
  async stepProposal(
    @Param('groupId') groupId: string,
    @Param('parcelNo', ParseIntPipe) parcelNo: number,
    @Body() dto: StepProposalDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ ok: true }> {
    await this.planService.submitStepProposal(groupId, parcelNo, dto, user);
    return { ok: true };
  }

  @Get('parcels/:parcelNo/guide/feedback-similar')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'AOFP-772 — góp ý câu chữ đã có cho đúng bước ?step của kiện cùng tập loại sản phẩm (chưa bị từ chối), nhiều người +1 nhất trước. Giống ý mình thì gọi POST /packing/guide-feedback/:id/support thay vì viết lại.',
  })
  async similarFeedback(
    @Param('groupId') groupId: string,
    @Param('parcelNo', ParseIntPipe) parcelNo: number,
    @Query('step', ParseIntPipe) step: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ items: GuideFeedbackView[] }> {
    return { items: await this.planService.similarGuideFeedback(groupId, parcelNo, step, user.userId) };
  }

  @Get('verification')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: 'Kiểm lại kế hoạch đã lưu: tọa độ qua validator, cân quy đổi tính lại.',
    description:
      'Dành cho Admin (AOFP-575). Chỉ đọc. violations = null khi kiện không có tọa độ 3D để kiểm; formula.matches = cân quy đổi tính lại khớp số đã lưu.',
  })
  async verification(@Param('groupId') groupId: string): Promise<PlanVerificationResponse> {
    return toVerificationResponse(await this.planService.verifyPlan(groupId));
  }

  @Get('parcels/:parcelNo/explanation')
  @Roles(
    UserRole.PACKAGING_STAFF,
    UserRole.WAREHOUSE_STAFF,
    UserRole.SHIPPING_COORDINATOR,
    UserRole.STORE_OWNER,
    UserRole.ADMIN,
  )
  @ApiOperation({
    summary: 'Vì sao chọn thùng/túi của kiện, bằng lời dễ hiểu (AOFP-597).',
    description:
      'Chỉ đọc. Dữ kiện lấy từ kế hoạch đã lưu (vết bộ giải, bảng so sánh thùng, chứng minh); AI chỉ diễn đạt lại, mọi số trong bản AI phải có trong dữ kiện, sai thì trả bản viết sẵn (source = template). Lưu đệm theo phiên bản kế hoạch.',
  })
  async explanation(
    @Param('groupId') groupId: string,
    @Param('parcelNo', ParseIntPipe) parcelNo: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ChoiceExplanationResponse> {
    const plan = await this.planService.getActivePlan(groupId);
    if (!plan) throw new NotFoundException('Nhóm chưa có kế hoạch đóng gói đang hoạt động.');
    this.planService.findParcel(plan, parcelNo);
    const canRecompute =
      ['ready', 'failed', 'rejected'].includes(plan.status) &&
      [UserRole.PACKAGING_STAFF, UserRole.ADMIN].includes(user.role);
    const result = await this.choiceExplanation.explain(plan, parcelNo, { canRecompute });
    if (!result) throw new NotFoundException('Không dựng được giải thích cho kiện này.');
    return { source: result.source, model: result.model, fallbackReason: result.fallback_reason, summary: result.summary, points: result.points };
  }

  @Get('parcels/:parcelNo/alternatives')
  @Roles(
    UserRole.PACKAGING_STAFF,
    UserRole.WAREHOUSE_STAFF,
    UserRole.SHIPPING_COORDINATOR,
    UserRole.STORE_OWNER,
    UserRole.ADMIN,
  )
  @ApiOperation({
    summary: 'Cách xếp khác trong cùng thùng và vì sao không chọn (AOFP-699).',
    description:
      'Chỉ đọc. Dựng từ kiện đã lưu: đè lên hàng dễ vỡ, hàng cứng lên đồ mềm, bớt gập, xoay, lật đối xứng, bỏ vật tư. Mỗi dòng qua validator và luật bậc của bộ giải: verdict = invalid (sai luật) | worse (thua ở bậc tier) | tie (ngang bằng) | better (bộ giải bỏ sót).',
  })
  async alternatives(
    @Param('groupId') groupId: string,
    @Param('parcelNo', ParseIntPipe) parcelNo: number,
  ): Promise<ArrangementAlternativesResponse> {
    const r = await this.planService.arrangementAlternatives(groupId, parcelNo);
    const side = (c: { parcels: number; box_codes: string[]; fill_ratio: number; billable_g: number }): ComparedSideResponse => ({ parcels: c.parcels, boxCodes: c.box_codes, fillRatio: c.fill_ratio, billableG: c.billable_g });
    return {
      prefer: r.prefer,
      proof: r.proof,
      unavailableReason: r.unavailable_reason,
      rows: r.rows.map((x) => ({
        kind: x.kind,
        title: x.title,
        verdict: x.verdict,
        reason: x.reason,
        violationCodes: x.violation_codes,
        fillRatio: x.fill_ratio,
        tier: x.tier,
        box: x.box
          ? {
              code: x.box.code,
              name: x.box.name,
              kind: x.box.kind ?? 'box',
              innerMm: dims(x.box.inner),
              outerMm: dims(x.box.outer),
              cutFromInnerHeightMm: x.box.cut_from?.inner_height_mm ?? null,
            }
          : null,
        placements: x.placements.map((q) => ({
          itemKey: q.item_key,
          sku: q.sku,
          step: q.step,
          x: q.x,
          y: q.y,
          z: q.z,
          dx: q.dx,
          dy: q.dy,
          dz: q.dz,
          orientation: q.orientation,
          folded: q.folded ?? false,
          foldCount: q.folded ? (q.fold_count ?? 1) : 0,
        })),
        failedStep: x.failed_step,
        failedItemKeys: x.failed_item_keys,
      })),
      itemRules: r.item_rules.map((u) => ({
        sku: u.sku,
        quantity: u.quantity,
        productCategory: u.product_category,
        fragile: u.fragile,
        foldable: u.foldable,
        uprightOnly: u.upright_only,
        maxStackLoadG: u.max_stack_load_g,
        minSupportPct: u.min_support_pct,
        foldCount: u.fold_count,
        loadOnTopG: u.load_on_top_g,
        onFloor: u.on_floor,
        onTop: u.on_top,
      })),
      checks: r.checks,
      greedyCompare: r.greedy_compare
        ? { greedy: side(r.greedy_compare.greedy), chosen: side(r.greedy_compare.chosen), verdict: r.greedy_compare.verdict, decidedBy: r.greedy_compare.decided_by }
        : null,
      smallerBoxes: r.smaller_boxes.map((b) => ({
        boxCode: b.box_code,
        boxName: b.box_name,
        innerVolumeMm3: b.inner_volume_mm3,
        itemsVolumeMm3: b.items_volume_mm3,
        maxLoadG: b.max_load_g,
        itemsWeightG: b.items_weight_g,
        longestInnerMm: b.longest_inner_mm,
        longestItemMm: b.longest_item_mm,
        parcels: b.parcels,
        reason: b.reason,
      })),
    };
  }

  @Get('parcels/:parcelNo/guide/trace')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Xem dữ liệu tạo hướng dẫn đóng gói gần nhất của kiện.',
    description: 'Dành cho Admin. Trace trả về null khi chưa tạo hướng dẫn hoặc dữ liệu đã hết hạn lưu trữ.',
  })
  async guideTrace(
    @Param('groupId') groupId: string,
    @Param('parcelNo', ParseIntPipe) parcelNo: number,
  ): Promise<{ trace: GuideTraceResponse | null }> {
    const log = await this.planService.getGuideTrace(groupId, parcelNo);
    return {
      trace: log
        ? {
            source: log.source,
            model: log.model,
            fallbackReason: log.fallback_reason,
            systemPrompt: log.system_prompt,
            userPayload: log.user_payload,
            rawResponse: log.raw_response,
            examplesUsed: log.examples_used,
            exampleRefs: log.example_refs,
            latencyMs: log.latency_ms,
            createdAt: log.created_at,
          }
        : null,
    };
  }

  // ------------------------------------------------------------ phiên đóng gói (05/10/2026)

  @Post('assign')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: 'Giao người đóng (Packaging Staff): auto = ít việc nhất; manual = chỉ định staff_id.' })
  async assign(@Param('groupId') groupId: string, @Body() dto: AssignPackerDto): Promise<{ plan: PackingPlanResponse }> {
    const plan = await this.planService.requireActivePlan(groupId);
    return { plan: await this.present(await this.packerAssignment.assign(plan, dto.mode, dto.staff_id)) };
  }

  @Post('start')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: 'Tương thích kế hoạch approved cũ → packing. Luồng mới approve đã bắt đầu đóng; gọi lại khi packing không thay đổi dữ liệu.' })
  async start(
    @Param('groupId') groupId: string,
    @Body() dto: StartPackingDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ plan: PackingPlanResponse }> {
    return { plan: await this.present(await this.sessionService.start(groupId, dto.expected_version, user.userId)) };
  }

  @Post('parcels/:parcelNo/scan')
  @SkipThrottle()
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Quét món vào kiện (SKU sàn hoặc SKU nội bộ). Sai kiện / quá số món bị chặn. Không cần expected_version; gửi lại cùng client_event_id không đếm 2 lần.',
  })
  async scan(
    @Param('groupId') groupId: string,
    @Param('parcelNo', ParseIntPipe) parcelNo: number,
    @Body() dto: ScanItemDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ plan: PackingPlanResponse; scan: ScanOutcome }> {
    const result = await this.sessionService.scan(groupId, parcelNo, dto, user.userId);
    return { plan: await this.present(result.plan), scan: result.scan };
  }

  @Post('parcels/:parcelNo/confirm-all')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Xác nhận đủ mọi món còn lại của 1 kiện mà không quét từng món (ghi "bypass" + nhật ký). Dùng cho mọi nhóm; 409 PACKING_SCAN_REQUIRED khi cài đặt bắt buộc quét.',
  })
  async confirmParcel(
    @Param('groupId') groupId: string,
    @Param('parcelNo', ParseIntPipe) parcelNo: number,
    @Body() dto: VersionedDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ plan: PackingPlanResponse }> {
    return { plan: await this.present(await this.sessionService.confirmParcel(groupId, parcelNo, dto.expected_version, user.userId)) };
  }

  @Post('parcels/:parcelNo/unscan')
  @SkipThrottle()
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: 'Gỡ 1 lần quét (quét nhầm) — bắt buộc lý do, ghi nhật ký.' })
  async unscan(
    @Param('groupId') groupId: string,
    @Param('parcelNo', ParseIntPipe) parcelNo: number,
    @Body() dto: UnscanItemDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ plan: PackingPlanResponse }> {
    return { plan: await this.present(await this.sessionService.unscan(groupId, parcelNo, dto, user.userId)) };
  }

  @Post('slips-printed')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'AOFP-474 — ghi nhận đã in phiếu đơn hàng (GET /documents/packing-slip/:groupId?parcel=N) cho 1 kiện, hoặc mọi kiện chờ niêm phong khi bỏ trống parcel_no. Chưa ghi nhận thì niêm phong / đóng nhanh trả 409 PACKING_SLIP_NOT_PRINTED.',
  })
  async slipsPrinted(
    @Param('groupId') groupId: string,
    @Body() dto: SlipsPrintedDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ plan: PackingPlanResponse }> {
    return { plan: await this.present(await this.sessionService.markSlipsPrinted(groupId, dto, user.userId)) };
  }

  @Post('parcels/:parcelNo/seal')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Niêm phong + cân 1 kiện: món chưa quét ghi "bypass" (cài đặt require_scan = true thì chặn 409). Trừ thùng/vật tư của kiện. Lệch cân quá ngưỡng → kiện "held" chờ người khác xem lại. Kiện cuối cùng → nhóm packed trong OptiPack.',
  })
  async seal(
    @Param('groupId') groupId: string,
    @Param('parcelNo', ParseIntPipe) parcelNo: number,
    @Body() dto: SealParcelDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ plan: PackingPlanResponse; completed: boolean }> {
    return this.toSessionResponse(await this.sessionService.seal(groupId, parcelNo, dto, user.userId));
  }

  @Post('parcels/:parcelNo/review')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Xem lại kiện lệch cân: accept (người KHÁC người niêm phong), reweigh (cân lại), reopen (mở ra đóng lại, không trừ thùng lần 2).',
  })
  async review(
    @Param('groupId') groupId: string,
    @Param('parcelNo', ParseIntPipe) parcelNo: number,
    @Body() dto: ReviewParcelDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ plan: PackingPlanResponse; completed: boolean }> {
    return this.toSessionResponse(await this.sessionService.review(groupId, parcelNo, dto, user.userId));
  }

  @Post('report-issue')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Báo món hỏng/thiếu/sai lúc đóng: replace = lấy món thay từ kệ ngay; back_to_picking = trả nhóm về lấy hàng (chỉ khi chưa niêm phong kiện nào).',
  })
  async reportIssue(
    @Param('groupId') groupId: string,
    @Body() dto: ReportIssueDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ plan: PackingPlanResponse }> {
    return { plan: await this.present(await this.sessionService.reportIssue(groupId, dto, user.userId)) };
  }

  @Post('parcels/:parcelNo/unseal')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Hoàn tác niêm phong 1 kiện (sealed/held) để đóng lại. Kế hoạch đang đóng: nhân viên đóng gói làm được. Nhóm đã packed (chưa giao): chỉ Admin/Store Owner, nhóm quay về approved_for_packing. Thùng reusable = dùng lại, không trừ lần 2; damaged = mất, niêm phong lại trừ cái mới + ghi hao hụt. Lazada KHÔNG hoàn tác được Pack — response có cảnh báo.',
  })
  async unseal(
    @Param('groupId') groupId: string,
    @Param('parcelNo', ParseIntPipe) parcelNo: number,
    @Body() dto: UnsealParcelDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ plan: PackingPlanResponse; wasPacked: boolean; warnings: string[] }> {
    const { plan, wasPacked } = await this.sessionService.unseal(groupId, parcelNo, dto, user.userId, user.role);
    return {
      plan: await this.present(plan),
      wasPacked,
      warnings: wasPacked
        ? ['Nếu đơn đã được báo "Đã đóng gói" lên sàn thì sàn có thể không hoàn tác — trạng thái trên sàn giữ nguyên.']
        : [],
    };
  }

  @Post('parcels/:parcelNo/unpack')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Tháo kiện của đơn bị hủy sau khi đóng: hàng về đúng ô đã lấy (sổ kho cancel_unpack), thùng còn tốt vào kho tái sử dụng, vật tư chèn khai trong recovered_materials được thu hồi.',
  })
  async unpack(
    @Param('groupId') groupId: string,
    @Param('parcelNo', ParseIntPipe) parcelNo: number,
    @Body() dto: UnpackParcelDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{
    plan: PackingPlanResponse;
    completed: boolean;
    restocked: number;
    withoutLocation: number;
    box: string;
    materials: { code: string; quantity: number; outcome: string }[];
  }> {
    const result = await this.sessionService.unpack(groupId, parcelNo, dto, user.userId);
    return {
      plan: await this.present(result.plan),
      completed: result.completed,
      restocked: result.restocked,
      withoutLocation: result.withoutLocation,
      box: result.box,
      materials: result.materials,
    };
  }

  @Post('finish')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: 'Hoàn tất khi mọi kiện còn giao đã niêm phong nhưng kế hoạch chưa tự sang packed.' })
  async finish(
    @Param('groupId') groupId: string,
    @Body() dto: FinishPackingDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ plan: PackingPlanResponse; completed: boolean }> {
    return this.toSessionResponse(await this.sessionService.finish(groupId, dto.expected_version, user.userId));
  }

  @Post('pack')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Lối tắt: cân cho ĐỦ các kiện chưa niêm phong trong 1 lần (không quét từng món — ghi "bypass"). Kiện lệch cân bị giữ chờ xem lại; hết kiện giữ → nhóm packed trong OptiPack. Bị chặn khi cài đặt require_scan = true.',
  })
  async pack(
    @Param('groupId') groupId: string,
    @Body() dto: PackPlanDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ plan: PackingPlanResponse; completed: boolean }> {
    return this.toSessionResponse(await this.sessionService.quickPack(groupId, dto, user.userId));
  }
}

export interface PackingPlanSummary {
  orderGroupId: string;
  status: string;
  version: number;
  proof: PlanProofLabel | null;
  cpSatPending: boolean;
  parcels: number;
  packagingCostVnd: number;
  failureReason: string | null;
  assignedPackerId: string | null;
  assignedPackerName: string | null; // 22/10/2026
  /** Số kiện theo trạng thái (pending/sealed/held/to_unpack/voided). */
  parcelCounts: Record<string, number>;
}

/** Tóm tắt kế hoạch của nhiều nhóm — bảng "Hàng chờ đóng gói" gọi 1 lần thay vì N lần. */
@ApiTags('Packing plan')
@ApiBearerAuth('JWT-auth')
@Features('packing', 'picking', 'shipping', 'order_groups')
@Controller('packing-plans')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PackingPlansController {
  constructor(
    private readonly planService: PackingPlanService,
    private readonly queueService: PackingQueueService,
  ) {}

  @Get('summary')
  @Roles(
    UserRole.PACKAGING_STAFF,
    UserRole.WAREHOUSE_STAFF,
    UserRole.SHIPPING_COORDINATOR,
    UserRole.STORE_OWNER,
    UserRole.ADMIN,
  )
  @ApiOperation({ summary: 'Tóm tắt kế hoạch đang hoạt động của các nhóm (?group_ids=a,b,c — tối đa 200).' })
  async summary(
    @CurrentUser() user: AuthenticatedUser,
    @Query('group_ids') groupIds = '',
  ): Promise<{ summaries: PackingPlanSummary[]; groups: GroupQueueInfo[] }> {
    const ids = groupIds
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 200);
    const [allPlans, allGroups] = await Promise.all([
      this.planService.listActiveByGroupIds(ids),
      this.queueService.describeGroups(ids),
    ]);
    // Nhân viên đóng gói: bỏ các nhóm đang giao cho người đóng khác.
    const others = new Set(
      user.role === UserRole.PACKAGING_STAFF
        ? allPlans.filter((p) => p.assigned_packer_id && p.assigned_packer_id.toString() !== user.userId).map((p) => p.order_group_id.toString())
        : [],
    );
    const plans = allPlans.filter((p) => !others.has(p.order_group_id.toString()));
    const groups = allGroups.filter((g) => !others.has(g.orderGroupId));
    return {
      groups,
      summaries: plans.map((plan) => {
        const full = toPlanResponse(plan);
        return {
          orderGroupId: full.orderGroupId,
          status: full.status,
          version: full.version,
          proof: full.proof,
          cpSatPending: full.cpSatPending,
          parcels: full.totals.parcels,
          packagingCostVnd: full.totals.packagingCostVnd,
          failureReason: full.failureReason,
          assignedPackerId: full.session.assignedPackerId,
          assignedPackerName: full.session.assignedPackerName,
          parcelCounts: full.session.parcelCounts,
        };
      }),
    };
  }
}

/** Luật đóng gói Store Owner/Admin chỉnh được (05/10/2026). */
@ApiTags('Packing settings & reports')
@ApiBearerAuth('JWT-auth')
@Features('packing', 'picking', 'packaging_rules', 'order_groups')
@Controller('packing')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PackingSettingsController {
  constructor(
    private readonly settingsService: PackingSettingsService,
    private readonly reportService: PackingReportService,
    private readonly feedbackService: PackingFeedbackService,
    private readonly packerAssignment: PackerAssignmentService,
    private readonly guideMemory: PackingGuideMemoryService,
    private readonly estimateService: PackingEstimateService,
  ) {}

  @Get('sku-costs')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @Features('packaging_costs')
  @ApiOperation({
    summary:
      'AOFP-763 — bảng chi phí bao bì theo sản phẩm: mỗi SKU đã đo một dòng, kèm ước tính khi gửi lẻ 1 cái (?page, ?limit ≤ 50, ?category, ?search theo mã SKU). Kết quả lưu tạm, đổi giá / luật / quy cách thì tự tính lại.',
  })
  async skuCosts(@Query() query: SkuCostsQueryDto): Promise<SkuCostPage> {
    return this.estimateService.skuCosts({ page: query.page ?? 1, limit: query.limit ?? 20, category: query.category, search: query.search });
  }

  @Post('estimate')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.WAREHOUSE_STAFF, UserRole.STORE_OWNER, UserRole.ADMIN)
  @Features('packaging_costs', 'inventory') // trang chi phí (chủ shop) + hộp quy cách SKU ở trang Kho
  @ApiOperation({
    summary:
      'AOFP-763 — ước tính tiền bao bì khi gửi các sản phẩm này trong một đơn: bộ giải chạy thử với toàn bộ thùng / túi đang bật (không trừ tồn), trả từng kiện, từng khoản tiền và lý do. Không ghi gì.',
  })
  async estimate(@Body() dto: EstimatePackingDto): Promise<{ estimate: PackingEstimate }> {
    return {
      estimate: await this.estimateService.estimateProducts(dto.items.map((i) => ({ productId: i.product_id, quantity: i.quantity, profile: i.profile }))),
    };
  }

  @Get('staff')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Danh sách Packaging Staff đang hoạt động kèm số kế hoạch đang mở (?q tìm theo tên/email). Dùng cho dropdown giao người đóng (packing-plan/assign) và người xử lý khi từ chối (reject.owner_id).',
  })
  async listPackers(
    @Query('q') q?: string,
  ): Promise<{ staff: { staffId: string; fullName: string; email: string; activeWorkload: number }[] }> {
    return { staff: await this.packerAssignment.listPackers(q) };
  }

  @Get('settings')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Cài đặt đóng gói đang dùng (version null = mặc định trong code).' })
  async getSettings(): Promise<{ settings: ActivePackingSettings }> {
    return { settings: await this.settingsService.get() };
  }

  @Put('settings')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @Features('packaging_rules') // AOFP-335 — sửa cài đặt chỉ theo trang "Quy tắc đóng gói"
  @ApiOperation({ summary: 'Lưu cài đặt mới (tạo version mới, giữ lịch sử). Trường không gửi giữ nguyên.' })
  async updateSettings(
    @Body() dto: UpdatePackingSettingsDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ settings: ActivePackingSettings }> {
    return { settings: await this.settingsService.update(dto, user.userId, user.role) };
  }

  @Get('reports/summary')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @Features('analytics', 'dashboard') // AOFP-335 — trang Báo cáo + Tổng quan, không ngầm theo packaging_rules
  @ApiOperation({
    summary:
      'Hiệu suất đóng gói trong khoảng ngày (?from&to ISO, mặc định 30 ngày; ?staff_id lọc 1 người): thời gian, tỷ lệ lệch cân, duyệt nguyên vẹn, đạt số kiện tối thiểu, quét kiểm, chi phí, theo nhân viên.',
  })
  async report(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('staff_id') staffId?: string,
  ): Promise<{ report: PackingReport }> {
    return { report: await this.reportService.summary(from, to, staffId) };
  }

  @Get('guide-feedback')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @Features('packaging_rules')
  @ApiOperation({
    summary: 'Góp ý của nhân viên về hướng dẫn AI (?unreviewed=true chỉ lấy chưa xem; ?limit ≤ 100).',
  })
  async listGuideFeedback(
    @Query('unreviewed') unreviewed?: string,
    @Query('limit') limit?: string,
  ): Promise<{ items: GuideFeedbackView[]; unreviewed: number }> {
    const n = Math.min(100, Math.max(1, Number.parseInt(limit ?? '30', 10) || 30));
    return this.guideMemory.listFeedback({ unreviewed: unreviewed === 'true', limit: n });
  }

  @Post('guide-feedback/:id/review')
  @Roles(UserRole.ADMIN)
  @Features('packaging_rules')
  @ApiOperation({
    summary:
      'AOFP-490 — Admin duyệt / từ chối góp ý. Duyệt góp ý chọn thùng = bật luật ưu tiên thùng cho bộ giải; ' +
      'duyệt chủ đề khác = lưu ý (note) gửi kèm prompt viết hướng dẫn cho kiện cùng loại sản phẩm. ' +
      'AOFP-772 — đề xuất bước đặt món duyệt được từng phần (approve_steps, approve_order, edited_steps); từ chối phải ghi lý do ở note. Người gửi được báo kết quả.',
  })
  async reviewGuideFeedback(
    @Param('id') id: string,
    @Body() dto: DecideGuideFeedbackDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ ok: true }> {
    const result = await this.guideMemory.decideFeedback(
      id,
      {
        decision: dto.decision,
        note: dto.note ?? null,
        approveSteps: dto.approve_steps,
        approveOrder: dto.approve_order,
        editedSteps: dto.edited_steps?.map((s) => ({ step: s.step, instruction: s.instruction, tip: s.tip ?? null })),
      },
      user.userId,
    );
    if (result === 'missing') throw new NotFoundException('Không tìm thấy góp ý.');
    if (result === 'decided') throw new ConflictException('Góp ý này đã được duyệt hoặc từ chối rồi — tải lại danh sách.');
    if (result === 'reason_required') throw new BadRequestException('Từ chối đề xuất phải ghi lý do.');
    if (result === 'nothing_approved') throw new BadRequestException('Chọn ít nhất một thay đổi để duyệt, hoặc từ chối đề xuất.');
    return { ok: true };
  }

  @Get('guide-feedback/mine')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @Features('packing', 'picking')
  @ApiOperation({ summary: 'AOFP-772 — "Đề xuất của tôi": góp ý và đề xuất của chính người gọi, kèm trạng thái (chờ duyệt, đã duyệt, bị từ chối + lý do).' })
  async myGuideFeedback(@CurrentUser() user: AuthenticatedUser): Promise<{ items: GuideFeedbackView[] }> {
    return { items: await this.guideMemory.listMine(user.userId) };
  }

  @Post('guide-feedback/:id/support')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @Features('packing', 'picking')
  @ApiOperation({ summary: 'AOFP-772 — "+1 Tôi cũng thấy vậy" cho một góp ý. Mỗi người chỉ tính một lần; người gửi không +1 góp ý của chính mình.' })
  async supportGuideFeedback(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser): Promise<{ supportCount: number }> {
    const supportCount = await this.guideMemory.support(id, user.userId);
    if (supportCount === null) throw new NotFoundException('Không tìm thấy góp ý.');
    return { supportCount };
  }

  @Post('guide-feedback/:id/rule')
  @Roles(UserRole.ADMIN)
  @Features('packaging_rules')
  @ApiOperation({ summary: 'AOFP-490 / AOFP-772 — tắt / bật lại luật ưu tiên thùng hoặc luật thứ tự đặt món của 1 góp ý đã duyệt.' })
  async setGuideFeedbackRule(@Param('id') id: string, @Body() dto: FeedbackRuleDto): Promise<{ ok: true }> {
    if (!(await this.guideMemory.setRuleActive(id, dto.active))) {
      throw new NotFoundException('Góp ý này không có luật nào để bật / tắt.');
    }
    return { ok: true };
  }

  @Get('reports/feedback')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @Features('analytics')
  @ApiOperation({
    summary:
      "Vòng phản hồi gom các lần nhân viên làm KHÁC gợi ý (chỉnh tay, từ chối, lệch cân) theo lý do × SKU × thùng và ĐỀ XUẤT việc Admin nên sửa (hồ sơ SKU, danh mục thùng, cài đặt).", description: "?from&to ISO (mặc định 30 ngày); ?min_count số lần tối thiểu để sinh đề xuất (mặc định 3).",
  })
  async feedback(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('min_count') minCount?: string,
  ): Promise<{ report: FeedbackReport }> {
    const parsed = minCount === undefined ? 3 : Number(minCount);
    return { report: await this.feedbackService.report(from, to, Number.isFinite(parsed) ? parsed : 3) };
  }
}
