import { apiRequest } from '../lib/api'
import type {
  AdjustmentReason,
  ArrangementAlternatives,
  ChoiceExplanation,
  PackagingUsageLine,
  PackingBoxSources,
  PackingFeedbackReport,
  PackingGuideTrace,
  PlanVerification,
  PackingPlan,
  PadMaterialType,
  PackingPlanSummary,
  PackingReport,
  PackingSettings,
  PackingStaffMember,
  ParcelReviewReason,
} from '../types/packing-plan'

function groupPath(groupId: string, suffix = ''): string {
  return `/order-groups/${encodeURIComponent(groupId)}/packing-plan${suffix}`
}

/** AOFP-597 — vì sao chọn thùng/túi của kiện, bằng lời (BE lưu đệm theo phiên bản kế hoạch). */
export function getChoiceExplanation(groupId: string, parcelNo: number): Promise<ChoiceExplanation> {
  return apiRequest<ChoiceExplanation>(groupPath(groupId, `/parcels/${String(parcelNo)}/explanation`), { auth: true })
}

/** AOFP-699 — cách xếp khác trong cùng thùng và vì sao không chọn (chỉ đọc). */
export function getArrangementAlternatives(groupId: string, parcelNo: number): Promise<ArrangementAlternatives> {
  return apiRequest<ArrangementAlternatives>(groupPath(groupId, `/parcels/${String(parcelNo)}/alternatives`), { auth: true })
}

export async function getPackingPlan(
  groupId: string,
): Promise<PackingPlan | null> {
  const res = await apiRequest<{ plan: PackingPlan | null }>(groupPath(groupId), {
    auth: true,
  })
  return res.plan ?? null
}

export async function recomputePackingPlan(
  groupId: string,
  expectedVersion?: number,
): Promise<PackingPlan> {
  const res = await apiRequest<{ plan: PackingPlan }>(groupPath(groupId, '/recompute'), {
    method: 'POST',
    auth: true,
    body: expectedVersion != null ? { expected_version: expectedVersion } : {},
  })
  return res.plan
}

export async function approvePackingPlan(
  groupId: string,
  expectedVersion: number,
  overrideReason?: string,
): Promise<PackingPlan> {
  const res = await apiRequest<{ plan: PackingPlan }>(groupPath(groupId, '/approve'), {
    method: 'POST',
    auth: true,
    body: {
      expected_version: expectedVersion,
      ...(overrideReason ? { override_reason: overrideReason } : {}),
    },
  })
  return res.plan
}

export async function undoApprovePackingPlan(
  groupId: string,
  expectedVersion: number,
): Promise<PackingPlan> {
  const res = await apiRequest<{ plan: PackingPlan }>(groupPath(groupId, '/undo-approve'), {
    method: 'POST',
    auth: true,
    body: { expected_version: expectedVersion },
  })
  return res.plan
}

export async function changeParcelBox(
  groupId: string,
  parcelNo: number,
  input: {
    expectedVersion: number
    boxCode: string
    reason: AdjustmentReason
    note?: string
  },
): Promise<PackingPlan> {
  const res = await apiRequest<{ plan: PackingPlan }>(
    groupPath(groupId, `/parcels/${String(parcelNo)}/change-box`),
    {
      method: 'POST',
      auth: true,
      body: {
        expected_version: input.expectedVersion,
        box_code: input.boxCode,
        reason: input.reason,
        ...(input.note ? { note: input.note } : {}),
      },
    },
  )
  return res.plan
}

/** Chuyển một món sang kiện khác (toParcelNo = null: tách ra kiện mới). */
export async function movePlanItem(
  groupId: string,
  parcelNo: number,
  input: { expectedVersion: number; itemKey: string; toParcelNo: number | null; reason: AdjustmentReason; note?: string },
): Promise<PackingPlan> {
  const res = await apiRequest<{ plan: PackingPlan }>(groupPath(groupId, `/parcels/${String(parcelNo)}/move-item`), {
    method: 'POST',
    auth: true,
    body: {
      expected_version: input.expectedVersion,
      item_key: input.itemKey,
      to_parcel_no: input.toParcelNo,
      reason: input.reason,
      ...(input.note ? { note: input.note } : {}),
    },
  })
  return res.plan
}

async function readPlan(
  groupId: string,
  suffix: string,
  body: Record<string, unknown>,
): Promise<PackingPlan> {
  const res = await apiRequest<{ plan: PackingPlan }>(groupPath(groupId, suffix), {
    method: 'POST',
    auth: true,
    body,
  })
  return res.plan
}

export function startPackingSession(
  groupId: string,
  expectedVersion: number,
): Promise<PackingPlan> {
  return readPlan(groupId, '/start', { expected_version: expectedVersion })
}

/** AOFP-474 — ghi nhận đã in phiếu đơn hàng của 1 kiện (bỏ trống = mọi kiện chờ niêm phong). */
export function markSlipsPrinted(groupId: string, expectedVersion: number, parcelNo?: number): Promise<PackingPlan> {
  return readPlan(groupId, '/slips-printed', {
    expected_version: expectedVersion,
    ...(parcelNo !== undefined ? { parcel_no: parcelNo } : {}),
  })
}

/** AOFP-474 — đường dẫn PDF phiếu đơn hàng của 1 kiện (mỗi đơn trong kiện 1 tờ). */
/** AOFP-518 — tem mã nhóm đơn; có `parcelNo` thì chỉ tem của kiện đó (in lúc niêm phong). */
export function groupLabelPath(groupId: string, parcelNo?: number): string {
  const base = `/documents/group-label/${encodeURIComponent(groupId)}`
  return parcelNo == null ? base : `${base}?parcel=${String(parcelNo)}`
}

export function parcelSlipPath(groupId: string, parcelNo: number): string {
  return `/documents/packing-slip/${encodeURIComponent(groupId)}?parcel=${String(parcelNo)}`
}

export function sealParcel(
  groupId: string,
  parcelNo: number,
  expectedVersion: number,
  weightKg: number,
  photoUrls: string[] = [],
): Promise<PackingPlan> {
  return readPlan(groupId, `/parcels/${String(parcelNo)}/seal`, {
    expected_version: expectedVersion,
    weight_kg: weightKg,
    ...(photoUrls.length > 0 ? { photo_urls: photoUrls } : {}),
  })
}

/** AOFP-780 — tồn trước → sau của thùng/túi/vật tư từng kiện dùng (chỉ đọc). */
export async function getPackagingUsage(groupId: string): Promise<PackagingUsageLine[]> {
  const res = await apiRequest<{ lines: PackagingUsageLine[] }>(groupPath(groupId, '/packaging-usage'), { auth: true })
  return res.lines
}

export async function getPackingBoxSources(groupId: string): Promise<PackingBoxSources> {
  return apiRequest<PackingBoxSources>(groupPath(groupId, '/box-sources'), { auth: true })
}

export function reviewParcel(
  groupId: string,
  parcelNo: number,
  input: {
    expectedVersion: number
    action: 'accept' | 'reweigh' | 'reopen'
    reason: ParcelReviewReason
    weightKg?: number
    note?: string
  },
): Promise<PackingPlan> {
  return readPlan(groupId, `/parcels/${String(parcelNo)}/review`, {
    expected_version: input.expectedVersion,
    action: input.action,
    reason: input.reason,
    ...(input.weightKg != null ? { weight_kg: input.weightKg } : {}),
    ...(input.note ? { note: input.note } : {}),
  })
}

export function finishPackingSession(
  groupId: string,
  expectedVersion: number,
): Promise<PackingPlan> {
  return readPlan(groupId, '/finish', { expected_version: expectedVersion })
}

export function unsealParcel(
  groupId: string,
  parcelNo: number,
  input: {
    expectedVersion: number
    reason: AdjustmentReason
    boxCondition: 'reusable' | 'damaged'
    note?: string
  },
): Promise<PackingPlan> {
  return readPlan(groupId, `/parcels/${String(parcelNo)}/unseal`, {
    expected_version: input.expectedVersion,
    reason: input.reason,
    box_condition: input.boxCondition,
    ...(input.note ? { note: input.note } : {}),
  })
}

export function changeParcelBoxInSession(
  groupId: string,
  parcelNo: number,
  input: {
    expectedVersion: number
    boxCode: string
    reason: AdjustmentReason
    oldBoxOutcome: 'unused' | 'damaged'
    note?: string
  },
): Promise<PackingPlan> {
  return readPlan(groupId, `/parcels/${String(parcelNo)}/change-box-in-session`, {
    expected_version: input.expectedVersion,
    box_code: input.boxCode,
    reason: input.reason,
    old_box_outcome: input.oldBoxOutcome,
    ...(input.note ? { note: input.note } : {}),
  })
}

export function reportPackingIssue(
  groupId: string,
  input: {
    expectedVersion: number
    parcelNo: number
    itemKey: string
    issue: 'damaged' | 'missing' | 'wrong_item'
    resolution: 'replace' | 'back_to_picking'
    warehouseId?: string
    note?: string
    /** (13/11/2026) Ảnh món lỗi từ POST /proof-photos, không bắt buộc. */
    photoUrls?: string[]
  },
): Promise<PackingPlan> {
  return readPlan(groupId, '/report-issue', {
    expected_version: input.expectedVersion,
    parcel_no: input.parcelNo,
    item_key: input.itemKey,
    issue: input.issue,
    resolution: input.resolution,
    ...(input.warehouseId ? { warehouse_id: input.warehouseId } : {}),
    ...(input.note ? { note: input.note } : {}),
    ...(input.photoUrls && input.photoUrls.length > 0 ? { photo_urls: input.photoUrls } : {}),
  })
}

export function unpackParcel(
  groupId: string,
  parcelNo: number,
  input: {
    expectedVersion: number
    boxCondition: 'reusable' | 'damaged'
    /** AOFP-332 — vật tư chèn còn dùng lại được. */
    recoveredMaterials?: { code: string; quantity: number }[]
    note?: string
  },
): Promise<PackingPlan> {
  return readPlan(groupId, `/parcels/${String(parcelNo)}/unpack`, {
    expected_version: input.expectedVersion,
    box_condition: input.boxCondition,
    ...(input.recoveredMaterials?.length ? { recovered_materials: input.recoveredMaterials } : {}),
    ...(input.note ? { note: input.note } : {}),
  })
}

export type ReplacementWarehouse = { id: string; code: string; name: string }

/** AOFP-332 — kho để lấy món thay khi báo sự cố (Staff đóng gói không gọi được API kho). */
export async function listReplacementWarehouses(groupId: string): Promise<ReplacementWarehouse[]> {
  const rows = await apiRequest<unknown>(groupPath(groupId, '/replacement-warehouses'), { auth: true })
  return Array.isArray(rows) ? (rows as ReplacementWarehouse[]) : []
}

export async function listPackingPlanSummaries(
  groupIds: string[],
): Promise<PackingPlanSummary[]> {
  if (groupIds.length === 0) return []
  const query = encodeURIComponent(groupIds.slice(0, 200).join(','))
  const res = await apiRequest<{ summaries: PackingPlanSummary[] }>(
    `/packing-plans/summary?group_ids=${query}`,
    { auth: true },
  )
  return res.summaries ?? []
}

export async function listPackingStaff(q?: string): Promise<PackingStaffMember[]> {
  const query = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''
  const res = await apiRequest<{ staff: PackingStaffMember[] }>(`/packing/staff${query}`, {
    auth: true,
  })
  return res.staff ?? []
}

export function assignPacker(
  groupId: string,
  mode: 'auto' | 'manual',
  staffId?: string,
): Promise<PackingPlan> {
  return readPlan(groupId, '/assign', {
    mode,
    ...(mode === 'manual' && staffId ? { staff_id: staffId } : {}),
  })
}

export function requestParcelGuide(
  groupId: string,
  parcelNo: number,
  regenerate = false,
): Promise<PackingPlan> {
  return readPlan(groupId, `/parcels/${String(parcelNo)}/guide`, {
    ...(regenerate ? { regenerate: true } : {}),
  })
}

/** Chấm hướng dẫn của kiện: hữu ích thì thành ví dụ mẫu cho AI. */
export async function rateParcelGuide(
  groupId: string,
  parcelNo: number,
  input: { helpful: boolean; comment?: string },
): Promise<{ plan: PackingPlan; savedAsExample: boolean }> {
  const res = await apiRequest<{ plan: PackingPlan; savedAsExample?: boolean }>(
    groupPath(groupId, `/parcels/${String(parcelNo)}/guide/rating`),
    {
      method: 'POST',
      auth: true,
      body: {
        helpful: input.helpful,
        ...(input.comment?.trim() ? { comment: input.comment.trim() } : {}),
      },
    },
  )
  return { plan: res.plan, savedAsExample: res.savedAsExample === true }
}

/** AOFP-575 — Admin: kiểm lại kế hoạch đã lưu (tọa độ qua validator, cân quy đổi tính lại). */
export function getPlanVerification(groupId: string): Promise<PlanVerification> {
  return apiRequest<PlanVerification>(groupPath(groupId, '/verification'), { auth: true })
}

/** Dữ liệu đã gửi cho AI khi viết hướng dẫn. null khi quá 30 ngày hoặc chưa có. */
export async function getParcelGuideTrace(
  groupId: string,
  parcelNo: number,
): Promise<PackingGuideTrace | null> {
  const res = await apiRequest<{ trace: PackingGuideTrace | null }>(
    groupPath(groupId, `/parcels/${String(parcelNo)}/guide/trace`),
    { auth: true },
  )
  return res.trace ?? null
}

export function backToPicking(
  groupId: string,
  input: {
    expectedVersion: number
    items: { sku: string; quantity: number; restock?: boolean }[]
    note?: string
  },
): Promise<PackingPlan> {
  return readPlan(groupId, '/back-to-picking', {
    expected_version: input.expectedVersion,
    items: input.items.map((item) => ({
      sku: item.sku,
      quantity: item.quantity,
      ...(item.restock ? { restock: true } : {}),
    })),
    ...(input.note ? { note: input.note } : {}),
  })
}

/** AOFP-772 — món và thùng / túi cho màn Cấu hình lại kế hoạch. */
export type ReconfigureOptions = {
  /** `volumeMm3` / `shapesMm`: thể tích và mọi dáng đặt được (dài × rộng × cao theo hướng + mức gập) của món như bộ xếp tính, để ước tỉ lệ lấp đầy và loại thùng món không lọt ngay trên màn hình. */
  items: { orderId: string; platformOrderId: string | null; itemKey: string; sku: string; parcelNo: number | null; shareGroup: string | null; volumeMm3?: number; shapesMm?: number[][]; /** false = món không đi túi niêm phong được (hàng cứng / dễ vỡ). */ mailerOk?: boolean; /** Phần đệm phía dưới (mm) mà lớp lót đáy làm thay cho món này; 0 / thiếu = không. */ padCreditMm?: number }[]
  boxes: { code: string; name: string; kind: 'box' | 'mailer'; sizeCm: number[]; available: number }[]
  /** Vật tư lót đáy kho đang có: loại → độ dày một lớp (mm) theo danh mục. Loại không có ở đây thì kho chưa có vật tư đó. */
  padLayerMm?: Partial<Record<PadMaterialType, number>>
}

export function getReconfigureOptions(groupId: string): Promise<ReconfigureOptions> {
  return apiRequest<ReconfigureOptions>(groupPath(groupId, '/reconfigure-options'), { auth: true })
}

/** AOFP-772 — một cách sửa gom từ các lần cấu hình lại (BE: reconfigure-learning.service.ts). */
export type ReconfigureProposal = {
  id: string
  typeKey: string
  productTypes: string[]
  kind: 'box' | 'order' | 'move' | 'parcel_count'
  from: string
  to: string
  count: number
  userCount: number
  reverseCount: number
  /** Có người sửa ngược lại: chưa thống nhất, không tự thành luật. */
  contested: boolean
  status: 'pending' | 'active' | 'rejected'
  autoEnabled: boolean
  enabledAt: string | null
  lastSeenAt: string
  lastReasonCode: string | null
  lastGroupId: string | null
  /** Chỉ đổi thùng và đổi thứ tự thành luật được. */
  canBecomeRule: boolean
}

async function postReconfigure(groupId: string, body: Record<string, unknown>): Promise<{ plan: PackingPlan; learned: ReconfigureProposal[] }> {
  const res = await apiRequest<{ plan: PackingPlan; learned?: ReconfigureProposal[] }>(groupPath(groupId, '/reconfigure'), { method: 'POST', auth: true, body })
  return { plan: res.plan, learned: res.learned ?? [] }
}

/** AOFP-772 — Admin: cách sửa đang chờ quyết (`pending`) hoặc các luật đang bật (`rules`). */
export async function listReconfigureProposals(view: 'pending' | 'rules'): Promise<ReconfigureProposal[]> {
  return (await apiRequest<{ items: ReconfigureProposal[] }>(`/packing/reconfigure-proposals?view=${view}`, { auth: true })).items
}

/** AOFP-772 — Admin duyệt một cách sửa thành luật, bỏ nó, hoặc tắt một luật đang bật. */
export async function decideReconfigureProposal(id: string, action: 'approve' | 'reject' | 'disable'): Promise<void> {
  await apiRequest(`/packing/reconfigure-proposals/${id}/decision`, { method: 'POST', auth: true, body: { action } })
}

/** Một kiện của bản cấu hình gửi lên BE. `boxCode: 'auto'` = để hệ thống chọn bao bì nhỏ nhất còn trống chứa vừa (AOFP-848). */
/** AOFP-881 — lớp lót đáy người đóng yêu cầu cho một kiện. */
export type PadInput = { materialType: PadMaterialType; layers: number }
export type ReconfigureParcelInput = { boxCode: string; items: { orderId: string; itemKey: string }[]; ordered?: boolean; bottomPad?: PadInput | null }

function parcelBody(p: ReconfigureParcelInput): Record<string, unknown> {
  return {
    box_code: p.boxCode,
    items: p.items.map((i) => ({ order_id: i.orderId, item_key: i.itemKey })),
    ...(p.ordered ? { ordered: true } : {}),
    ...(p.bottomPad ? { bottom_pad: { material_type: p.bottomPad.materialType, layers: p.bottomPad.layers } } : {}),
  }
}

/** AOFP-848 — kết quả xem thử một bản cấu hình: từng kiện vừa hay không, đầy bao nhiêu, tốn bao nhiêu. */
export type ReconfigurePreview = {
  parcels: {
    parcelNo: number
    /** null = để hệ thống chọn mà không bao bì nào chứa vừa. */
    boxCode: string | null
    auto: boolean
    ok: boolean
    message: string | null
    /** Mã lỗi khi `ok` là false (không vừa, hết thùng). */
    code?: string | null
    /** Lời nhắc không chặn lưu: thứ tự đặt người đóng chọn có món đặt trước món đỡ nó. */
    warning?: string | null
    fillRatio: number | null
    estimatedWeightG: number | null
    packagingCostVnd: number | null
    /** Thứ tự đặt món hệ thống tính cho kiện đã xếp được. */
    placing?: { orderId: string; itemKey: string }[]
  }[]
  ok: boolean
  packagingCostVnd: number | null
  currentPackagingCostVnd: number
}

/** AOFP-848 — xếp thử một bản cấu hình, KHÔNG lưu: dùng để thử thoải mái trước khi bấm Lưu. */
/** AOFP-881 — câu người đóng nhờ bằng lời, AI đã dịch sang chỉ dẫn hệ thống áp được (hiện: lót đáy thùng). */
export type ReconfigureInstruction = {
  action: 'set_bottom_pad' | 'remove_bottom_pad' | 'none'
  /** null = mọi kiện thùng carton. */
  parcel_no: number | null
  material_type: PadMaterialType | null
  layers: number | null
  /** Những ý trong câu hệ thống chưa làm được. */
  unsupported: string[]
  model: string
}

/** Không ghi gì: chỉ dịch câu chữ; nơi gọi áp vào bản đang sửa rồi xem thử. */
export function translateReconfigureInstruction(groupId: string, text: string, parcelCount: number): Promise<ReconfigureInstruction> {
  return apiRequest<ReconfigureInstruction>(groupPath(groupId, '/reconfigure-instruction'), { method: 'POST', auth: true, body: { text, parcel_count: parcelCount } })
}

export function previewReconfigure(groupId: string, parcels: ReconfigureParcelInput[]): Promise<ReconfigurePreview> {
  return apiRequest<ReconfigurePreview>(groupPath(groupId, '/reconfigure-preview'), { method: 'POST', auth: true, body: { parcels: parcels.map(parcelBody) } })
}

/**
 * AOFP-772 — cấu hình lại kế hoạch (thay Từ chối + Đóng thủ công): mọi món, mỗi món đúng 1 kiện, mỗi kiện một thùng / túi.
 * BE xếp lại vị trí trong đúng thùng đã chọn; lưu là áp ngay, người sửa tự chấp nhận được.
 */
export function reconfigurePackingPlan(
  groupId: string,
  input: {
    expectedVersion: number
    /** `ordered`: `items` là thứ tự đặt người đóng tự chọn (BE kiểm luật món đỡ đặt trước). */
    parcels: ReconfigureParcelInput[]
    reason: AdjustmentReason
    note?: string
  },
): Promise<{ plan: PackingPlan; learned: ReconfigureProposal[] }> {
  return postReconfigure(groupId, {
    expected_version: input.expectedVersion,
    parcels: input.parcels.map(parcelBody),
    reason: input.reason,
    ...(input.note ? { note: input.note } : {}),
  })
}

export async function getPackingSettings(): Promise<PackingSettings> {
  const res = await apiRequest<{ settings: PackingSettings }>('/packing/settings', {
    auth: true,
  })
  return res.settings
}

export async function updatePackingSettings(
  body: Record<string, unknown>,
): Promise<PackingSettings> {
  const res = await apiRequest<{ settings: PackingSettings }>('/packing/settings', {
    method: 'PUT',
    auth: true,
    body,
  })
  return res.settings
}

export async function getPackingReport(range?: {
  from?: string
  to?: string
}): Promise<PackingReport> {
  const qs = new URLSearchParams()
  if (range?.from) qs.set('from', range.from)
  if (range?.to) qs.set('to', range.to)
  const query = qs.toString()
  const res = await apiRequest<{ report: PackingReport }>(
    `/packing/reports/summary${query ? `?${query}` : ''}`,
    { auth: true },
  )
  return res.report
}

export async function getPackingFeedback(range?: { from?: string; to?: string }): Promise<PackingFeedbackReport> {
  const qs = new URLSearchParams()
  if (range?.from) qs.set('from', range.from)
  if (range?.to) qs.set('to', range.to)
  const query = qs.toString()
  const res = await apiRequest<{ report: PackingFeedbackReport }>(
    `/packing/reports/feedback${query ? `?${query}` : ''}`,
    { auth: true },
  )
  return res.report
}

export type GuideFeedbackTopic = 'wrong_step' | 'unclear' | 'missing_step' | 'too_long' | 'box_choice' | 'other' | 'step_edit'

/** AOFP-772 — câu của một bước đặt món trước và sau khi nhân viên sửa. */
export type StepEdit = {
  step: number
  sku: string
  before: { instruction: string; tip: string | null }
  after: { instruction: string; tip: string | null }
}

export type ProposalReason = 'faster' | 'safer' | 'missing_step' | 'wrong_in_practice' | 'other'

export type GuideFeedbackItem = {
  id: string
  orderGroupId: string
  parcelNo: number
  topic: GuideFeedbackTopic
  comment: string
  /** null = góp ý chọn thùng gửi khi kiện chưa có hướng dẫn. */
  guideSource: 'ai' | 'template' | null
  aiModel: string | null
  guideSummary: string
  stepCount: number
  boxCode: string | null
  steps: { step: number; instruction: string; tip: string | null }[]
  submittedByEmail: string
  createdAt: string | null
  reviewedAt: string | null
  /** AOFP-490 — loại sản phẩm trong kiện; luật thùng áp cho kiện cùng tập loại này. */
  productTypes: string[]
  suggestedBoxCode: string | null
  /** null = chưa duyệt; chỉ 'approved' mới được AI dùng. */
  decision: 'approved' | 'rejected' | null
  /** Lưu ý gửi kèm prompt viết hướng dẫn (góp ý đã duyệt, không phải chọn thùng). */
  aiNote: string | null
  /** Luật ưu tiên thùng / luật thứ tự đang bật (góp ý đã duyệt). */
  ruleActive: boolean
  // ---- AOFP-772 (BE trước lát 3 không trả các trường này)
  /** Góp ý gắn với bước đặt món nào; null = cả kiện. */
  stepNo?: number | null
  stepEdits?: StepEdit[]
  /** Thứ tự đặt món mới (mã món); rỗng = không đổi thứ tự. */
  orderItemKeys?: string[]
  /** Thứ tự mới theo mã loại sản phẩm; rỗng = không thành luật được. */
  orderTypes?: string[]
  reasonCode?: string | null
  approvedSteps?: number[]
  orderApproved?: boolean
  /** Lý do Admin từ chối. */
  decisionNote?: string | null
  supportCount?: number
  supportedByMe?: boolean
}

/** Nhân viên đóng gói góp ý cho 1 kiện; `box_choice` kèm mã thùng thấy hợp hơn (AOFP-490). */
export async function sendGuideFeedback(
  groupId: string,
  parcelNo: number,
  input: { topic: GuideFeedbackTopic; comment: string; suggestedBoxCode?: string; stepNo?: number | null },
): Promise<void> {
  await apiRequest(groupPath(groupId, `/parcels/${String(parcelNo)}/guide/feedback`), {
    method: 'POST',
    auth: true,
    body: {
      topic: input.topic,
      comment: input.comment.trim(),
      ...(input.topic === 'box_choice' && input.suggestedBoxCode ? { suggested_box_code: input.suggestedBoxCode } : {}),
      ...(input.stepNo ? { step_no: input.stepNo } : {}),
    },
  })
}

/** AOFP-772 — đề xuất sửa các bước đặt món của 1 kiện: câu chữ và / hoặc thứ tự đặt. Admin duyệt thì AI mới học. */
export async function sendStepProposal(
  groupId: string,
  parcelNo: number,
  input: { steps: { step: number; instruction: string; tip: string | null }[]; order: string[] | null; reason: ProposalReason; note?: string },
): Promise<void> {
  await apiRequest(groupPath(groupId, `/parcels/${String(parcelNo)}/guide/step-proposal`), {
    method: 'POST',
    auth: true,
    body: {
      ...(input.steps.length > 0 ? { steps: input.steps } : {}),
      ...(input.order ? { order: input.order } : {}),
      reason: input.reason,
      ...(input.note?.trim() ? { note: input.note.trim() } : {}),
    },
  })
}

/** AOFP-772 — góp ý câu chữ đã có cho đúng bước này của kiện cùng loại hàng, nhiều người +1 nhất trước. */
export async function listSimilarFeedback(groupId: string, parcelNo: number, step: number): Promise<GuideFeedbackItem[]> {
  const res = await apiRequest<{ items: GuideFeedbackItem[] }>(groupPath(groupId, `/parcels/${String(parcelNo)}/guide/feedback-similar?step=${String(step)}`), { auth: true })
  return res.items
}

/** AOFP-772 — "+1 Tôi cũng thấy vậy". Trả số người đang ủng hộ. */
export async function supportGuideFeedback(id: string): Promise<number> {
  return (await apiRequest<{ supportCount: number }>(`/packing/guide-feedback/${id}/support`, { method: 'POST', auth: true })).supportCount
}

/** AOFP-772 — "Đề xuất của tôi": góp ý và đề xuất của chính người đang đăng nhập. */
export async function listMyGuideFeedback(): Promise<GuideFeedbackItem[]> {
  return (await apiRequest<{ items: GuideFeedbackItem[] }>('/packing/guide-feedback/mine', { auth: true })).items
}

/** Admin / Chủ shop: góp ý về hướng dẫn AI (mới nhất trước). */
export async function listGuideFeedback(
  opts: { unreviewed?: boolean; limit?: number } = {},
): Promise<{ items: GuideFeedbackItem[]; unreviewed: number }> {
  const params = new URLSearchParams()
  if (opts.unreviewed) params.set('unreviewed', 'true')
  if (opts.limit) params.set('limit', String(opts.limit))
  const query = params.toString()
  return apiRequest(`/packing/guide-feedback${query ? `?${query}` : ''}`, { auth: true })
}

/**
 * AOFP-490 — Admin duyệt / từ chối; `note` = lưu ý cho AI khi duyệt (bỏ trống = dùng nội dung góp ý), lý do khi từ chối.
 * AOFP-772 — đề xuất bước đặt món duyệt từng phần qua `parts`.
 */
export async function decideGuideFeedback(
  id: string,
  decision: 'approved' | 'rejected',
  note?: string,
  parts?: { approveSteps: number[]; approveOrder: boolean; editedSteps?: { step: number; instruction: string; tip: string | null }[] },
): Promise<void> {
  await apiRequest(`/packing/guide-feedback/${id}/review`, {
    method: 'POST',
    auth: true,
    body: {
      decision,
      ...(note?.trim() ? { note: note.trim() } : {}),
      ...(parts ? { approve_steps: parts.approveSteps, approve_order: parts.approveOrder } : {}),
      ...(parts?.editedSteps?.length ? { edited_steps: parts.editedSteps } : {}),
    },
  })
}

/** AOFP-490 — tắt / bật lại luật ưu tiên thùng của góp ý chọn thùng đã duyệt. */
export async function setGuideFeedbackRule(id: string, active: boolean): Promise<void> {
  await apiRequest(`/packing/guide-feedback/${id}/rule`, { method: 'POST', auth: true, body: { active } })
}
