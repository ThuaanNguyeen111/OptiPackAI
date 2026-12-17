import type { PrimitiveSpec } from '../components/packing/scene/primitives'

import { formatDimsMmAsCm, gToKg, mmToCm } from '../utils/units'
/** Khớp response `GET /order-groups/:groupId/packing-plan` — chỉ các field màn đóng gói đang đọc. */

export type PackingMm = {
  lengthMm: number
  widthMm: number
  heightMm: number
}

export type PackingPlanScan = {
  itemKey: string
  sku: string
}

export type PackingOrientation = 'LWH' | 'WLH' | 'LHW' | 'HLW' | 'WHL' | 'HWL'

/** Một món đã xếp trong kiện. Hệ trục BE: x dài, y rộng, z hướng lên; mm. */
export type PackingPlacement = {
  itemKey: string
  sku: string
  /** Thứ tự đặt vào thùng, bắt đầu từ 1. */
  step: number
  x: number
  y: number
  z: number
  /** Kích thước khối chiếm chỗ SAU khi xoay / gập đôi. */
  dx: number
  dy: number
  dz: number
  orientation: PackingOrientation
  /** true = thuật toán đã gập đôi món để vừa thùng nhỏ hơn. */
  folded: boolean
  /** (AOFP-345) Số lần gập: 1 = gập đôi, 2 = gập tư. BE cũ không gửi → coi folded = 1 lần. */
  foldCount?: number
  /** Lớp xếp tính từ đáy (sát đáy = 1). BE cũ không gửi. */
  layer?: number
  /** Kiện gộp nhiều đơn: món này thuộc đơn nào. Kiện 1 đơn = null. */
  orderId?: string | null
}

/** AOFP-352 — ảnh chụp mô hình 3D lúc tính kế hoạch (thư viện /product-models). */
export type PackingItemModel = {
  id: string
  version: number
  source: 'category' | 'upload' | 'primitive'
  kind: 'garment' | 'rigid'
  /** category: đường dẫn tĩnh /models/…; upload: URL Cloudinary. */
  url: string | null
  /** Đợt 2 — file áo trải phẳng không có xương gập: FE tự dựng bước gập. */
  auto_fold?: boolean
  primitive: PrimitiveSpec | null
}

/** Hồ sơ SKU chụp lúc tính kế hoạch — nối với placement theo `sku`. */
export type PackingItemProfile = {
  sku: string
  productCategory: string | null
  zipBagCode: string | null
  zipBagFolded: boolean
  /** null/thiếu = kế hoạch trước thư viện mô hình → dùng mô hình theo loại. */
  model?: PackingItemModel | null
}

/** AOFP-575 — số đếm của bước tìm cách xếp và bước phép đo (be: SolverSearch). */
export type SolverSearch = {
  evaluations: number
  generations: number
  /** Cỡ quần thể BRKGA; null khi vét cạn. */
  populationSize: number | null
  /** Lần thử (đếm từ 1) sinh ra phương án tốt nhất; null khi vét cạn. */
  bestAt: number | null
  improvements: number
  byParcels: { parcels: number; count: number }[]
  incomplete: number
  rejectedByMeasure: number
  openAfterMeasure: number
}

/** AOFP-597 — GET …/parcels/:parcelNo/explanation: vì sao chọn thùng bằng lời. */
export type ChoiceExplanation = {
  /** ai = AI diễn đạt lại (số đã được BE kiểm khớp dữ kiện); template = bản viết sẵn từ số liệu bộ giải. */
  source: 'ai' | 'template'
  model: string | null
  fallbackReason: 'no_api_key' | 'ai_error' | 'ai_invalid_output' | null
  summary: string
  points: { title: string; body: string }[]
}

export type CpSatCheck = { boxes: string[]; status: 'feasible' | 'infeasible' | 'unknown'; wallMs: number }

export type PackingPlanParcel = {
  parcelNo: number
  box: {
    code: string
    name: string
    /** 'mailer' = túi niêm phong. Bản ghi cũ không có = thùng. */
    kind?: 'box' | 'mailer'
    outerMm: PackingMm
    /** Lòng thùng — món đặt theo kích thước này. */
    innerMm?: PackingMm
    /** Thùng đã cắt hạ: chiều cao lòng GỐC (mm); innerMm/outerMm là số sau cắt. null = không cắt. */
    cutFromInnerHeightMm?: number | null
  }
  placements?: PackingPlacement[]
  /** true = kiện nhập tay, không có tọa độ xếp thật — không dựng cảnh 3D. */
  manualLayout?: boolean
  fillRatio?: number
  /** Thùng đầy < 80% vì danh mục thiếu cỡ: lòng thùng nhỏ nhất xếp vừa kiện. null = không có gợi ý. */
  fillHint?: { suggestInnerMm: PackingMm; suggestFill: number } | null
  /** Cân dự kiến của kiện đã đóng: hàng + vỏ thùng/túi + chèn lót. */
  estimatedWeightG: number
  /** Cân được cho qua theo cài đặt đang dùng (g, BE tính). null = không có cân ước tính. */
  allowedWeightG?: { min: number; max: number } | null
  /** Lịch sử cân. Đã có dòng nào thì lần cân sau không điền sẵn ước tính nữa. */
  weighings?: { weightKg: number; kind: string; isAbnormal: boolean }[]
  actualWeightKg: number | null
  /** Cân quy đổi (g) BE tính theo hệ số chia khối của hãng — FE không tự tính lại. */
  volumetricWeightG: number
  /** Cân tính cước (g) = max(cân thật/ước tính, quy đổi) làm tròn bậc hãng — BE tính (AOFP-357). */
  billableWeightG: number
  materials: { name: string; quantity: number; code?: string | null; unit?: string }[]
  shippingCostVnd: number | null
  status: string
  scannedCount?: number
  itemCount?: number
  isAbnormal?: boolean
  scans?: PackingPlanScan[]
  guide?: PackingGuide | null
  /** Bảng so sánh thùng của kiện (05/11/2026). null = kiện nhập tay hoặc tính trước 05/11. */
  boxComparison?: BoxComparison | null
  orderId?: string | null
  recipientName?: string | null
  platformOrderId?: string | null
  /** Kiện gộp: ≥ 2 đơn cùng người nhận trong 1 kiện. Kiện thường có đúng 1 phần tử. */
  orderIds?: string[]
  platformOrderIds?: (string | null)[]
  shareGroup?: string | null
  boxSourceUsed?: 'new' | 'reused' | null
  /** (13/11/2026) Ảnh bằng chứng lúc niêm phong; [] = không chụp. */
  sealPhotoUrls?: string[]
  /** Id người niêm phong (AOFP-331: người này không tự chấp nhận / cân lại kiện lệch cân). */
  sealedBy?: string | null
  /** AOFP-474 — lần in phiếu đơn hàng gần nhất; null = chưa in (BE chặn niêm phong). */
  slipPrintedAt?: string | null
  boxSourceOverride?: {
    source: 'new' | 'reused'
    planned: 'new' | 'reused' | null
    reason: string
    note: string | null
  } | null
}

/** optimal_global: loại mọi phương án tốt hơn bằng điều kiện cần; optimal_in_model: CP-SAT chứng minh; heuristic: chưa chứng minh. */
export type ProofLabel = 'optimal_global' | 'optimal_in_model' | 'heuristic'
export type SolvePreference = 'fewest_parcels' | 'cheapest' | 'lowest_total_vnd' | 'fullest'

/** AOFP-575 — `GET …/packing-plan/verification` (Admin): kiểm lại kế hoạch đã lưu. */
export type PlanVerification = {
  prefer: SolvePreference
  parcels: {
    parcelNo: number
    boxCode: string
    itemCount: number
    /** null = đã kiểm hình học; có chuỗi = lý do không kiểm được. */
    uncheckedReason: string | null
    /** null = không kiểm; [] = hợp lệ. */
    violations: { code: string; itemKey: string | null; message: string }[] | null
    formula: {
      outerMm: PackingMm
      divisor: number
      volumetricG: number
      storedVolumetricG: number
      weightG: number
      weightSource: 'actual' | 'estimated'
      stepG: number
      billableG: number
      matches: boolean
      /** false = kế hoạch cũ chưa lưu hệ số chia lúc tính; divisor là luật hiện tại. */
      ruleSnapshot: boolean
    }
  }[]
}

export type PackingPlan = {
  id: string
  orderGroupId: string
  version: number
  status: string
  /** true khi hồ sơ SKU được đo lại sau lúc tính kế hoạch (chỉ GET trả đúng). */
  profileStale?: boolean
  /** true khi danh mục thùng / vật tư / luật đổi sau lúc tính (chỉ GET trả đúng). */
  catalogStale?: boolean
  /** Các thay đổi danh mục, hiện nguyên văn. */
  catalogChanges?: string[]
  failureReason: string | null
  /** Nhãn chứng minh YẾU NHẤT trong các đơn (cả nhóm chỉ tối ưu khi mọi đơn tối ưu). */
  proof?: ProofLabel | null
  /** Còn đơn đang chờ CP-SAT chứng minh (chạy nền). */
  cpSatPending?: boolean
  solver?: { options: { prefer: SolvePreference } }
  orders: {
    /** Câu giải thích vì sao chọn phương án (BE viết sẵn). */
    explanation?: string[]
    proof?: ProofLabel
    /** Cận dưới số kiện: không phương án nào dùng ít kiện hơn được. */
    lowerBoundParcels?: number
    /** Cách bộ giải tìm: 'exhaustive' (vét cạn) | 'brkga' | 'manual' (xếp tay). */
    strategy?: string
    /** Trạng thái bước CP-SAT: pending | done | skipped | unavailable. */
    cpSat?: string
    /** AOFP-575 — vết bộ giải (tìm + phép đo). null: kế hoạch cũ hoặc đã chỉnh tay. */
    search?: SolverSearch | null
    /** AOFP-575 — CP-SAT kiểm từng tổ hợp còn mở, theo thứ tự (tối đa 50 dòng; tổng ở cpSatChecked). */
    cpSatChecks?: CpSatCheck[]
    cpSatChecked?: number
    overParcelLimit: boolean
    orderId?: string
    platformOrderId?: string | null
    recipientName?: string | null
  }[]
  parcels: PackingPlanParcel[]
  itemProfiles?: PackingItemProfile[]
  totals: {
    parcels: number
    packagingCostVnd: number
    estimatedWeightG: number
  }
  session?: {
    assignedPackerId: string | null
    assignedPackerName?: string | null
  }
  /** (AOFP-322) Từ chối: lý do dạng "MÃ: ghi chú", người + giờ từ chối; null khi chưa từng bị từ chối. */
  rejectedAt?: string | null
  rejectionReason?: string | null
  rejection?: {
    reasonCode: string | null
    rejectedByName?: string | null
    dueAt: string | null
    overdue: boolean
  } | null
}

export type PackingBoxSourceParcel = {
  parcelNo: number
  boxCode: string
  state: string
  reusedAllowed: boolean
  planned: 'new' | 'reused' | null
  forcedNewReason: string | null
  outOfStock: boolean
  used: 'new' | 'reused' | null
}

export type PackingBoxSources = {
  orderGroupId: string
  version: number
  allowReusedForFragile: boolean
  parcels: PackingBoxSourceParcel[]
  stock: { code: string; name: string; qtyNew: number; qtyReused: number; reusable: boolean }[]
}

export type PackingGuide = {
  source: 'ai' | 'template'
  model: string | null
  fallbackReason: string | null
  summary: string
  steps: { step: number; instruction: string; tip: string | null }[]
  /** Đánh giá của người đóng gói. Hướng dẫn AI được chấm hữu ích sẽ thành ví dụ mẫu. */
  rating?: { helpful: boolean; comment: string | null } | null
  /** Số ví dụ mẫu đã gửi kèm cho AI lúc viết. */
  examplesUsed?: number
}

export type BoxComparisonRow = {
  boxCode: string
  boxName: string
  kind: 'box' | 'mailer'
  /** Thùng kiện đang dùng. */
  isChosen: boolean
  /** false = không dùng được, xem verdict. */
  eligible: boolean
  /** Số thùng loại này cần để chứa hết; >1 = phải tách kiện, số liệu là tổng. null = không xếp được / dữ liệu cũ. */
  parcels?: number | null
  /** 1 = tốt nhất theo luật ưu tiên của bộ giải. null khi không dùng được. */
  rank: number | null
  /** 0–10; 0 khi không dùng được. */
  score: number
  criteria: { billable: number; packaging: number; fill: number; handling: number } | null
  billableWeightG: number | null
  packagingCostVnd: number | null
  fillRatio: number | null
  folds: number | null
  estimatedWeightG: number | null
  /** Thùng trống còn lại. null = không xét tồn. */
  available: number | null
  verdict: string
  /** AOFP-348: vì sao xếp sau thùng ngay trên, VD "Xếp sau CTN-005: giá thùng + vật tư …". null/thiếu = hạng 1 / dữ liệu cũ. */
  rankReason?: string | null
}

export type BoxComparison = {
  prefer: SolvePreference
  weights: { billable: number; packaging: number; fill: number; handling: number }
  rows: BoxComparisonRow[]
  /** false = có thùng điểm cao hơn mà xếp sau. */
  scoresConsistent: boolean
  summary: string
  generatedAt: string
}

export type PackingGuideTrace = {
  source: 'ai' | 'template'
  model: string | null
  fallbackReason: string | null
  systemPrompt: string
  /** Chuỗi JSON đúng như đã gửi trong user message. */
  userPayload: string
  /** Nội dung thô model trả. null khi dùng câu mẫu hoặc gọi lỗi. */
  rawResponse: string | null
  examplesUsed: number
  exampleRefs?: unknown
  latencyMs: number | null
  createdAt: string
}

export type PackingPlanSummary = {
  orderGroupId: string
  status: string
  version: number
  parcels: number
  packagingCostVnd: number
  failureReason: string | null
  assignedPackerId: string | null
  assignedPackerName?: string | null
}

export type PackingStaffMember = {
  staffId: string
  fullName: string
  email: string
  activeWorkload: number
  /** Tách theo bước: ready = chờ chấp nhận, approved = chờ đóng, packing = đang đóng. */
  workloadByStatus?: { ready: number; approved: number; packing: number }
  onLeave?: boolean
  onLeaveUntil?: string | null
}

export type PackingSettings = {
  version: number | null
  abnormalWeightThreshold: number
  /** Sàn / trần cho độ lệch cân được phép (g); null = không đặt. Chỉ Admin chỉnh. */
  weightToleranceMinG: number | null
  weightToleranceMaxG: number | null
  fragileCushionMm: number
  defaultPrefer: 'fewest_parcels' | 'cheapest' | 'lowest_total_vnd' | 'fullest'
  maxParcelsPerOrder: number | null
  allowReusedBoxForFragile: boolean
  requireScan: boolean
  /** (13/11/2026) Niêm phong phải kèm ≥ 1 ảnh bằng chứng. */
  requireSealPhoto: boolean
  mailerEnabled: boolean
  mailerMarginWidthMm: number
  mailerMarginLengthMm: number
  mailerMaxThicknessMm: number
  splitMinSavingVnd: number
  estFeeFirstStepVnd: number
  estFeePerExtraStepVnd: number
  /** Phần văn phong system prompt AI hướng dẫn đóng gói đang dùng (đã bù mặc định). */
  guideStylePrompt: string
  guideStylePromptIsDefault: boolean
  /** Lõi cố định trước / sau văn phong — chỉ xem. */
  guidePromptCoreHead: string
  guidePromptCoreTail: string
  guideStylePromptDefault: string
}

/** Khớp GUIDE_STYLE_PROMPT_MAX_LENGTH ở BE. */
export const GUIDE_STYLE_PROMPT_MAX_LENGTH = 4000

export type PackingReport = {
  from: string
  to: string
  groups: number
  orders: number
  parcels: number
  avgWaitMinutes: number | null
  avgPackMinutes: number | null
  heldRate: number | null
  approvedIntactRate: number | null
  minimalParcelRate: number | null
  scanRate: number | null
  /** (13/11/2026) Kiện có ảnh niêm phong / kiện đã niêm phong. */
  sealPhotoRate?: number | null
  packagingCostVnd: number
  issues: { damaged: number; missing: number; wrongItem: number }
  byStaff: {
    staffId: string
    name: string | null
    groups: number
    parcels: number
    avgPackMinutes: number | null
  }[]
}

export type PackingFeedbackReport = {
  from: string
  to: string
  minCount: number
  plans: number
  followedRate: number | null
  adjustedPlans: number
  rejectedPlans: number
  suggestions: { reason: string; count: number; message: string }[]
  waste: { events: number; costVnd: number }
}

export const ADJUSTMENT_REASONS = [
  'PRODUCT_MORE_FRAGILE_THAN_EXPECTED',
  'RECOMMENDED_BOX_NOT_IN_STOCK',
  'ITEM_DIMENSION_WRONG',
  'ITEM_WEIGHT_WRONG',
  'BOX_TOO_TIGHT',
  'BOX_TOO_LOOSE',
  'BOX_SPEC_WRONG',
  'TOO_MANY_PARCELS',
  'ITEM_DAMAGED',
  'OTHER',
] as const

export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number]

export const REJECT_REASONS = [
  ...ADJUSTMENT_REASONS,
  'SPECIAL_PACKING_NEEDED',
  'PLAN_UNREALISTIC',
] as const

export type RejectReason = (typeof REJECT_REASONS)[number]

export const PARCEL_REVIEW_REASONS = [
  'SCALE_ERROR',
  'MATERIALS_HEAVIER',
  'PRODUCT_WEIGHT_WRONG',
  'WRONG_ITEM_INSIDE',
  'OTHER',
] as const

export type ParcelReviewReason = (typeof PARCEL_REVIEW_REASONS)[number]

export const PARCEL_REVIEW_LABELS: Record<
  ParcelReviewReason,
  { vi: string; en: string }
> = {
  SCALE_ERROR: { vi: 'Cân lỗi hoặc đặt lệch', en: 'Scale error' },
  MATERIALS_HEAVIER: {
    vi: 'Vật tư nặng hơn ước tính',
    en: 'Materials heavier than estimated',
  },
  PRODUCT_WEIGHT_WRONG: {
    vi: 'Cân nặng hồ sơ sai',
    en: 'Product weight in the profile is wrong',
  },
  WRONG_ITEM_INSIDE: {
    vi: 'Nghi có món sai trong kiện',
    en: 'Wrong item may be inside',
  },
  OTHER: { vi: 'Khác', en: 'Other' },
}

export const PACKING_REASON_LABELS: Record<
  RejectReason,
  { vi: string; en: string }
> = {
  PRODUCT_MORE_FRAGILE_THAN_EXPECTED: {
    vi: 'Sản phẩm dễ vỡ hơn dự kiến',
    en: 'Product more fragile than expected',
  },
  RECOMMENDED_BOX_NOT_IN_STOCK: {
    vi: 'Thùng đề xuất không có trong kho',
    en: 'Recommended box not in stock',
  },
  ITEM_DIMENSION_WRONG: {
    vi: 'Số đo món hàng sai',
    en: 'Item dimensions are wrong',
  },
  ITEM_WEIGHT_WRONG: {
    vi: 'Cân nặng món hàng sai',
    en: 'Item weight is wrong',
  },
  BOX_TOO_TIGHT: { vi: 'Thùng quá chật', en: 'Box is too tight' },
  BOX_TOO_LOOSE: { vi: 'Thùng quá rộng', en: 'Box is too loose' },
  BOX_SPEC_WRONG: { vi: 'Quy cách thùng sai', en: 'Box spec is wrong' },
  TOO_MANY_PARCELS: { vi: 'Quá nhiều kiện', en: 'Too many parcels' },
  ITEM_DAMAGED: { vi: 'Hàng bị hỏng', en: 'Item is damaged' },
  OTHER: { vi: 'Khác', en: 'Other' },
  SPECIAL_PACKING_NEEDED: {
    vi: 'Cần cách đóng đặc biệt',
    en: 'Needs special packing',
  },
  PLAN_UNREALISTIC: {
    vi: 'Kế hoạch không làm được',
    en: 'Plan is unrealistic',
  },
}

/** " · cắt hạ còn 25 cm (gốc 35 cm)" khi thùng được cắt hạ; '' nếu không. */
export function boxCutNote(box: PackingPlanParcel['box'], vi: boolean): string {
  const from = box.cutFromInnerHeightMm
  if (from == null || !box.innerMm) return ''
  const cm = (mm: number): string => mmToCm(mm).toLocaleString(vi ? 'vi-VN' : 'en-US')
  return vi
    ? ` · cắt hạ còn ${cm(box.innerMm.heightMm)} cm (gốc ${cm(from)} cm)`
    : ` · cut down to ${cm(box.innerMm.heightMm)} cm (from ${cm(from)} cm)`
}

export function outerCm(box: PackingPlanParcel['box']): {
  lengthCm: number
  widthCm: number
  heightCm: number
} {
  return {
    lengthCm: mmToCm(box.outerMm.lengthMm),
    widthCm: mmToCm(box.outerMm.widthMm),
    heightCm: mmToCm(box.outerMm.heightMm),
  }
}

export function planWeightKg(plan: PackingPlan | null): number {
  if (!plan || plan.parcels.length === 0) return 0
  return plan.parcels.reduce((sum, parcel) => {
    if (parcel.actualWeightKg != null && parcel.actualWeightKg > 0) {
      return sum + parcel.actualWeightKg
    }
    return sum + gToKg(parcel.estimatedWeightG)
  }, 0)
}

export interface PlanWeights {
  /** Cân thật (kg): kiện đã cân lấy số cân, chưa cân lấy ước tính. */
  actualKg: number
  /** Có kiện chưa cân → số cân thật là ước tính. */
  actualIsEstimate: boolean
  /** Tổng cân quy đổi (kg) — số BE tính. */
  volumetricKg: number
  /** Tổng cân tính cước (kg) — số BE tính, hãng thu theo số này. */
  billableKg: number
  /** Cân quy đổi lớn hơn cân thật → thùng to so với hàng, phí ship tính theo kích thước. */
  byVolumetric: boolean
  /** Kích thước ngoài từng kiện, "48 × 39 × 30 cm" — hiện thay cho số cân quy đổi (dễ hiểu hơn). */
  boxSizes: string[]
}

/** AOFP-358 — nặng thật · kích thước thùng · tính phí ship theo (thay ô "Thể tích ước tính (CBM)"); chỉ cộng số BE trả. */
export function planWeights(plan: PackingPlan | null): PlanWeights {
  const parcels = plan?.parcels ?? []
  const actualKg = planWeightKg(plan)
  const volumetricKg = gToKg(parcels.reduce((sum, p) => sum + p.volumetricWeightG, 0))
  return {
    actualKg,
    actualIsEstimate: parcels.some((p) => p.actualWeightKg == null || p.actualWeightKg <= 0),
    volumetricKg,
    billableKg: gToKg(parcels.reduce((sum, p) => sum + p.billableWeightG, 0)),
    byVolumetric: volumetricKg > actualKg,
    boxSizes: parcels.map((p) => formatDimsMmAsCm(p.box.outerMm.lengthMm, p.box.outerMm.widthMm, p.box.outerMm.heightMm)),
  }
}
