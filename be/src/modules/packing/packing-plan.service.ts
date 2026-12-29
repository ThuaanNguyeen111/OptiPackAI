import { PackagingStockAlertService } from '../packaging-materials/packaging-stock-alert.service';
import type { MaterialPlanning, MaterialSpec } from '../packaging/engine/types';
import { PAD_MATERIAL_LABELS, PAD_MATERIAL_TYPES, allOnPad, canRestOnPad, easeOnPad, lowerBox, materialsWithoutPad, padCreditMm, padLayerMm, withBottomPad, withMaterials, type BottomPad, type PadMaterialType } from './utils/bottom-pad.util';
import { GroupEventsService } from '../order-groups/group-events.service';
import type { WasteResult } from '../packaging-materials/packaging-materials.service';
import { HttpStatus, Injectable, Logger, type OnModuleInit, Optional } from '@nestjs/common';
import { ProductMaster, ProductMasterDocument } from '../product-master/schemas/product-master.schema';
import { ShippingCarrier, ShippingCarrierDocument } from '../shipping/schemas/shipping-carrier.schema';
import { ShippingSettings, ShippingSettingsDocument } from '../shipping/schemas/shipping-settings.schema';
import { ConfigService } from '@nestjs/config';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { UserRole } from '../../common/enums/user-role.enum';
import type { PackableItem } from '../../common/interfaces/packaging.interface';
import type { PackerConfig } from '../../config/packer.config';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { OrderGroupsService } from '../order-groups/order-groups.service';
import { groupCodeLabel } from '../order-groups/utils/group-code.util';
import { ORD_GROUP_ERROR_CODES } from '../order-groups/order-groups.errors';
import { GroupFulfillmentStatus } from '../order-groups/enums/group-fulfillment-status.enum';
import { PackagingBoxService } from '../packaging/packaging-box.service';
import { PackagingMaterialService } from '../packaging/packaging-material.service';
import { PackagingBagService } from '../packaging/packaging-bag.service';
import { toItemProfiles } from './utils/item-profiles.util';
import { ProductModelsService } from '../product-models/product-models.service';
import { PackingGuideAiService, TRY_SAMPLE_GUIDE_INPUT } from '../packaging/packing-guide-ai.service';
import {
  ALL_ORIENTATIONS,
  DEFAULT_FRAGILE_CUSHION_MM,
  describePackingSteps,
  expandToUnits,
  foldTimes,
  type BoxSpec,
  type ExpandOptions,
  type MailerFitOptions,
  type MailerSpec,
  type Orientation,
  type PackingUnit,
  type Placement,
} from '../packaging/engine';
import {
  CP_SAT_MAX_UNITS,
  DEFAULT_CHARGE_RULE,
  SOLVER_VERSION,
  compareBoxes,
  httpCpSatChecker,
  isFillNote,
  packIntoMailers,
  packInOrder,
  variantsOf,
  solveOrder,
  solveWithMailers,
  upgradeWithCpSat,
  withFreshFillNotes,
  type MailerSolveOptions,
  type FeeEstimate,
  type ChargeRule,
  type CompareBoxesOptions,
  type SolveResult,
  type SolvedParcel,
} from './solver';
import { summarizePlacements, uncutBox } from './solver/objective';
import { runSolveBucket } from './solver/solve-bucket.runner';
import { stockForAlternatives, unitsOfSolved } from './solver/solve-bucket';
import type { BoxComparison } from './solver/box-comparison';
import { PRODUCT_CATEGORY_LABELS, PRODUCT_CATEGORY_VALUES } from '../../common/enums/product-category.enum';
import {
  MAX_CP_SAT_CHECKS_STORED,
  PackingPlan,
  PackingPlanDocument,
  type CpSatState,
  type PlanBoxComparison,
  type PlanOrder,
  type PlanParcel,
  type PlanProofLabel,
} from './schemas/packing-plan.schema';
import { PACKING_ERROR_CODES } from './packing.errors';
import { freshParcelSession, isLiveParcel, renumberParcels, type Plain } from './utils/parcels.util';
import { describeSuggestion } from './utils/stock-suggestion.util';
import {
  bucketAllocations,
  orderIdsOf,
  parcelHasOrder,
  prefixUnits,
  unitsOfParcelFrom,
} from './utils/shared-parcel.util';
import type {
  BackToPickingDto,
  ChangeBoxDto,
  ChangeBoxInSessionDto,
  MoveItemDto, RateGuideDto, RecomputePlanDto, ReconfigureParcelDto, ReconfigurePlanDto, ReconfigurePreviewDto, StepProposalDto } from './dto/packing-plan.dto';
import { editChangesOf, planTotalsOf } from './utils/plan-edit.util';
import { describeOrderViolation, firstOrderViolation, isSameItems, orderByTypes, reorderSteps, typeSequenceOf, unitNamer } from './utils/placement-order.util';
import { PackingProcedureService } from './packing-procedure.service';
import { ReconfigureLearningService, type LearnedChange, type ReconfigureProposalView } from './reconfigure-learning.service';
import { PackingSettingsService } from './packing-settings.service';
import { PackerAssignmentService } from './packer-assignment.service';
import { PackingGuideMemoryService, type GuideFeedbackView, type StepEdit } from './packing-guide-memory.service';
import type { GuideFeedbackTopic } from './schemas/packing-guide-memory.schema';
import { diffCatalog, snapshotCatalog } from './utils/catalog-snapshot.util';
import { type SolvePreference } from './solver/types';
import { kgToGCeil } from '../../common/utils/units';
import { verifyParcel, type ParcelVerification } from './solver/verify-plan';
import {
  arrangementAlternatives,
  brokenRules,
  greedyAlternative,
  hardChecks,
  itemRules,
  MAX_RESOLVE_UNITS,
  otherBoxAlternatives,
  smallerBoxes,
  type ArrangementAlternative,
  type GreedyCompare,
  type HardCheck,
  type ItemRule,
  type SmallerBox,
} from './solver/arrangement-alternatives';

/**
 * Đệm hàng dễ vỡ của 1 kế hoạch (05/10/2026: lấy từ packing_settings lúc tính,
 * chụp vào `solver.options`). Mọi đường dựng lại món của kế hoạch (đổi thùng,
 * chuyển món, hướng dẫn) PHẢI dùng đúng số đã chụp, không dùng cài đặt hiện tại.
 * Kế hoạch trước 05/10 không có trường → 5 mm như trước.
 */
/** AOFP-575 — vết bộ giải để lưu vào kế hoạch (strategy đã có field riêng). */
function searchOf(result: SolveResult): PlanOrder['search'] {
  const s = result.search;
  if (!s) return null;
  return {
    evaluations: s.evaluations,
    generations: s.generations,
    population_size: s.population_size,
    best_at: s.best_at,
    improvements: s.improvements,
    by_parcels: s.by_parcels.map((b) => ({ ...b })),
    incomplete: s.incomplete,
    rejected_by_measure: s.rejected_by_measure,
    open_after_measure: s.open_after_measure,
    funnel: s.funnel.map((f) => ({ ...f })),
    polished: s.polished,
    space: { ...s.space, per_unit: s.space.per_unit.map((u) => ({ ...u })), box_codes: [...s.space.box_codes] },
  };
}

/** AOFP-575 — kết quả CP-SAT từng tổ hợp (giữ tối đa MAX_CP_SAT_CHECKS_STORED dòng đầu, tổng ở cp_sat_checked). */
function cpSatChecksOf(result: SolveResult): Pick<PlanOrder, 'cp_sat_checks' | 'cp_sat_checked'> {
  const checks = result.cp_sat_checks ?? [];
  return {
    cp_sat_checks: checks.slice(0, MAX_CP_SAT_CHECKS_STORED).map((c) => ({ boxes: [...c.boxes], status: c.status, wall_ms: c.wall_ms })),
    cp_sat_checked: checks.length,
  };
}

function unitOptionsOf(plan: { solver: { options: { fragile_cushion_mm?: number } } }): { fragileCushionMm: number } {
  return { fragileCushionMm: plan.solver.options.fragile_cushion_mm ?? DEFAULT_FRAGILE_CUSHION_MM };
}

/** Hạn xử lý kế hoạch bị từ chối (giờ làm việc, 8h-17h, tính cả Thứ 7). */
/** AOFP-772 — kế hoạch cấu hình lại / trả về lấy hàng được ở các trạng thái này (`rejected` chỉ còn ở dữ liệu cũ). */
const RECONFIGURABLE_STATUSES: PackingPlan['status'][] = ['ready', 'failed', 'rejected'];

/** AOFP-848 — `box_code` của kiện khi người đóng để hệ thống tự chọn bao bì nhỏ nhất chứa vừa. */
export const AUTO_BOX = 'auto';
const AUTO_BOX_TRIES = 40;
const AUTO_BOX_TRIES_LARGE = 8;

/**
 * AOFP-848 — dữ liệu danh mục dùng chung cho MỘT lượt xếp các kiện (xem thử / lưu cấu hình): mỗi loại chỉ hỏi cơ sở dữ
 * liệu một lần cho cả lượt thay vì vài lần cho mỗi kiện, nên xem thử trả về nhanh khi người đóng kéo thả liên tục.
 */
interface PackLookups {
  materials: () => Promise<MaterialPlanning>;
  charge: () => Promise<ChargeRule>;
  mailers: () => Promise<MailerSpec[]>;
  boxes: () => Promise<BoxSpec[]>;
  /** Bao bì để hệ thống tự chọn (nhỏ → lớn). */
  containers: () => Promise<PackContainer[]>;
}

/** Gọi `load` đúng một lần, các lần sau dùng lại kết quả. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined;
  return () => (pending ??= load());
}

/**
 * AOFP-881 — vì sao các món không xếp vừa một thùng dù thể tích còn trống: có món không lọt lòng thùng ở mọi hướng và
 * mọi mức gập (nêu món + dáng gọn nhất của nó), hoặc hàng chiếm gần hết thể tích nên không còn chỗ xếp. null = không
 * có lý do cụ thể hơn câu chung.
 */
export function whyNotFit(parcelNo: number, box: BoxSpec, units: PackingUnit[]): string | null {
  const { length_mm: l, width_mm: w, height_mm: h } = box.inner;
  const cm = (mm: number): string => String(Math.round(mm) / 10);
  const head = `Kiện ${String(parcelNo)} (${box.code})`;
  for (const u of units) {
    const shapes = variantsOf(u);
    if (shapes.some((v) => v.dx <= l && v.dy <= w && v.dz <= h)) continue;
    // Dáng gọn nhất: cạnh dài nhất nhỏ nhất (gập hết mức).
    const best = shapes.reduce((a, b) => (Math.max(b.dx, b.dy, b.dz) < Math.max(a.dx, a.dy, a.dz) ? b : a));
    const dims = [best.dx, best.dy, best.dz].sort((a, b) => b - a).map(cm).join(' × ');
    return `${head}: ${u.sku} không lọt lòng thùng ${cm(l)} × ${cm(w)} × ${cm(h)} cm dù đã thử mọi hướng${u.foldable === true ? ' và gập hết mức' : ''} (gọn nhất còn ${dims} cm) — chọn thùng lớn hơn hoặc chuyển món này sang kiện khác.`;
  }
  const goods = units.reduce((sum, u) => sum + u.length_mm * u.width_mm * u.height_mm, 0);
  const fill = goods / (l * w * h);
  if (fill < 0.8) return null;
  // Tỉ lệ thể tích dưới 100% không có nghĩa là xếp vừa: nói rõ còn trống bao nhiêu và vì sao chừng đó không đủ.
  const freeCm3 = Math.max(0, Math.round((l * w * h - goods) / 1000));
  return `${head}: tổng thể tích hàng bằng khoảng ${String(Math.round(fill * 100))}% lòng thùng, tức thùng chỉ còn trống ${String(100 - Math.round(fill * 100))}% (khoảng ${freeCm3.toLocaleString('vi-VN')} cm³). Mỗi món là một khối có hình dạng riêng nên xếp cạnh nhau luôn còn khe hở, chừng đó chỗ trống không đủ — chọn thùng lớn hơn hoặc chuyển bớt món sang kiện khác.`;
}

interface PackContainer {
  code: string;
  mailer: MailerSpec | null;
  box: BoxSpec | null;
}

interface ReconfigureDraft {
  parcelNo: number;
  /** Mã thùng / túi người đóng chọn, hoặc `AUTO_BOX`. */
  boxCode: string;
  units: PackingUnit[];
  owners: Map<string, Types.ObjectId>;
  shareGroup: string | null;
  firstOrderId: Types.ObjectId;
  ordered: boolean;
  /** AOFP-881 — vật tư người đóng tự chọn (thay danh sách luật tính); null = theo luật. */
  materials: { code: string; quantity: number }[] | null;
  /** AOFP-881 — lớp lót đáy người đóng yêu cầu; null = không lót. */
  pad: { material_type: PadMaterialType; layers: number } | null;
}

interface PackedDraft {
  parcelNo: number;
  /** Bao bì đã dùng; kiện `auto` xếp không được thì vẫn là `AUTO_BOX`. */
  boxCode: string;
  auto: boolean;
  parcel: PlanParcel | null;
  error: AppException | null;
  /** Lời nhắc không chặn lưu (thứ tự đặt người đóng chọn chưa đúng luật an toàn). */
  warning: string | null;
}

/** AOFP-848 — kết quả xem thử một bản cấu hình lại (không ghi gì). */
export interface ReconfigurePreview {
  parcels: {
    parcelNo: number;
    /** Bao bì của kiện; null = để hệ thống chọn mà không cái nào vừa. */
    boxCode: string | null;
    auto: boolean;
    ok: boolean;
    message: string | null;
    /** Mã lỗi khi `ok` là false (không vừa, hết thùng, thùng không chứa vừa theo thứ tự tự chọn): nơi hiển thị dựa vào đây để gợi ý đúng lối ra. */
    code: string | null;
    /** Lời nhắc không chặn lưu: thứ tự đặt chưa đúng luật an toàn, hoặc người đóng bỏ vật tư mà luật yêu cầu. */
    warning: string | null;
    /** Vật tư của kiện (không gồm lớp lót đáy) kèm tiền từng dòng: thứ người đóng thấy và sửa được. */
    materials: { code: string | null; name: string; unit: string; quantity: number; costVnd: number }[];
    /** Giá thùng / túi của kiện (đ); null = chưa có giá. */
    boxPriceVnd: number | null;
    fillRatio: number | null;
    estimatedWeightG: number | null;
    packagingCostVnd: number | null;
    /** Thứ tự đặt món của kiện đã xếp được (theo bước): điểm xuất phát hợp lệ khi người đóng muốn tự chọn thứ tự. */
    placing: { orderId: string; itemKey: string }[];
  }[];
  ok: boolean;
  /** Tổng tiền bao bì của bản đang thử; null khi còn kiện chưa xếp được. */
  packagingCostVnd: number | null;
  currentPackagingCostVnd: number;
}

/** AOFP-772 — dữ liệu cho màn Cấu hình lại kế hoạch. */
export interface ReconfigureOptions {
  /**
   * `volumeMm3` / `shapesMm` (AOFP-881): thể tích và mọi dáng đặt được của món (dài × rộng × cao theo từng hướng cho
   * phép và từng mức gập) đúng như bộ xếp tính, gồm đệm hàng dễ vỡ. Màn hình dùng để tự ước tỉ lệ lấp đầy và loại
   * thùng mà món không lọt, không phải gọi máy chủ cho mỗi thùng. `mailerOk` = món đi túi niêm phong được (hàng mềm);
   * kiện có món `false` thì màn hình khoá các lựa chọn túi. `padCreditMm` = phần đệm phía dưới mà lớp lót đáy làm thay
   * cho món này (món dễ vỡ đặt đứng; món khác là 0), để ước tính trên màn hình khớp với bộ xếp.
   */
  items: { orderId: string; platformOrderId: string | null; itemKey: string; sku: string; parcelNo: number | null; shareGroup: string | null; volumeMm3: number; shapesMm: number[][]; mailerOk: boolean; padCreditMm: number }[];
  boxes: { code: string; name: string; kind: 'box' | 'mailer'; sizeCm: number[]; available: number }[];
  /** AOFP-881 — vật tư lót đáy kho đang có: loại → độ dày một lớp (mm, theo danh mục; chưa khai thì mặc định theo loại). Loại không có ở đây thì kho chưa có vật tư đó. */
  padLayerMm: Partial<Record<PadMaterialType, number>>;
  /** AOFP-881 — danh mục vật tư đang dùng, để người đóng thêm / đổi vật tư của kiện. */
  materials: { code: string; name: string; unit: string; priceVnd: number }[];
}

interface Allocation {
  order_id: string;
  platform_order_id: string;
  /** Tên người nhận của đơn (đơn gộp có thể khác tên nhau). */
  recipient_name?: string | null;
  recipient_phone?: string | null;
  /** AOFP-224 — đơn website cùng khóa gộp và cùng người nhận được đóng chung kiện. */
  consolidation_key?: string | null;
  items: PackableItem[];
}

/** `.lean()` không áp default của schema → hãng tạo trước AOFP-224 thiếu weight_step_g. */
interface CarrierChargeFields {
  volumetric_divisor: number;
  weight_step_g?: number;
}

/** Việc CP-SAT chạy nền cho 1 đơn sau khi BRKGA đã ghi kết quả. */
export interface CpSatTask {
  planId: Types.ObjectId;
  revision: number;
  orderId: string;
  units: PackingUnit[];
  result: SolveResult;
  availability: Map<string, number>;
  /** AOFP-224 — cùng luật cước + ưu tiên với lúc giải BRKGA (bỏ qua = mặc định). */
  charge?: ChargeRule;
  fee?: FeeEstimate;
  prefer?: SolvePreference;
  /** AOFP-310 — danh mục có túi niêm phong lúc giải; cần khi tính lại câu lấp đầy sau CP-SAT. */
  hasMailers?: boolean;
  /** Kiện gộp nhiều đơn cùng người nhận: item_key → order_id (thứ tự đơn trong bài). Bỏ qua = 1 đơn `orderId`. */
  owners?: Map<string, string>;
}

/** C6 (14/10/2026) — phương án thùng xếp vừa cho 1 kiện (chưa có phí ship). */
export interface BoxOptionsOfParcel {
  parcelNo: number;
  orderId: string;
  platformOrderId: string | null;
  /** true = kiện đã niêm phong/trừ thùng — đổi thùng phải tháo kiện (chỉ để tham khảo). */
  sealed: boolean;
  current: {
    boxCode: string;
    boxName: string;
    outerMm: { length_mm: number; width_mm: number; height_mm: number };
    estimatedWeightG: number;
    boxPriceVnd: number;
    materialsCostVnd: number;
  };
  options: {
    boxCode: string;
    boxName: string;
    outerMm: { length_mm: number; width_mm: number; height_mm: number };
    estimatedWeightG: number;
    boxPriceVnd: number;
    materialsCostVnd: number;
    available: number;
  }[];
}

/** AOFP-575 — kết quả kiểm lại 1 kiện còn giao của kế hoạch. */
export interface ParcelVerificationResult extends ParcelVerification {
  parcel_no: number;
  box_code: string;
  item_count: number;
  /** Lý do không kiểm được hình học; null = đã kiểm (xem `violations`). */
  unchecked_reason: string | null;
}

export interface PlanVerification {
  prefer: SolvePreference;
  parcels: ParcelVerificationResult[];
}

export interface ComputeOutcome {
  plan: PackingPlanDocument;
  tasks: CpSatTask[];
}

/** AOFP-224 — món đúng dạng của từng đơn (để dựng lại món của 1 kiện, kể cả kiện gộp). */
function expandAllocations(
  allocations: Allocation[],
  options: ExpandOptions,
): { order_id: string; platform_order_id: string; units: PackingUnit[] }[] {
  return allocations.map((a) => ({
    order_id: a.order_id,
    platform_order_id: a.platform_order_id,
    units: expandToUnits(a.items, options),
  }));
}

/** AOFP-224 — kiện gộp nhiều đơn: các đơn trong kiện + chủ từng món (bỏ trống = kiện 1 đơn). */
interface SharedParcelInfo {
  orderIds?: Types.ObjectId[];
  placementOwner?: (itemKey: string) => Types.ObjectId | null;
  shareGroup?: string | null;
}

/** Chủ từng món theo các kiện hiện có: order_id ghi ở món (kiện gộp), không thì đơn chủ của kiện. */
function ownerMapOf(parcels: readonly PlanParcel[]): Map<string, Types.ObjectId> {
  const owners = new Map<string, Types.ObjectId>();
  for (const p of parcels) for (const q of p.placements) owners.set(q.item_key, q.order_id ?? p.order_id);
  return owners;
}

/**
 * AOFP-224 — dựng lại 1 kiện sau khi chỉnh tay (đổi thùng / chuyển món), giữ đúng chủ
 * từng món, danh sách đơn và bài gộp. Đơn chủ = đơn đứng trước trong kế hoạch.
 */
function rebuildParcel(
  solved: SolvedParcel,
  parcelNo: number,
  fragileKeys: ReadonlySet<string>,
  ctx: {
    owners: Map<string, Types.ObjectId>;
    planOrders: readonly { order_id: Types.ObjectId; platform_order_id: string | null }[];
    shareGroup: string | null;
    fallbackOrderId: Types.ObjectId;
  },
): PlanParcel {
  const ownersInParcel = new Set(
    solved.placements.map((q) => (ctx.owners.get(q.item_key) ?? ctx.fallbackOrderId).toString()),
  );
  const ordered = ctx.planOrders.filter((o) => ownersInParcel.has(o.order_id.toString()));
  const primary = ordered[0] ?? { order_id: ctx.fallbackOrderId, platform_order_id: null };
  return toPlanParcel(solved, primary.order_id, primary.platform_order_id, parcelNo, fragileKeys, {
    orderIds: ordered.map((o) => o.order_id),
    placementOwner: ctx.shareGroup !== null ? (key) => ctx.owners.get(key) ?? null : undefined,
    shareGroup: ctx.shareGroup,
  });
}

function toPlanParcel(
  p: SolvedParcel,
  orderId: Types.ObjectId,
  platformOrderId: string | null,
  parcelNo: number,
  fragileKeys: ReadonlySet<string> = new Set(),
  shared: SharedParcelInfo = {},
  comparison: PlanBoxComparison | null = null,
): PlanParcel {
  return {
    ...freshParcelSession(p.placements.some((q) => fragileKeys.has(q.item_key))),
    parcel_no: parcelNo,
    order_id: orderId,
    order_ids: shared.orderIds && shared.orderIds.length > 0 ? shared.orderIds : [orderId],
    share_group: shared.shareGroup ?? null,
    platform_order_id: platformOrderId,
    box: {
      code: p.box.code,
      name: p.box.name,
      kind: p.box.kind ?? 'box',
      inner_mm: { ...p.box.inner },
      outer_mm: { ...p.box.outer },
      tare_g: p.box.tare_g,
      max_load_g: p.box.max_load_g,
      price_vnd: p.box.price_vnd,
      cut_from_inner_height_mm: p.box.cut_from?.inner_height_mm ?? null,
      cut_from_outer_height_mm: p.box.cut_from?.outer_height_mm ?? null,
    },
    placements: p.placements.map((q) => ({
      ...q,
      folded: q.folded === true,
      fold_count: q.fold_count ?? null,
      order_id: shared.placementOwner ? shared.placementOwner(q.item_key) : null,
    })),
    fill_ratio: p.fill_ratio,
    fill_hint: p.fill_hint ? { suggest_inner_mm: { ...p.fill_hint.suggest_inner_mm }, suggest_fill: p.fill_hint.suggest_fill } : null,
    manual_layout: false,
    items_weight_g: p.items_weight_g,
    estimated_weight_g: p.estimated_package_weight_g,
    volumetric_weight_g: p.volumetric_weight_g,
    materials: p.materials.map((m) => ({
      type: m.type,
      code: m.code,
      name: m.name,
      unit: m.unit,
      quantity: m.quantity,
      weight_g: m.weight_g,
      cost_vnd: m.cost_vnd,
    })),
    materials_weight_g: p.materials_weight_g,
    materials_cost_vnd: p.materials_cost_vnd,
    shipping_cost_vnd: null,
    guide: null,
    actual_weight_kg: null,
    is_abnormal: false,
    materials_shortfall: [],
    box_comparison: comparison,
  };
}

/**
 * (05/11/2026) Bảng so sánh thùng của 1 kiện (solver/box-comparison.ts) ở dạng lưu
 * vào `packing_plans`. `units` = món GỐC (chưa gập) của đúng kiện đó.
 */
export function mailerFitOf(s: { mailerMarginWidthMm: number; mailerMarginLengthMm: number; mailerMaxThicknessMm: number }): MailerFitOptions {
  return { widthMarginMm: s.mailerMarginWidthMm, lengthMarginMm: s.mailerMarginLengthMm, maxThicknessMm: s.mailerMaxThicknessMm };
}

function comparisonOf(
  solved: SolvedParcel,
  units: PackingUnit[],
  catalog: BoxSpec[],
  options: CompareBoxesOptions,
): PlanBoxComparison {
  return toPlanComparison(compareBoxes(units, catalog, solved, options));
}

function toPlanComparison(c: BoxComparison): PlanBoxComparison {
  return {
    prefer: c.prefer,
    weights: { ...c.weights },
    rows: c.rows.map((r) => ({ ...r, criteria: r.criteria ? { ...r.criteria } : null })),
    scores_consistent: c.scores_consistent,
    summary: c.summary,
    generated_at: new Date(),
  };
}

function fragileKeysOf(units: PackingUnit[]): Set<string> {
  return new Set(units.filter((u) => u.is_fragile).map((u) => u.item_key));
}

function dimsOf(d: { length_mm: number; width_mm: number; height_mm: number }): {
  length_mm: number;
  width_mm: number;
  height_mm: number;
} {
  return { length_mm: d.length_mm, width_mm: d.width_mm, height_mm: d.height_mm };
}

/**
 * Dựng lại món (theo thứ tự đặt) + tọa độ từ kiện đã lưu; `shaped` = món đã gập như tọa độ ghi.
 * null = tọa độ có món không còn trong phân bổ (dữ liệu cũ).
 */
function restoreStoredParcel(
  p: PlanParcel,
  expanded: ReturnType<typeof expandAllocations>,
): { ordered: PackingUnit[]; shaped: PackingUnit[]; placements: Placement[] } | null {
  // AOFP-881 — kiện có lót: món dễ vỡ đặt đứng đã được bớt phần đệm dưới mà lớp lót làm thay, đúng như lúc xếp.
  const byKey = new Map(easeOnPad(unitsOfParcelFrom(p, expanded), p.bottom_pad?.cushion_credit_mm ?? 0).map((u) => [u.item_key, u]));
  const ordered = p.placements.map((q) => byKey.get(q.item_key)).filter((u): u is PackingUnit => u !== undefined);
  if (ordered.length !== p.placements.length) return null;
  const placements: Placement[] = p.placements.map((q) => ({
    item_key: q.item_key,
    sku: q.sku,
    step: q.step,
    x: q.x,
    y: q.y,
    z: q.z,
    dx: q.dx,
    dy: q.dy,
    dz: q.dz,
    orientation: ALL_ORIENTATIONS.includes(q.orientation as Orientation) ? (q.orientation as Orientation) : 'LWH',
    folded: q.folded,
    ...(q.fold_count != null && q.fold_count > 1 && { fold_count: q.fold_count }),
  }));
  const shaped = ordered.map((u, i) => {
    const q = p.placements[i];
    return q?.folded === true && u.foldable === true ? foldTimes(u, q.fold_count ?? 1) : u;
  });
  return { ordered, shaped, placements };
}

/** Thùng đúng như đã lưu ở kiện (kế hoạch trước 22/12/2026 có thể đã cắt hạ). */
function storedBoxOf(parcel: PlanParcel): BoxSpec {
  const { cut_from_inner_height_mm: cutInner, cut_from_outer_height_mm: cutOuter } = parcel.box;
  return {
    code: parcel.box.code,
    name: parcel.box.name,
    kind: parcel.box.kind ?? 'box',
    // AOFP-881 — toạ độ món tính từ mặt trên lớp lót đáy, nên lòng thùng để kiểm / so sánh thấp đi đúng độ dày lớp lót.
    inner: { ...dimsOf(parcel.box.inner_mm), height_mm: parcel.box.inner_mm.height_mm - (parcel.bottom_pad?.thickness_mm ?? 0) },
    outer: dimsOf(parcel.box.outer_mm),
    tare_g: parcel.box.tare_g,
    max_load_g: parcel.box.max_load_g,
    price_vnd: parcel.box.price_vnd,
    ...(typeof cutInner === 'number' &&
      typeof cutOuter === 'number' && { cut_from: { inner_height_mm: cutInner, outer_height_mm: cutOuter } }),
  };
}

/**
 * ===================================================================
 * Kế hoạch đóng gói (`packing_plans`) — 04/10/2026, đợt 3 làm lại
 * ===================================================================
 * Luồng: nhóm `picked` → compute (BRKGA, đồng bộ, vài trăm ms) ghi kế hoạch
 * `ready` + nhóm `pending_approval` trong 1 transaction → CP-SAT chạy NỀN
 * để nâng nhãn chứng minh (hoặc tìm phương án tốt hơn khi kế hoạch còn
 * `ready`) → người duyệt / chỉnh tay (đổi thùng, chuyển món) / từ chối →
 * `approved` + nhóm `approved_for_packing` → pack (cân từng kiện, trừ tồn)
 * → `packed`. Mọi phương án đều qua validator TS trước khi ghi.
 * ===================================================================
 */
@Injectable()
export class PackingPlanService implements OnModuleInit {
  private readonly logger = new Logger(PackingPlanService.name);

  /** AOFP-765 — nút Chạy thử ở trang Cài đặt AI dùng đúng văn phong + lưu ý đã duyệt như lượt viết hướng dẫn thật. */
  onModuleInit(): void {
    this.guideAi.registerTry(async () => ({
      style_prompt: (await this.settingsService.get()).guideStylePrompt,
      staff_notes: (await this.guideMemory?.pickGuideNotes(TRY_SAMPLE_GUIDE_INPUT.facts.flatMap((f) => f.product_type ?? []))) ?? [],
    }));
  }

  constructor(
    @InjectModel(PackingPlan.name) private readonly planModel: Model<PackingPlanDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly orderGroupsService: OrderGroupsService,
    private readonly boxService: PackagingBoxService,
    private readonly materialService: PackagingMaterialService,
    private readonly bagService: PackagingBagService,
    private readonly guideAi: PackingGuideAiService,
    private readonly notificationsService: NotificationsService,
    private readonly configService: ConfigService,
    private readonly settingsService: PackingSettingsService,
    private readonly packerAssignment: PackerAssignmentService,
    // (23/10/2026) tham số cuối + @Optional để spec cũ dựng service bằng `new` không vỡ.
    @Optional() @InjectModel(ProductMaster.name) private readonly productMasterModel?: Model<ProductMasterDocument>,
    // AOFP-224 (31/10/2026) — đọc luật cân tính cước của hãng mặc định (chỉ đọc; không
    // import ShippingModule vì ShippingModule đã import PackingModule).
    @Optional() @InjectModel(ShippingCarrier.name) private readonly carrierModel?: Model<ShippingCarrierDocument>,
    @Optional()
    @InjectModel(ShippingSettings.name)
    private readonly shippingSettingsModel?: Model<ShippingSettingsDocument>,
    // (05/11/2026) nhật ký dữ liệu gửi AI + ví dụ mẫu đã chấm tốt (thiếu = không ghi, không gửi ví dụ).
    @Optional() private readonly guideMemory?: PackingGuideMemoryService,
    // 08/11/2026 — cảnh báo tồn khi thùng hỏng lúc đóng (hao hụt).
    @Optional() private readonly stockAlerts?: PackagingStockAlertService,
    // AOFP-352 — chụp mô hình 3D của từng SKU vào kế hoạch.
    @Optional() private readonly productModels?: ProductModelsService,
    // AOFP-772 — quy trình mẫu chụp vào hướng dẫn của kiện (thiếu = hướng dẫn không kèm bước thao tác).
    @Optional() private readonly procedures?: PackingProcedureService,
    // AOFP-772 — luật tự học từ các lần cấu hình lại (thiếu = không ghi, không áp).
    @Optional() private readonly learning?: ReconfigureLearningService,
    // AOFP-874 — báo «nhóm vừa đổi» cho việc chạy nền (thao tác qua API đã có interceptor).
    @Optional() private readonly groupEvents?: GroupEventsService,
  ) {}

  /** AOFP-874 — việc chạy nền (tự tính kế hoạch, CP-SAT) vừa ghi kế hoạch của nhóm: báo cho màn đang mở. */
  notifyChanged(groupId: string): void {
    this.groupEvents?.notify(groupId);
  }

  /**
   * AOFP-224 — luật cân tính cước cho bộ giải: hãng mặc định trong shipping_settings,
   * không có thì hãng API (GHN) đang bật, không có nữa thì mặc định GHN (5000 / 500 g).
   */
  async resolveChargeRule(): Promise<ChargeRule> {
    if (!this.carrierModel) return DEFAULT_CHARGE_RULE;
    const settings = this.shippingSettingsModel
      ? await this.shippingSettingsModel.findOne({ key: 'default' }).select('default_carrier_code').lean()
      : null;
    const code = settings?.default_carrier_code ?? null;
    const carrier =
      (code
        ? await this.carrierModel
            .findOne({ code, is_active: true })
            .select('volumetric_divisor weight_step_g')
            .lean<CarrierChargeFields>()
        : null) ??
      (await this.carrierModel
        .findOne({ kind: 'live', is_active: true })
        .sort({ code: 1 })
        .select('volumetric_divisor weight_step_g')
        .lean<CarrierChargeFields>());
    if (!carrier) return DEFAULT_CHARGE_RULE;
    return {
      volumetricDivisor: carrier.volumetric_divisor,
      billingStepG: carrier.weight_step_g ?? DEFAULT_CHARGE_RULE.billingStepG,
    };
  }

  /**
   * AOFP-357 — luật cân tính cước của MỘT kế hoạch: đúng hệ số/bước bộ giải đã dùng lúc tính
   * (solver.inputs); kế hoạch cũ chưa lưu thì lấy luật hãng hiện tại. Xếp lại / đổi thùng /
   * đóng tay đều dùng hàm này để cân quy đổi khớp với phần còn lại của kế hoạch.
   */
  private async chargeOf(plan: Pick<PackingPlan, 'solver'>): Promise<ChargeRule> {
    const inputs = plan.solver.inputs;
    return inputs
      ? { volumetricDivisor: inputs.volumetric_divisor, billingStepG: inputs.billing_step_g }
      : this.resolveChargeRule();
  }

  // ------------------------------------------------------------------ đọc

  /**
   * (23/10/2026) Hồ sơ SKU được xác nhận lại SAU khi kế hoạch được tính → loại hàng/túi trong
   * `itemProfiles` đã cũ. Chỉ xét kế hoạch chưa niêm phong kiện nào (`ready`, `approved`);
   * kế hoạch đang đóng/đã đóng luôn false vì không tính lại được. Chấp nhận báo nhầm khi kho
   * xác nhận lại hồ sơ mà không đổi giá trị. Một truy vấn `$in` cho cả kế hoạch (Rule #16).
   */
  async isProfileStale(plan: PackingPlanDocument): Promise<boolean> {
    if (!this.productMasterModel) return false;
    if (plan.status !== 'ready' && plan.status !== 'approved') return false;
    const skus = plan.item_profiles.map((p) => p.sku);
    if (skus.length === 0 || !plan.created_at) return false;
    const group = await this.orderGroupsService.findOrderGroupById(plan.order_group_id.toString());
    const newer = await this.productMasterModel
      .exists({
        platform: group.platform,
        shop_id: group.shop_id,
        seller_sku: { $in: skus },
        profile_confirmed_at: { $gt: plan.created_at },
      })
      .lean();
    return newer !== null;
  }

  /**
   * (05/11/2026) Danh mục thùng / túi / vật tư / luật vật tư / luật cước đã đổi gì
   * SAU lúc tính kế hoạch (rỗng = không đổi). Chỉ xét kế hoạch `ready`/`approved`
   * có ảnh chụp (`solver.inputs`); bộ giải luôn đọc DB mới nhất ở lần tính sau.
   */
  async catalogChanges(plan: PackingPlanDocument): Promise<string[]> {
    const before = plan.solver.inputs ?? null;
    if (!before || (plan.status !== 'ready' && plan.status !== 'approved')) return [];
    const settings = await this.settingsService.get();
    const [boxes, materials, charge, mailers, rules] = await Promise.all([
      this.boxService.listActiveSpecs(),
      this.materialService.planningData(),
      this.resolveChargeRule(),
      settings.mailerEnabled ? this.boxService.listActiveMailerSpecs() : Promise.resolve([]),
      this.materialService.getActiveRules(),
    ]);
    return diffCatalog(
      before,
      snapshotCatalog({ boxes, mailers, materials: materials.catalog, materialRulesVersion: rules.version, charge }),
    );
  }

  async getActivePlan(groupId: string, session?: ClientSession): Promise<PackingPlanDocument | null> {
    const id = this.objectId(groupId);
    const query = this.planModel.findOne({ order_group_id: id, is_active: true });
    return session ? query.session(session) : query;
  }

  /** Kế hoạch đang hoạt động của nhiều nhóm (cho bảng hàng chờ) — 1 truy vấn `$in`. */
  async listActiveByGroupIds(groupIds: string[]): Promise<PackingPlanDocument[]> {
    const ids = groupIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
    if (ids.length === 0) return [];
    return this.planModel.find({ order_group_id: { $in: ids }, is_active: true });
  }

  async requireActivePlan(groupId: string, session?: ClientSession): Promise<PackingPlanDocument> {
    const plan = await this.getActivePlan(groupId, session);
    if (!plan) {
      throw new AppException(
        PACKING_ERROR_CODES.PLAN_NOT_FOUND,
        'Nhóm đơn này chưa có kế hoạch đóng gói.',
        HttpStatus.NOT_FOUND,
        { groupId },
      );
    }
    return plan;
  }

  // ------------------------------------------------------------------ tính

  /**
   * Tính kế hoạch cho nhóm đang `picked` chưa có kế hoạch hoạt động. Bản ghi
   * `computing` được chèn TRƯỚC (chỉ mục duy nhất theo nhóm) nên 2 lần gọi
   * đồng thời không thể cùng tính 1 nhóm. Lỗi dữ liệu (vd hồ sơ SKU chưa
   * sẵn sàng) → kế hoạch `failed` kèm lý do, giữ nguyên để cron không tính
   * lặp vô hạn; người dùng sửa xong bấm "Tính lại".
   */
  async compute(
    groupId: string,
    options: Pick<RecomputePlanDto, 'exclude_box_codes' | 'prefer'> = {},
  ): Promise<ComputeOutcome> {
    const group = await this.orderGroupsService.findOrderGroupById(groupId);
    if (group.fulfillment_status !== GroupFulfillmentStatus.PICKED) {
      throw new AppException(
        PACKING_ERROR_CODES.WRONG_PLAN_STATUS,
        `Chỉ tính kế hoạch khi nhóm đã lấy hàng xong (picked); hiện tại "${group.fulfillment_status}".`,
        HttpStatus.CONFLICT,
        { groupId, status: group.fulfillment_status },
      );
    }
    const last = await this.planModel
      .findOne({ order_group_id: group._id })
      .sort({ revision: -1 })
      .select('revision assigned_packer_id')
      .lean();
    const settings = await this.settingsService.get();
    const prefer = options.prefer ?? settings.defaultPrefer;
    const exclude = options.exclude_box_codes ?? [];
    const unitOptions = { fragileCushionMm: settings.fragileCushionMm };

    let plan: PackingPlanDocument;
    try {
      plan = await this.planModel.create({
        order_group_id: group._id,
        revision: (last?.revision ?? 0) + 1,
        version: 1,
        is_active: true,
        status: 'computing',
        solver: {
          engine_version: SOLVER_VERSION,
          computation_ms: 0,
          options: { exclude_box_codes: exclude, prefer, fragile_cushion_mm: unitOptions.fragileCushionMm },
        },
      });
    } catch (error: unknown) {
      if (this.isDuplicateKey(error)) {
        throw new AppException(
          PACKING_ERROR_CODES.PLAN_COMPUTING,
          'Nhóm này đang có kế hoạch khác (hoặc đang được tính) — tải lại dữ liệu.',
          HttpStatus.CONFLICT,
          { groupId },
        );
      }
      throw error;
    }

    const started = Date.now();
    try {
      const allocations: Allocation[] = await this.orderGroupsService.allocatePickedItemsToOrders(groupId);
      const [boxes, availability, materials, charge, mailers, rules] = await Promise.all([
        this.boxService.listActiveSpecs(),
        this.boxService.listAvailability({ groupId }),
        this.materialService.planningData(),
        this.resolveChargeRule(),
        // Store Owner/Admin có thể tắt túi niêm phong trong packing_settings.
        settings.mailerEnabled ? this.boxService.listActiveMailerSpecs() : Promise.resolve([]),
        this.materialService.getActiveRules(),
      ]);
      // (05/11/2026) Chụp danh mục đã dùng — GET kế hoạch so với hiện tại để báo `catalogStale`.
      const inputs = snapshotCatalog({
        boxes,
        mailers,
        materials: materials.catalog,
        materialRulesVersion: rules.version,
        charge,
      });
      const mailerOptions: MailerSolveOptions = {
        mailers,
        fit: mailerFitOf(settings),
        splitMinSavingVnd: settings.splitMinSavingVnd,
        fee: { firstStepVnd: settings.estFeeFirstStepVnd, perExtraStepVnd: settings.estFeePerExtraStepVnd },
      };
      // Giải TUẦN TỰ từng đơn, trừ dần thùng còn trống — 2 đơn không giành 1 thùng cuối.
      const remaining = new Map([...availability].map(([code, a]) => [code, a.available]));
      const orders: PlanOrder[] = [];
      const parcels: PlanParcel[] = [];
      const pending: Omit<CpSatTask, 'planId' | 'revision'>[] = [];
      const packer = this.packerConfig();

      // Đơn website cùng người nhận giải CHUNG 1 bài (PACKAGING_STANDARD §8); còn lại mỗi đơn 1 bài.
      for (const bucket of bucketAllocations(allocations, group.platform)) {
        const shared = bucket.length > 1;
        const ownerByKey = new Map<string, Allocation>();
        const units = bucket.flatMap((allocation) => {
          const own = expandToUnits(allocation.items, unitOptions);
          const keyed = shared ? prefixUnits(own, allocation.platform_order_id) : own;
          for (const u of keyed) ownerByKey.set(u.item_key, allocation);
          return keyed;
        });
        const fragileKeys = new Set(units.filter((u) => u.is_fragile).map((u) => u.item_key));
        const stockForOrder = new Map(remaining);
        const solveOptions = { availability: stockForOrder, materials, excludeBoxCodes: exclude, prefer, charge, fee: mailerOptions.fee };
        // AOFP-490 — luật ưu tiên thùng học từ góp ý nhân viên (Admin đã duyệt), cùng tập loại sản phẩm.
        const types = [...new Set(units.map((u) => u.product_category).filter((c): c is string => typeof c === 'string' && c !== ''))];
        // AOFP-772 — không có luật từ góp ý thì xét luật tự học từ các lần cấu hình lại.
        const preference = (await this.guideMemory?.boxPreferenceFor(types)) ?? (await this.learning?.boxRuleFor(types)) ?? null;
        const label = types.map((t) => (isProductCategory(t) ? PRODUCT_CATEGORY_LABELS[t] : t)).join(' + ');
        // AOFP-681 — giải + so sánh thùng + gợi ý kho chạy trong worker thread, không chặn API.
        const { result, comparisons, suggestion } = await runSolveBucket({
          units,
          boxes,
          solveOptions,
          mailerOptions,
          preference: preference ? { boxCode: preference.boxCode, label } : null,
          compare: {
            materials,
            charge,
            fee: mailerOptions.fee,
            prefer,
            excludeBoxCodes: exclude,
            mailers: mailerOptions.mailers,
            mailerFit: mailerOptions.fit,
          },
        });
        for (const p of result.parcels) remaining.set(p.box.code, (remaining.get(p.box.code) ?? 0) - 1);
        const [head] = bucket;
        if (!head) continue;
        const parcelsOfOrder = new Map<string, number>();
        const categoryBySku = new Map(units.map((u) => [u.sku, u.product_category ?? null]));
        for (const [index, p] of result.parcels.entries()) {
          // Đơn chủ = đơn sớm nhất (thứ tự bài) có hàng trong kiện.
          const owners = bucket.filter((a) => p.placements.some((q) => ownerByKey.get(q.item_key) === a));
          const primary = owners[0] ?? head;
          for (const o of owners) parcelsOfOrder.set(o.order_id, (parcelsOfOrder.get(o.order_id) ?? 0) + 1);
          const built = toPlanParcel(p, new Types.ObjectId(primary.order_id), primary.platform_order_id, parcels.length + 1, fragileKeys, {
              orderIds: owners.map((o) => new Types.ObjectId(o.order_id)),
              shareGroup: shared ? head.order_id : null,
              placementOwner: shared
                ? (key) => {
                    const owner = ownerByKey.get(key);
                    return owner ? new Types.ObjectId(owner.order_id) : null;
                  }
                : undefined,
            }, comparisons[index] ? toPlanComparison(comparisons[index]) : null);
          // AOFP-772 — luật thứ tự đặt món học từ đề xuất đã duyệt, cùng tập loại sản phẩm.
          const ruled = await this.orderRuleOf(built.placements, (sku) => categoryBySku.get(sku) ?? null);
          if (ruled) Object.assign(built, ruled);
          parcels.push(built);
        }

        const wantsCpSat =
          result.proof === 'heuristic' &&
          result.unplaced.length === 0 &&
          result.open_candidates.length > 0 &&
          units.length <= (packer?.maxUnits ?? 0);
        const cpSat: CpSatState = !wantsCpSat ? 'skipped' : packer ? 'pending' : 'unavailable';
        const explanation = [...result.explanation];
        if (suggestion) explanation.push(describeSuggestion(suggestion));
        // Audit 20/11/2026 (OPT-2): thùng tạo không nhập giá được lưu 0đ — báo để Admin nhập giá thật.
        const unpriced = [...new Set(result.parcels.filter((p) => !p.box.price_vnd).map((p) => uncutBox(p.box).code))];
        if (unpriced.length > 0) {
          explanation.push(
            `${unpriced.join(', ')} đang ghi giá 0đ — nếu chưa nhập giá thật, Admin nhập ở kho vật tư để so chi phí đúng.`,
          );
        }
        if (shared) {
          explanation.push(
            `Đóng chung kiện ${String(bucket.length)} đơn cùng người nhận (${bucket.map((a) => a.platform_order_id).join(', ')}) — ` +
              'mỗi đơn có phiếu đóng gói riêng trong kiện (PACKAGING_STANDARD §8).',
          );
        }
        const maxUnits = packer?.maxUnits ?? CP_SAT_MAX_UNITS;
        if (result.proof === 'heuristic' && result.unplaced.length === 0 && units.length > maxUnits) {
          explanation.push(
            `Đơn ${String(units.length)} món vượt giới hạn ${String(maxUnits)} món của bước chứng minh CP-SAT. ` +
              `Cận dưới ${String(result.lower_bound_parcels)} kiện chỉ tính theo thể tích, cân và diện tích đáy nên có thể thấp hơn mức xếp được thật — ` +
              `chưa khẳng định được ${String(result.lower_bound_parcels)} kiện là không thể.`,
          );
        }
        if (cpSat === 'unavailable') {
          explanation.push('Service CP-SAT chưa được bật nên chưa kiểm chứng thêm các tổ hợp thùng còn mở.');
        }
        for (const allocation of bucket) {
          const parcelCount = parcelsOfOrder.get(allocation.order_id) ?? 0;
          const overParcelLimit = settings.maxParcelsPerOrder !== null && parcelCount > settings.maxParcelsPerOrder;
          const orderExplanation = [...explanation];
          if (overParcelLimit) {
            orderExplanation.push(
              `Đơn cần ${String(parcelCount)} kiện, vượt mức tối đa ${String(settings.maxParcelsPerOrder)} kiện/đơn trong cài đặt — duyệt phải ghi lý do.`,
            );
          }
          const unplaced = result.unplaced.filter((u) => ownerByKey.get(u.item_key) === allocation);
          const status: PlanOrder['status'] = !shared
            ? result.status
            : unplaced.length === 0
              ? 'ok'
              : parcelCount > 0
                ? 'partial'
                : 'no_fit';
          orders.push({
            order_id: new Types.ObjectId(allocation.order_id),
            platform_order_id: allocation.platform_order_id,
            recipient_name: allocation.recipient_name ?? null,
            status,
            unplaced: unplaced.map((u) => ({ item_key: u.item_key, code: u.code, reason: u.reason })),
            proof: result.proof,
            lower_bound_parcels: shared ? Math.min(result.lower_bound_parcels, parcelCount) : result.lower_bound_parcels,
            explanation: orderExplanation,
            strategy: result.strategy,
            search: searchOf(result),
            cp_sat_checks: [],
            cp_sat_checked: 0,
            cp_sat: cpSat,
            stock_suggestion: suggestion,
            over_parcel_limit: overParcelLimit,
          });
        }
        if (cpSat === 'pending')
          pending.push({
            orderId: head.order_id,
            units,
            result,
            availability: stockForOrder,
            charge,
            fee: mailerOptions.fee,
            prefer,
            hasMailers: mailers.length > 0,
            owners: shared ? new Map([...ownerByKey].map(([key, a]) => [key, a.order_id])) : undefined,
          });
      }

      const zipBags = await this.bagService.list(true);
      const planItems = allocations.flatMap((a) => a.items);
      const modelSnapshots = this.productModels
        ? await this.productModels.snapshots(planItems.map((i) => (i.model_id ? new Types.ObjectId(i.model_id.toString()) : null)))
        : new Map();
      const saved = await this.runInTransaction(async (session) => {
        const updated = await this.planModel.findOneAndUpdate(
          { _id: plan._id, status: 'computing' },
          {
            $set: {
              status: 'ready',
              orders,
              parcels: renumberParcels(parcels, orders.map((o) => o.order_id)),
              item_profiles: toItemProfiles(planItems, zipBags, modelSnapshots),
              'solver.computation_ms': Date.now() - started,
              'solver.inputs': inputs,
            },
          },
          { session, returnDocument: 'after' },
        );
        if (!updated) throw this.versionConflict(groupId);
        const fresh = await this.orderGroupsService.findOrderGroupById(groupId);
        await this.orderGroupsService.transitionFulfillmentStatus(
          groupId,
          GroupFulfillmentStatus.PENDING_APPROVAL,
          fresh.__v,
          session,
        );
        return updated;
      });

      await this.clearPackingBlock(groupId);
      // Giao người đóng: giữ người của lần tính trước (tính lại), không thì người ít việc nhất.
      const assigned = await this.packerAssignment.assignOnReady(saved._id, last?.assigned_packer_id ?? null);
      await this.notifyPendingPlan(groupId, assigned ?? saved);
      this.logger.log(
        `Kế hoạch đóng gói nhóm ${groupId} (lần ${String(saved.revision)}): ${String(saved.orders.length)} đơn, ${String(saved.parcels.length)} kiện, ${String(Date.now() - started)} ms.`,
      );
      return {
        plan: assigned ?? saved,
        tasks: pending.map((t) => ({ ...t, planId: saved._id, revision: saved.revision })),
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      await this.planModel.updateOne(
        { _id: plan._id, status: 'computing' },
        { $set: { status: 'failed', failure_reason: message } },
      );
      this.logger.warn(`Tính kế hoạch nhóm ${groupId} thất bại: ${message}`);
      if (error instanceof AppException && error.errorCode === ORD_GROUP_ERROR_CODES.PACKAGING_PROFILE_NOT_READY) {
        await this.recordPackingBlock(groupId, error.details ?? {});
      }
      throw error;
    }
  }

  /**
   * 22/10/2026 — nhóm kẹt vì SKU chưa đo: ghi lên nhóm đơn (FE hiện đúng nhóm + SKU cần đo)
   * và báo Admin + Store Owner MỘT lần. Kế hoạch `failed` giữ nguyên nên cron không tính
   * lặp; kho đo xong SKU → ProductMasterService tự gỡ kế hoạch failed để cron tính lại.
   */
  private async recordPackingBlock(groupId: string, details: Record<string, unknown>): Promise<void> {
    try {
      const skus = Array.isArray(details.skus)
        ? details.skus.filter((s): s is string => typeof s === 'string')
        : typeof details.sku === 'string'
          ? [details.sku]
          : [];
      const reason = details.reason === 'missing_product_master' ? 'missing_product_master' : 'needs_measurement';
      const newlyBlocked = await this.orderGroupsService.markPackingBlocked(groupId, reason, skus);
      if (!newlyBlocked) return;
      const list = skus.join(', ') || 'không rõ';
      const common = {
        type: NotificationType.PACKING_BLOCKED,
        severity: 'warning' as const,
        title: `Nhóm đơn ${await this.groupCodeOf(groupId)} chưa đóng gói được: SKU chưa đo`,
        message:
          reason === 'missing_product_master'
            ? `SKU ${list} chưa có hồ sơ sản phẩm. Đồng bộ catalog rồi xác nhận số đo ở Cấu hình kho → Sản phẩm.`
            : `SKU ${list} chưa có số đo kho xác nhận. Vào Cấu hình kho → Sản phẩm → lọc "Chưa đo" → Xác nhận số đo; hệ thống tự tính lại kế hoạch.`,
        relatedEntityType: 'order_group',
        relatedEntityId: groupId,
      };
      await this.safeNotify({ ...common, recipientRole: UserRole.ADMIN });
      await this.safeNotify({ ...common, recipientRole: UserRole.STORE_OWNER });
    } catch (error: unknown) {
      this.logger.warn(
        `Ghi nhóm ${groupId} kẹt đóng gói thất bại: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** 22/10/2026 — kế hoạch đã tính được → xoá cờ kẹt (best-effort). */
  private async clearPackingBlock(groupId: string): Promise<void> {
    try {
      await this.orderGroupsService.clearPackingBlocked(groupId);
    } catch (error: unknown) {
      this.logger.warn(
        `Xoá cờ kẹt đóng gói nhóm ${groupId} thất bại: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * Tính lại có điều kiện (loại trừ thùng / đổi ưu tiên). Thay kế hoạch hiện
   * tại (ready / failed / rejected) bằng lần tính mới; nhóm đang chờ duyệt
   * quay về `picked` trong cùng transaction rồi tính ngay.
   */
  async recompute(groupId: string, dto: RecomputePlanDto): Promise<ComputeOutcome> {
    const current = await this.getActivePlan(groupId);
    if (current) {
      if (!['ready', 'failed', 'rejected'].includes(current.status)) {
        throw this.wrongStatus(groupId, current.status, 'tính lại');
      }
      if (dto.expected_version !== current.version) throw this.versionConflict(groupId);
      await this.runInTransaction(async (session) => {
        const superseded = await this.planModel.updateOne(
          { _id: current._id, version: current.version, is_active: true },
          {
            $set:
              current.status === 'rejected'
                ? { is_active: false, status: 'superseded', rejection_resolution: 'recompute', rejection_resolved_at: new Date() }
                : { is_active: false, status: 'superseded' },
          },
          { session },
        );
        if (superseded.matchedCount === 0) throw this.versionConflict(groupId);
        const group = await this.orderGroupsService.findOrderGroupById(groupId);
        if (group.fulfillment_status === GroupFulfillmentStatus.PENDING_APPROVAL) {
          await this.orderGroupsService.transitionFulfillmentStatus(
            groupId,
            GroupFulfillmentStatus.PICKED,
            group.__v,
            session,
          );
        }
      });
    }
    return this.compute(groupId, dto);
  }

  // ------------------------------------------------------------------ duyệt / từ chối

  async approve(
    groupId: string,
    expectedVersion: number,
    userId: string,
    overrideReason?: string,
  ): Promise<PackingPlanDocument> {
    const plan = await this.requireActivePlan(groupId);
    this.assertStatus(plan, 'ready', 'duyệt');
    if (plan.version !== expectedVersion) throw this.versionConflict(groupId);
    // AOFP-772 — kế hoạch đã cấu hình lại do chính người sửa chấp nhận được (BR-05 bỏ vế "người khác duyệt").
    const unresolved = plan.orders.filter((o) => o.status === 'partial' || o.status === 'no_fit');
    if (unresolved.length > 0) {
      throw new AppException(
        PACKING_ERROR_CODES.HAS_UNPLACED,
        `Còn ${String(unresolved.length)} đơn chưa xếp hết món — chỉnh tay hoặc tính lại trước khi duyệt.`,
        HttpStatus.CONFLICT,
        { groupId, orderIds: unresolved.map((o) => o.order_id.toString()) },
      );
    }
    const overLimit = plan.orders.filter((o) => o.over_parcel_limit);
    const reason = overrideReason?.trim() ?? '';
    if (overLimit.length > 0 && reason.length < 3) {
      throw new AppException(
        PACKING_ERROR_CODES.PARCEL_LIMIT_EXCEEDED,
        `Có ${String(overLimit.length)} đơn vượt số kiện tối đa trong cài đặt — ghi lý do (override_reason) để duyệt.`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        { groupId, orderIds: overLimit.map((o) => o.order_id.toString()) },
      );
    }
    await this.orderGroupsService.assertHasActiveOrders(groupId);
    // AOFP-338 F-47 — web ẩn nút khi kế hoạch cũ / hết thùng; BE cũng phải chặn (gọi API thẳng, app mobile).
    const catalogChanges = await this.catalogChanges(plan);
    if (catalogChanges.length > 0 || (await this.isProfileStale(plan))) {
      throw new AppException(
        PACKING_ERROR_CODES.PLAN_STALE,
        'Hồ sơ hàng hoặc danh mục bao bì đã đổi sau lúc tính kế hoạch — tính lại trước khi chấp nhận.',
        HttpStatus.CONFLICT,
        { groupId, catalogChanges },
      );
    }
    for (const code of new Set(plan.parcels.map((p) => p.box.code))) {
      const first = plan.parcels.find((p) => p.box.code === code);
      if (first) await this.assertBoxInStock(plan, code, first.parcel_no);
    }
    return this.runInTransaction(async (session) => {
      const now = new Date();
      const actorId = new Types.ObjectId(userId);
      const updated = await this.planModel.findOneAndUpdate(
        { _id: plan._id, version: expectedVersion, status: 'ready', is_active: true },
        {
          $set: {
            status: 'packing',
            approved_by: actorId,
            approved_at: now,
            packing_started_by: actorId,
            packing_started_at: now,
            approve_override_reason: overLimit.length > 0 ? reason : null,
          },
          $push: {
            activity: {
              kind: 'start',
              parcel_no: null,
              detail: 'Chấp nhận kế hoạch và bắt đầu đóng gói',
              reason: null,
              by: actorId,
              at: now,
            },
          },
          $inc: { version: 1 },
        },
        { session, returnDocument: 'after' },
      );
      if (!updated) throw this.versionConflict(groupId);
      const group = await this.orderGroupsService.findOrderGroupById(groupId);
      await this.orderGroupsService.transitionFulfillmentStatus(
        groupId,
        GroupFulfillmentStatus.APPROVED_FOR_PACKING,
        group.__v,
        session,
      );
      return updated;
    });
  }

  async undoApprove(groupId: string, expectedVersion: number, userId: string): Promise<PackingPlanDocument> {
    return this.runInTransaction(async (session) => {
      const plan = await this.requireActivePlan(groupId, session);
      if (plan.version !== expectedVersion) throw this.versionConflict(groupId);
      if (plan.status !== 'packing' && plan.status !== 'approved') {
        throw this.wrongStatus(groupId, plan.status, 'hoàn tác chấp nhận');
      }
      const group = await this.orderGroupsService.findOrderGroupById(groupId, session);
      if (group.fulfillment_status !== GroupFulfillmentStatus.APPROVED_FOR_PACKING) {
        throw this.wrongStatus(groupId, group.fulfillment_status, 'hoàn tác chấp nhận');
      }
      await this.orderGroupsService.assertHasActiveOrders(groupId);
      // Mở niêm phong có thể xóa box_consumed/sealed_at, nhưng vẫn phải chặn quay lại.
      const blocked = plan.parcels.filter(
        (p) => p.status !== 'pending' || p.box_consumed || p.sealed_at !== null || p.weighings.length > 0,
      );
      if (blocked.length > 0 || plan.adjustments.some((a) => a.kind === 'unseal')) {
        throw new AppException(
          PACKING_ERROR_CODES.UNDO_APPROVE_NOT_ALLOWED,
          'Chỉ quay lại chờ chấp nhận khi chưa từng niêm phong kiện nào và không có kiện phải tháo.',
          HttpStatus.CONFLICT,
          { groupId, parcelNos: blocked.map((p) => p.parcel_no) },
        );
      }
      const clearedScans = plan.parcels.reduce((count, p) => count + p.scans.length, 0);
      const updated = await this.planModel.findOneAndUpdate(
        { _id: plan._id, version: expectedVersion, status: plan.status, is_active: true },
        {
          $set: {
            status: 'ready',
            approved_by: null,
            approved_at: null,
            packing_started_by: null,
            packing_started_at: null,
            approve_override_reason: null,
            pack_mode: null,
            parcels: plan.parcels.map((p) => ({ ...this.plain(p), scans: [] })),
          },
          $push: {
            activity: {
              kind: 'undo_approve',
              parcel_no: null,
              detail: `Hoàn tác chấp nhận đóng gói; xóa ${String(clearedScans)} lượt quét`,
              reason: null,
              by: new Types.ObjectId(userId),
              at: new Date(),
            },
          },
          $inc: { version: 1 },
        },
        { session, returnDocument: 'after' },
      );
      if (!updated) throw this.versionConflict(groupId);
      await this.orderGroupsService.transitionFulfillmentStatus(
        groupId,
        GroupFulfillmentStatus.PENDING_APPROVAL,
        group.__v,
        session,
      );
      return updated;
    });
  }

  /**
   * TRẢ VỀ LẤY HÀNG (09/10/2026; AOFP-772: gọi thẳng khi kế hoạch chờ chấp nhận hoặc tính lỗi, không qua từ chối).
   * Các món khai báo bị rút khỏi số "đã lấy" của lượt hiện tại (món hỏng loại bỏ; món lấy nhầm `restock: true`
   * cộng lại đúng ô), kế hoạch thành `superseded`, nhóm về `picking`. Kho chỉ cần quét bù đúng số món đã rút
   * rồi xác nhận lấy xong — cron tự tính kế hoạch mới. Tất cả trong 1 transaction.
   */
  async backToPicking(groupId: string, dto: BackToPickingDto, userId: string): Promise<PackingPlanDocument> {
    const plan = await this.requireActivePlan(groupId);
    if (!RECONFIGURABLE_STATUSES.includes(plan.status)) throw this.wrongStatus(groupId, plan.status, 'trả về lấy hàng');
    if (plan.version !== dto.expected_version) throw this.versionConflict(groupId);

    const picked = new Map<string, number>();
    for (const a of await this.orderGroupsService.allocatePickedItemsToOrders(groupId)) {
      for (const item of a.items) picked.set(item.sku, (picked.get(item.sku) ?? 0) + item.quantity);
    }
    const wanted = new Map<string, { remove: number; restock: number }>();
    for (const line of dto.items) {
      const cur = wanted.get(line.sku) ?? { remove: 0, restock: 0 };
      if (line.restock) cur.restock += line.quantity;
      else cur.remove += line.quantity;
      wanted.set(line.sku, cur);
    }
    for (const [sku, w] of wanted) {
      const have = picked.get(sku) ?? 0;
      if (w.remove + w.restock > have) {
        throw new AppException(
          PACKING_ERROR_CODES.BACK_TO_PICKING_INVALID,
          have === 0
            ? `SKU "${sku}" không có trong hàng đã lấy của nhóm.`
            : `SKU "${sku}": khai ${String(w.remove + w.restock)} món nhưng nhóm chỉ lấy ${String(have)}.`,
          HttpStatus.BAD_REQUEST,
          { sku, requested: w.remove + w.restock, picked: have },
        );
      }
    }

    const note = dto.note?.trim() ? dto.note.trim() : null;
    const baseNote = `Trả về lấy hàng từ bước đóng gói${note ? `: ${note}` : ''}`;
    const updated = await this.runInTransaction(async (session) => {
      const removeLines = [...wanted].filter(([, w]) => w.remove > 0).map(([sku, w]) => ({ sku, quantity: w.remove }));
      const restockLines = [...wanted].filter(([, w]) => w.restock > 0).map(([sku, w]) => ({ sku, quantity: w.restock }));
      if (removeLines.length > 0) {
        await this.orderGroupsService.adjustPickedUnits(groupId, removeLines, {
          restock: false,
          kind: 'pack_issue',
          note: baseNote,
          actorId: userId,
          session,
        });
      }
      if (restockLines.length > 0) {
        await this.orderGroupsService.adjustPickedUnits(groupId, restockLines, {
          restock: true,
          kind: 'reject_return',
          note: baseNote,
          actorId: userId,
          session,
        });
      }
      const doc = await this.planModel.findOneAndUpdate(
        { _id: plan._id, version: dto.expected_version, status: { $in: RECONFIGURABLE_STATUSES }, is_active: true },
        {
          $set: {
            is_active: false,
            status: 'superseded',
            ...(plan.status === 'rejected' && { rejection_resolution: 'back_to_picking', rejection_resolved_at: new Date() }),
          },
          $push: {
            adjustments: {
              kind: 'back_to_picking',
              detail: dto.items
                .map((i) => `${i.sku} ×${String(i.quantity)}${i.restock ? ' (về kệ)' : ' (loại bỏ)'}`)
                .join(', '),
              reason: plan.rejection_reason_code ?? 'OTHER',
              note,
              by: new Types.ObjectId(userId),
              at: new Date(),
              skus: [...wanted.keys()],
              box_codes: [],
            },
          },
          $inc: { version: 1 },
        },
        { session, returnDocument: 'after' },
      );
      if (!doc) throw this.versionConflict(groupId);
      const group = await this.orderGroupsService.findOrderGroupById(groupId);
      await this.orderGroupsService.transitionFulfillmentStatus(
        groupId,
        GroupFulfillmentStatus.PICKING,
        group.__v,
        session,
      );
      return doc;
    });
    await this.orderGroupsService.reconcileReservation(groupId);
    const summary = dto.items.map((i) => `${i.sku} ×${String(i.quantity)}`).join(', ');
    const common = {
      type: NotificationType.PACKING_ISSUE,
      severity: 'warning' as const,
      title: 'Nhóm đơn quay lại bước lấy hàng',
      message: `Khâu đóng gói trả nhóm về lấy hàng — cần lấy lại: ${summary}.`,
      relatedEntityType: 'order_group',
      relatedEntityId: groupId,
    };
    const group = await this.orderGroupsService.findOrderGroupById(groupId);
    if (group.assigned_staff_id) {
      await this.safeNotify({ ...common, recipientUserId: group.assigned_staff_id.toString() });
    } else {
      await this.safeNotify({ ...common, recipientRole: UserRole.WAREHOUSE_STAFF });
    }
    return updated;
  }

  /**
   * AOFP-772 — CẤU HÌNH LẠI kế hoạch (thay Từ chối + Đóng thủ công): người đóng chọn thùng / túi cho từng kiện
   * và món nào vào kiện nào (thêm, bớt kiện). Hệ thống kiểm đủ món (mỗi món đúng 1 kiện), thùng có trong danh mục
   * và còn tồn, rồi bộ giải xếp lại vị trí trong ĐÚNG thùng đã chọn — nên hình 3D, các bước đặt món và phiếu luôn
   * theo cấu hình. Xếp không vừa thì chặn (không còn kiện không toạ độ). Lưu là áp ngay: kế hoạch mới
   * `source: edited` ở `ready` thay bản cũ (`superseded`), chính người sửa chấp nhận và đóng được.
   */
  async reconfigure(groupId: string, dto: ReconfigurePlanDto, userId: string): Promise<PackingPlanDocument> {
    this.assertNote(dto.reason, dto.note);
    const plan = await this.requireActivePlan(groupId);
    // `rejected` chỉ còn ở dữ liệu cũ (trước khi gỡ Từ chối): vẫn cấu hình lại được.
    if (!RECONFIGURABLE_STATUSES.includes(plan.status)) throw this.wrongStatus(groupId, plan.status, 'cấu hình lại');
    if (plan.version !== dto.expected_version) throw this.versionConflict(groupId);

    const drafts = await this.reconfigureDrafts(groupId, plan, dto.parcels);

    const packed = await this.packDrafts(plan, drafts);
    // Lưu thì mọi kiện phải xếp được: báo thiếu tồn thùng trước (như trước đây), rồi tới kiện đầu tiên không vừa.
    const failed = packed.find((r) => r.error?.errorCode === 'PKG_BOX_OUT_OF_STOCK') ?? packed.find((r) => r.error !== null);
    if (failed?.error) throw failed.error;
    const parcels = packed.map((r) => r.parcel).filter((x): x is PlanParcel => x !== null);
    const used = new Map<string, number>();
    for (const r of packed) used.set(r.boxCode, (used.get(r.boxCode) ?? 0) + 1);

    // Bản gốc của bộ giải: sửa nhiều lần vẫn so với bản bộ giải tính, không so với lần sửa trước.
    const base =
      plan.source === 'edited' && plan.edited_from_plan_id
        ? ((await this.planModel.findOne({ _id: plan.edited_from_plan_id }).select('parcels item_profiles').lean()) ?? plan)
        : plan;
    const note = dto.note?.trim() ? dto.note.trim() : null;
    const changes = editChangesOf(plan.parcels, parcels, drafts.filter((d) => d.ordered).map((d) => d.parcelNo));
    const boxCodes = [...new Set([...plan.parcels.map((p) => p.box.code), ...used.keys()])];
    const adjustment: PackingPlan['adjustments'][number] = {
      kind: 'reconfigure',
      // Lời nhắc về thứ tự đặt (người đóng vẫn giữ thứ tự của mình) được ghi lại để Admin xem.
      detail: [changes.length > 0 ? changes.map((c) => c.detail).join('; ') : `Cấu hình lại ${String(parcels.length)} kiện`, ...packed.flatMap((r) => (r.parcel?.bottom_pad ? [`Kiện ${String(r.parcelNo)}: lót đáy ${String(r.parcel.bottom_pad.layers)} lớp ${r.parcel.bottom_pad.name}`] : [])), ...packed.flatMap((r) => (r.warning ? [`Lưu ý: ${r.warning}`] : []))].join('; '),
      reason: dto.reason,
      note,
      by: new Types.ObjectId(userId),
      at: new Date(),
      skus: [...new Set(changes.flatMap((c) => c.skus))],
      box_codes: boxCodes,
    };
    const orders = plan.orders.map((o) => ({
      ...this.plain(o),
      status: o.status === 'canceled' ? o.status : ('ok' as const),
      unplaced: [],
      proof: 'heuristic' as const,
      cp_sat: 'skipped' as const,
      strategy: 'edited',
      search: null,
      cp_sat_checks: [],
      cp_sat_checked: 0,
      stock_suggestion: null,
      over_parcel_limit: false,
      explanation: [`Người đóng đã cấu hình lại kế hoạch: ${adjustment.detail}.`],
    }));
    const compared = await this.fillComparisons(plan, parcels);

    return this.runInTransaction(async (session) => {
      const old = await this.planModel.updateOne(
        { _id: plan._id, version: dto.expected_version, status: { $in: RECONFIGURABLE_STATUSES }, is_active: true },
        {
          $set: {
            is_active: false,
            status: 'superseded',
            ...(plan.status === 'rejected' && { rejection_resolution: 'manual', rejection_resolved_at: new Date() }),
          },
        },
        { session },
      );
      if (old.matchedCount === 0) throw this.versionConflict(groupId);
      const [created] = await this.planModel.create(
        [
          {
            order_group_id: plan.order_group_id,
            revision: plan.revision + 1,
            version: 1,
            is_active: true,
            status: 'ready',
            source: 'edited',
            edited_from_plan_id: base._id,
            edit_reason_code: dto.reason,
            edit_note: note,
            edit_changes: changes,
            materials_delta:
              base.parcels.length > 0
                ? { before: planTotalsOf(base.parcels, base.item_profiles), after: planTotalsOf(compared, plan.item_profiles) }
                : null,
            orders,
            parcels: renumberParcels(compared, plan.orders.map((o) => o.order_id)),
            item_profiles: plan.item_profiles.map((i) => this.plain(i)),
            adjustments: [adjustment],
            solver: this.plain(plan.solver),
            assigned_packer_id: plan.assigned_packer_id,
            assigned_packer_at: plan.assigned_packer_at,
          },
        ],
        { session },
      );
      if (!created) throw this.versionConflict(groupId);
      // Kế hoạch `ready` thì nhóm đã chờ chấp nhận; `failed` / `rejected` thì nhóm còn ở `picked`.
      const group = await this.orderGroupsService.findOrderGroupById(groupId);
      if (group.fulfillment_status !== GroupFulfillmentStatus.PENDING_APPROVAL) {
        await this.orderGroupsService.transitionFulfillmentStatus(groupId, GroupFulfillmentStatus.PENDING_APPROVAL, group.__v, session);
      }
      return created;
    });
  }

  /** Các kiện người đóng gửi lên, đã đối chiếu với món thật của nhóm: mỗi món đúng một kiện, không trộn đơn sai luật. */
  private async reconfigureDrafts(groupId: string, plan: PackingPlanDocument, inputs: ReconfigureParcelDto[]): Promise<ReconfigureDraft[]> {
    // Mã món `${sku}#n` chỉ duy nhất trong 1 đơn; bài gộp thêm tiền tố mã đơn sàn — nhận cả 2 dạng.
    const unitOf = new Map<string, { orderId: string; canon: string; plain: PackingUnit; prefixed: PackingUnit | null }>();
    const allUnits = new Set<string>();
    for (const a of await this.orderGroupsService.allocatePickedItemsToOrders(groupId)) {
      for (const unit of expandToUnits(a.items, unitOptionsOf(plan))) {
        const canon = `${a.order_id}|${unit.item_key}`;
        const prefixed = a.platform_order_id ? (prefixUnits([unit], a.platform_order_id)[0] ?? null) : null;
        const entry = { orderId: a.order_id, canon, plain: unit, prefixed };
        allUnits.add(canon);
        unitOf.set(canon, entry);
        if (prefixed) unitOf.set(`${a.order_id}|${prefixed.item_key}`, entry);
      }
    }
    // Các đơn đang đóng chung kiện (cùng người nhận) trong kế hoạch hiện tại mới được chung kiện.
    const shareOf = new Map<string, string>();
    for (const p of plan.parcels) {
      if (p.share_group) for (const id of orderIdsOf(p)) shareOf.set(id.toString(), p.share_group);
    }

    const seen = new Set<string>();
    const drafts = inputs.map((input, index) => {
      const parcelNo = index + 1;
      const entries = input.items.map((item) => {
        const entry = unitOf.get(`${item.order_id}|${item.item_key}`);
        if (!entry) throw this.reconfigureInvalid(`Kiện ${String(parcelNo)}: món "${item.item_key}" không thuộc đơn đã chọn của nhóm này.`, { parcelNo, itemKey: item.item_key });
        if (seen.has(entry.canon)) throw this.reconfigureInvalid(`Món "${item.item_key}" nằm trong hơn một kiện.`, { parcelNo, itemKey: item.item_key });
        seen.add(entry.canon);
        // Giữ đúng dạng mã món người gọi gửi (bài gộp dùng mã có tiền tố kể cả khi kiện chỉ có hàng 1 đơn).
        return { ...entry, given: item.item_key === entry.plain.item_key ? entry.plain : (entry.prefixed ?? entry.plain) };
      });
      const orderIds = [...new Set(entries.map((e) => e.orderId))];
      const shares = new Set(orderIds.map((id) => shareOf.get(id) ?? null));
      if (orderIds.length > 1 && (shares.size !== 1 || shares.has(null))) {
        throw new AppException(
          PACKING_ERROR_CODES.MOVE_ACROSS_ORDERS,
          `Kiện ${String(parcelNo)} trộn món của các đơn không được đóng chung kiện (chỉ gộp món cùng đơn hoặc cùng người nhận).`,
          HttpStatus.BAD_REQUEST,
          { parcelNo },
        );
      }
      const shareGroup = shareOf.get(orderIds[0] ?? '') ?? null;
      // Kiện gộp nhiều đơn dùng mã món có tiền tố để 2 đơn cùng SKU không trùng mã.
      const units = entries.map((e) => (orderIds.length > 1 ? (e.prefixed ?? e.plain) : e.given));
      const owners = new Map(entries.map((e, i) => [units[i]?.item_key ?? '', new Types.ObjectId(e.orderId)]));
      return { parcelNo, boxCode: input.box_code, units, owners, shareGroup, firstOrderId: new Types.ObjectId(orderIds[0]), ordered: input.ordered === true, pad: input.bottom_pad ?? null, materials: input.materials ?? null };
    });
    const missing = [...allUnits].filter((canon) => !seen.has(canon));
    if (missing.length > 0) {
      throw this.reconfigureInvalid(`Còn ${String(missing.length)} món chưa nằm trong kiện nào.`, { missing: missing.map((m) => m.split('|')[1]) });
    }
    return drafts;
  }

  /**
   * AOFP-848 — xếp từng kiện của bản cấu hình. Thùng chỉ định: phải còn trống và chứa vừa. `auto`: người đóng chỉ chia
   * món, hệ thống thử lần lượt từ túi / thùng nhỏ nhất còn trống tới khi vừa. KHÔNG ném lỗi nghiệp vụ: mỗi kiện trả kết
   * quả riêng, để bản xem thử chỉ đúng kiện có vấn đề; nơi lưu tự ném lỗi đầu tiên.
   */
  private async packDrafts(plan: PackingPlanDocument, drafts: ReconfigureDraft[]): Promise<PackedDraft[]> {
    // Tồn không tính phần chính kế hoạch này đang giữ chỗ. Thùng chỉ định giữ chỗ trước, kiện tự chọn lấy phần còn lại.
    const availability = await this.boxService.listAvailability({ planId: plan._id });
    const used = new Map<string, number>();
    for (const d of drafts) if (d.boxCode !== AUTO_BOX) used.set(d.boxCode, (used.get(d.boxCode) ?? 0) + 1);
    const shortage = new Map<string, AppException>();
    for (const [code, count] of used) {
      const stock = availability.get(code);
      if (!stock || stock.available < count) {
        shortage.set(
          code,
          new AppException('PKG_BOX_OUT_OF_STOCK', `Kho không đủ "${code}" (cần ${String(count)}, còn trống ${String(stock?.available ?? 0)}).`, HttpStatus.CONFLICT, { boxCode: code }),
        );
      }
    }
    const free = (code: string): number => (availability.get(code)?.available ?? 0) - (used.get(code) ?? 0);

    const shared: PackLookups = {
      materials: once(() => this.materialService.planningData()),
      charge: once(() => this.chargeOf(plan)),
      mailers: once(() => this.boxService.listActiveMailerSpecs()),
      boxes: once(() => this.boxService.listActiveSpecs()),
      containers: once(() => this.autoContainers()),
    };
    // Hỏi song song ngay từ đầu; lỗi (nếu có) sẽ nổi lên ở chỗ dùng đầu tiên.
    void Promise.allSettled([shared.materials(), shared.mailers(), shared.boxes()]);
    const cushionMm = unitOptionsOf(plan).fragileCushionMm;
    const results: PackedDraft[] = [];
    for (const d of drafts) {
      const auto = d.boxCode === AUTO_BOX;
      const short = auto ? undefined : shortage.get(d.boxCode);
      if (short) {
        results.push({ parcelNo: d.parcelNo, boxCode: d.boxCode, auto, parcel: null, error: short, warning: null });
        continue;
      }
      let boxCode = d.boxCode;
      try {
        // AOFP-881 — có lót đáy thì xếp trong lòng thùng đã hạ đi độ dày lớp lót; chỉ thùng carton lót được.
        const pad = d.pad ? await this.bottomPadOf(d.parcelNo, d.pad, shared) : null;
        const padMm = pad?.pad.thickness_mm ?? 0;
        // Lớp lót làm thay đệm phía dưới của món dễ vỡ đặt đứng nằm ngay trên nó (xem `easeOnPad`): thử xếp với các món đó
        // bớt chiều cao trước; không xếp được, hoặc có món như vậy không nằm trên sàn, thì xếp lại như bình thường.
        const credit = pad && d.units.some(canRestOnPad) ? padCreditMm(padMm, cushionMm) : 0;
        let packed: { solved: SolvedParcel; boxCode: string; warning: string | null } | null = null;
        let creditUsed = 0;
        if (credit > 0) {
          const eased = { ...d, units: easeOnPad(d.units, credit) };
          try {
            const tried = await this.packDraft(eased, plan, padMm, free, shared);
            if (allOnPad(eased.units, tried.solved.placements)) {
              packed = tried;
              creditUsed = credit;
            }
          } catch (error: unknown) {
            if (!(error instanceof AppException)) throw error;
          }
        }
        packed ??= await this.packDraft(d, plan, padMm, free, shared);
        let { solved } = packed;
        boxCode = packed.boxCode;
        if (auto) used.set(boxCode, (used.get(boxCode) ?? 0) + 1);
        // AOFP-881 — người đóng tự chọn vật tư: thay danh sách luật tính. Bỏ loại mà luật yêu cầu thì CHỈ NHẮC.
        let warning = packed.warning;
        if (d.materials) {
          const catalog = (await shared.materials()).catalog;
          const unknown = d.materials.find((m) => m.quantity > 0 && !catalog.some((spec) => spec.code === m.code));
          if (unknown) {
            throw this.reconfigureInvalid(`Kiện ${String(d.parcelNo)}: vật tư "${unknown.code}" không có trong danh mục đang dùng.`, { parcelNo: d.parcelNo, code: unknown.code });
          }
          const ruled = solved.materials;
          solved = withMaterials(solved, d.materials, catalog, await shared.charge());
          const dropped = ruled.filter((m) => !solved.materials.some((x) => x.type === m.type)).map((m) => m.name);
          if (dropped.length > 0) {
            warning = [warning, `Kiện ${String(d.parcelNo)} — luật chọn vật tư yêu cầu ${dropped.join(', ')} nhưng bạn đã bỏ.`].filter(Boolean).join(' ');
          }
        }
        // Trả kiện về thùng thật và cộng vật tư lót (trừ tồn, tính tiền như mọi vật tư).
        if (pad) solved = withBottomPad(solved, lowerBox(solved.box, -padMm), pad.spec, pad.pad.layers, await shared.charge());
        const parcel = rebuildParcel(solved, d.parcelNo, fragileKeysOf(d.units), {
          owners: d.owners,
          planOrders: plan.orders,
          shareGroup: d.shareGroup,
          fallbackOrderId: d.firstOrderId,
        });
        if (pad) parcel.bottom_pad = { ...pad.pad, cushion_credit_mm: creditUsed };
        if (d.materials) parcel.materials_custom = true;
        results.push({ parcelNo: d.parcelNo, boxCode, auto, parcel, error: null, warning });
      } catch (error: unknown) {
        if (!(error instanceof AppException)) throw error;
        results.push({ parcelNo: d.parcelNo, boxCode, auto, parcel: null, error, warning: null });
      }
    }
    return results;
  }

  /**
   * Xếp MỘT kiện của bản cấu hình vào thùng người đóng chỉ định hoặc thùng hệ thống tự chọn, trong lòng thùng đã hạ
   * `padMm` (lớp lót đáy), rồi xếp lại theo thứ tự tự chọn nếu có. Không ghi gì, không đụng số thùng đã dùng.
   */
  private async packDraft(
    d: ReconfigureDraft,
    plan: PackingPlanDocument,
    padMm: number,
    free: (code: string) => number,
    shared: PackLookups,
  ): Promise<{ solved: SolvedParcel; boxCode: string; warning: string | null }> {
    const auto = d.boxCode === AUTO_BOX;
    const padded = padMm > 0;
    let boxCode = d.boxCode;
    let solved: SolvedParcel;
    let usable: PackContainer[] = [];
    if (auto) {
      const candidates = await shared.containers();
      usable = padded ? candidates.flatMap((c) => (c.box ? [{ ...c, box: lowerBox(c.box, padMm) }] : [])) : candidates;
      const picked = await this.packIntoSmallest(d, plan, usable, free, shared);
      solved = picked.solved;
      boxCode = picked.code;
    } else {
      let container: PackContainer | undefined;
      try {
        container = await this.containerOf(d.boxCode, shared);
        if (padded && !container.box) {
          throw new AppException(
            PACKING_ERROR_CODES.PAD_UNAVAILABLE,
            `Kiện ${String(d.parcelNo)}: túi niêm phong không lót đáy được — bỏ lớp lót hoặc chọn thùng carton.`,
            HttpStatus.UNPROCESSABLE_ENTITY,
            { parcelNo: d.parcelNo },
          );
        }
        solved = await this.packSingle(d.units, padded && container.box ? { ...container, box: lowerBox(container.box, padMm) } : container, plan, d.parcelNo, shared);
      } catch (error: unknown) {
        if (!(error instanceof AppException) || error.errorCode !== PACKING_ERROR_CODES.BOX_DOES_NOT_FIT) throw error;
        const skus = [...new Set(d.units.map((u) => u.sku))];
        throw new AppException(
          PACKING_ERROR_CODES.BOX_DOES_NOT_FIT,
          padded && container?.box
            ? // Lót đáy chiếm chiều cao thật: nói rõ lòng thùng còn cao bao nhiêu, vì thể tích còn trống vẫn có thể không lọt món cao.
              `Kiện ${String(d.parcelNo)} (${d.boxCode}): lót đáy dày ${String(padMm)} mm thì lòng thùng chỉ còn cao ${String(container.box.inner.height_mm - padMm)} mm, không xếp vừa ${skus.join(', ')} — giảm lớp lót, chọn thùng cao hơn hoặc để hệ thống tự chọn thùng.`
            : (container?.box ? whyNotFit(d.parcelNo, container.box, d.units) : null) ??
              `Kiện ${String(d.parcelNo)} (${d.boxCode}): không xếp vừa ${skus.join(', ')} — chọn thùng lớn hơn hoặc chuyển bớt món sang kiện khác.`,
          HttpStatus.UNPROCESSABLE_ENTITY,
          { parcelNo: d.parcelNo, boxCode: d.boxCode, skus },
        );
      }
    }
    let warning: string | null = null;
    if (d.ordered && solved.box.kind !== 'mailer') {
      // Thứ tự đặt là quyền của người đóng (quyết định 28/12/2026): xếp lại VỊ TRÍ theo đúng thứ tự họ chọn — món
      // đặt trước nằm dưới — nên hình 3D từng bước khớp tuyệt đối, không món nào lơ lửng. Túi niêm phong là một
      // chồng theo đúng thứ tự gửi lên nên không cần xếp lại.
      const inOrder = await this.packOrdered(d, auto ? usable : null, solved.box, free, shared);
      boxCode = inOrder.code;
      solved = inOrder.solved;
      const broken = brokenRules(solved.units, solved.box, solved.placements);
      if (broken.length > 0) {
        warning = `Kiện ${String(d.parcelNo)} — thứ tự bạn chọn chưa đúng luật an toàn: ${broken.join('; ')}. Hình 3D xếp đúng theo thứ tự này.`;
      }
    }
    return { solved, boxCode, warning };
  }

  /** Túi niêm phong (nhỏ → lớn) rồi thùng (lòng nhỏ → lớn, cùng cỡ thì rẻ trước): thứ tự thử khi để hệ thống chọn. */
  private async autoContainers(): Promise<PackContainer[]> {
    const settings = await this.settingsService.get();
    const [boxes, mailers] = await Promise.all([
      this.boxService.listActiveSpecs(),
      settings.mailerEnabled ? this.boxService.listActiveMailerSpecs() : Promise.resolve([]),
    ]);
    const volumeOf = (b: BoxSpec): number => b.inner.length_mm * b.inner.width_mm * b.inner.height_mm;
    return [
      ...[...mailers].sort((a, b) => a.width_mm * a.length_mm - b.width_mm * b.length_mm).map((mailer) => ({ code: mailer.code, mailer, box: null })),
      ...[...boxes].sort((a, b) => volumeOf(a) - volumeOf(b) || (a.price_vnd ?? 0) - (b.price_vnd ?? 0)).map((box) => ({ code: box.code, mailer: null, box })),
    ];
  }

  /** AOFP-881 — vật tư + độ dày của lớp lót đáy người đóng yêu cầu; kho chưa có vật tư loại đó thì báo rõ. */
  private async bottomPadOf(parcelNo: number, input: { material_type: PadMaterialType; layers: number }, shared: PackLookups): Promise<{ pad: BottomPad; spec: MaterialSpec }> {
    const spec = (await shared.materials()).catalog.find((m) => m.type === input.material_type);
    if (!spec) {
      throw new AppException(
        PACKING_ERROR_CODES.PAD_UNAVAILABLE,
        `Kiện ${String(parcelNo)}: kho chưa có vật tư ${PAD_MATERIAL_LABELS[input.material_type]} để lót đáy — thêm ở Vật liệu đóng gói hoặc chọn loại khác.`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        { parcelNo, materialType: input.material_type },
      );
    }
    const pad: BottomPad = { material_type: input.material_type, code: spec.code, name: spec.name, layers: input.layers, thickness_mm: input.layers * padLayerMm(input.material_type, spec) };
    return { pad, spec };
  }

  /**
   * AOFP-848 — xếp một kiện THEO ĐÚNG thứ tự người đóng chọn. Thử đúng luật trước, không được thì chỉ xét vật lý (nơi
   * gọi báo lời nhắc). `candidates` = danh sách bao bì khi người đóng để hệ thống chọn thùng: thùng nhỏ nhất bộ giải
   * chọn không chứa vừa theo thứ tự đó thì lấy thùng lớn hơn kế tiếp; null = thùng do người đóng chỉ định, không đổi.
   */
  private async packOrdered(
    d: ReconfigureDraft,
    candidates: PackContainer[] | null,
    picked: BoxSpec,
    free: (code: string) => number,
    shared: PackLookups,
  ): Promise<{ code: string; solved: SolvedParcel }> {
    const options = { materials: await shared.materials(), charge: await shared.charge() };
    const volumeOf = (b: BoxSpec): number => b.inner.length_mm * b.inner.width_mm * b.inner.height_mm;
    const larger = (candidates ?? [])
      .flatMap((c) => (c.box && c.box.code !== picked.code && volumeOf(c.box) >= volumeOf(picked) && free(c.code) > 0 ? [c.box] : []))
      .slice(0, AUTO_BOX_TRIES);
    for (const relaxed of [false, true]) {
      for (const box of [picked, ...larger]) {
        const solved = packInOrder(d.units, box, { ...options, relaxed });
        if (solved) return { code: box.code, solved };
      }
    }
    throw new AppException(
      PACKING_ERROR_CODES.ORDER_INVALID,
      candidates
        ? `Kiện ${String(d.parcelNo)}: không thùng còn trống nào chứa vừa theo đúng thứ tự bạn chọn — đổi thứ tự đặt hoặc chia bớt món sang kiện khác.`
        : `Kiện ${String(d.parcelNo)} (${picked.code}): thùng này không chứa vừa theo đúng thứ tự bạn chọn — chọn thùng lớn hơn, để hệ thống tự chọn thùng, hoặc đổi thứ tự đặt.`,
      HttpStatus.UNPROCESSABLE_ENTITY,
      { parcelNo: d.parcelNo, boxCode: picked.code },
    );
  }

  /** Bao bì nhỏ nhất còn trống chứa vừa các món của kiện. Bỏ qua ngay cái chắc chắn không vừa (thể tích, tải) để khỏi chạy bộ giải thừa. */
  private async packIntoSmallest(
    d: ReconfigureDraft,
    plan: PackingPlanDocument,
    candidates: PackContainer[],
    free: (code: string) => number,
    shared: PackLookups,
  ): Promise<{ code: string; solved: SolvedParcel }> {
    const volume = d.units.reduce((sum, u) => sum + u.length_mm * u.width_mm * u.height_mm, 0);
    const weight = d.units.reduce((sum, u) => sum + u.weight_g, 0);
    const mailerOk = d.units.every((u) => u.mailer_ok === true);
    const possible = candidates.filter((c) => {
      if (free(c.code) <= 0) return false;
      if (c.mailer) return mailerOk && c.mailer.max_load_g >= weight;
      return c.box !== null && c.box.max_load_g >= weight && c.box.inner.length_mm * c.box.inner.width_mm * c.box.inner.height_mm >= volume;
    });
    // shortcut: chỉ thử một số bao bì nhỏ nhất (kiện nhiều món thử ít hơn vì mỗi lần xếp tốn lâu); cần chắc hơn thì chạy trong worker như lúc tính kế hoạch.
    for (const c of possible.slice(0, d.units.length > 20 ? AUTO_BOX_TRIES_LARGE : AUTO_BOX_TRIES)) {
      try {
        return { code: c.code, solved: await this.packSingle(d.units, c, plan, d.parcelNo, shared) };
      } catch (error: unknown) {
        if (!(error instanceof AppException) || error.errorCode !== PACKING_ERROR_CODES.BOX_DOES_NOT_FIT) throw error;
      }
    }
    const skus = [...new Set(d.units.map((u) => u.sku))];
    throw new AppException(
      PACKING_ERROR_CODES.BOX_DOES_NOT_FIT,
      `Kiện ${String(d.parcelNo)}: không có túi / thùng còn trống nào chứa vừa ${skus.join(', ')} — chia bớt món sang kiện khác.`,
      HttpStatus.UNPROCESSABLE_ENTITY,
      { parcelNo: d.parcelNo, skus },
    );
  }

  /**
   * AOFP-848 — XEM THỬ một bản cấu hình: xếp thử từng kiện rồi trả kết quả, KHÔNG ghi gì. Người đóng thử thoải mái
   * (chia món, đổi thùng, để hệ thống chọn thùng) và thấy ngay kiện nào vừa, đầy bao nhiêu, tốn bao nhiêu trước khi lưu.
   */
  async reconfigurePreview(groupId: string, dto: ReconfigurePreviewDto): Promise<ReconfigurePreview> {
    const plan = await this.requireActivePlan(groupId);
    if (!RECONFIGURABLE_STATUSES.includes(plan.status)) throw this.wrongStatus(groupId, plan.status, 'cấu hình lại');
    const packed = await this.packDrafts(plan, await this.reconfigureDrafts(groupId, plan, dto.parcels));
    const costOf = (parcel: PlanParcel): number => planTotalsOf([parcel], plan.item_profiles).packaging_cost_vnd;
    const parcels = packed.map((r) => ({
      parcelNo: r.parcelNo,
      boxCode: r.parcel ? r.boxCode : r.auto ? null : r.boxCode,
      auto: r.auto,
      ok: r.parcel !== null,
      message: r.error?.message ?? null,
      code: r.error?.errorCode ?? null,
      warning: r.warning,
      materials: r.parcel
        ? materialsWithoutPad(r.parcel.materials, r.parcel.bottom_pad).map((m) => ({ code: m.code, name: m.name, unit: m.unit, quantity: m.quantity, costVnd: m.cost_vnd }))
        : [],
      boxPriceVnd: r.parcel?.box.price_vnd ?? null,
      fillRatio: r.parcel?.fill_ratio ?? null,
      estimatedWeightG: r.parcel?.estimated_weight_g ?? null,
      packagingCostVnd: r.parcel ? costOf(r.parcel) : null,
      placing: r.parcel
        ? [...r.parcel.placements].sort((a, b) => a.step - b.step).map((q) => ({ orderId: (q.order_id ?? r.parcel?.order_id ?? '').toString(), itemKey: q.item_key }))
        : [],
    }));
    const ok = parcels.every((x) => x.ok);
    return {
      parcels,
      ok,
      packagingCostVnd: ok ? parcels.reduce((sum, x) => sum + (x.packagingCostVnd ?? 0), 0) : null,
      currentPackagingCostVnd: planTotalsOf(plan.parcels, plan.item_profiles).packaging_cost_vnd,
    };
  }

  /**
   * AOFP-772 — lưu cấu hình lại rồi TỰ ghi các thay đổi cho AI học (nhân viên không phải gửi đề xuất riêng): đổi thùng
   * và đổi thứ tự thành đề xuất luật theo tập loại sản phẩm, chuyển món / số kiện chỉ là ví dụ. `learned` cho biết mỗi
   * cách sửa đã lặp bao nhiêu lần và đã thành luật chưa. Ghi cho AI học lỗi thì kế hoạch đã lưu vẫn giữ.
   */
  async reconfigureAndLearn(groupId: string, dto: ReconfigurePlanDto, userId: string): Promise<{ plan: PackingPlanDocument; learned: ReconfigureProposalView[] }> {
    const plan = await this.reconfigure(groupId, dto, userId);
    if (!this.learning) return { plan, learned: [] };
    const categoryOf = new Map(plan.item_profiles.map((p) => [p.sku, p.product_category]));
    const codesOf = (skus: readonly string[]): string[] => [...new Set(skus.map((sku) => categoryOf.get(sku)).filter((c): c is string => typeof c === 'string' && c !== ''))];
    /** "KINH-001 > ATHUN-021" → "accessory>t_shirt"; có SKU chưa phân loại → '' (không thành luật được). */
    const typeSequence = (skuOrder: string): string => {
      const types = skuOrder.split(' > ').map((sku) => categoryOf.get(sku) ?? '');
      return types.some((t) => t === '') ? '' : types.filter((t, i) => t !== types[i - 1] && types.indexOf(t) === i).join('>');
    };
    const changes: LearnedChange[] = [];
    for (const c of plan.edit_changes ?? []) {
      if (c.kind === 'box') changes.push({ kind: 'box', productTypes: codesOf(c.skus), from: c.from, to: c.to });
      else if (c.kind === 'order') {
        const [from, to] = [typeSequence(c.from), typeSequence(c.to)];
        if (to !== '') changes.push({ kind: 'order', productTypes: codesOf(c.skus), from, to });
      } else if (c.kind === 'move') changes.push({ kind: 'move', productTypes: codesOf(c.skus), from: '', to: 'moved' });
      else changes.push({ kind: 'parcel_count', productTypes: codesOf(plan.item_profiles.map((p) => p.sku)), from: c.from, to: c.to });
    }
    try {
      return { plan, learned: await this.learning.record(changes, { userId, groupId, reasonCode: dto.reason }) };
    } catch (error: unknown) {
      this.logger.warn(`Không ghi được cách sửa cho AI học (nhóm ${groupId}): ${error instanceof Error ? error.message : String(error)}`);
      return { plan, learned: [] };
    }
  }

  /**
   * AOFP-772 — dữ liệu cho màn Cấu hình lại: mọi món của nhóm (kèm đơn và kiện hiện tại) và các thùng / túi
   * đang bật kèm số còn trống (không tính phần chính kế hoạch này đang giữ). Chỉ đọc.
   */
  async reconfigureOptions(groupId: string): Promise<ReconfigureOptions> {
    const plan = await this.requireActivePlan(groupId);
    const placed = new Map<string, { parcelNo: number; itemKey: string }>();
    for (const p of plan.parcels) {
      const owners = ownerMapOf([p]);
      for (const q of p.placements) placed.set(`${(owners.get(q.item_key) ?? p.order_id).toString()}|${q.item_key}`, { parcelNo: p.parcel_no, itemKey: q.item_key });
    }
    const shareOf = new Map<string, string>();
    for (const p of plan.parcels) {
      if (p.share_group) for (const id of orderIdsOf(p)) shareOf.set(id.toString(), p.share_group);
    }
    const items: ReconfigureOptions['items'] = [];
    for (const a of await this.orderGroupsService.allocatePickedItemsToOrders(groupId)) {
      for (const unit of expandToUnits(a.items, unitOptionsOf(plan))) {
        const prefixedKey = a.platform_order_id ? prefixUnits([unit], a.platform_order_id)[0]?.item_key : undefined;
        const at = placed.get(`${a.order_id}|${unit.item_key}`) ?? (prefixedKey ? placed.get(`${a.order_id}|${prefixedKey}`) : undefined);
        items.push({
          orderId: a.order_id,
          platformOrderId: a.platform_order_id || null,
          itemKey: at?.itemKey ?? unit.item_key,
          sku: unit.sku,
          parcelNo: at?.parcelNo ?? null,
          shareGroup: shareOf.get(a.order_id) ?? null,
          volumeMm3: unit.length_mm * unit.width_mm * unit.height_mm,
          mailerOk: unit.mailer_ok === true,
          padCreditMm: canRestOnPad(unit) ? unitOptionsOf(plan).fragileCushionMm : 0,
          shapesMm: [...new Map(variantsOf(unit).map((v) => [`${String(v.dx)}x${String(v.dy)}x${String(v.dz)}`, [v.dx, v.dy, v.dz]])).values()],
        });
      }
    }
    const settings = await this.settingsService.get();
    const [boxes, mailers, availability, materials] = await Promise.all([
      this.boxService.listActiveSpecs(),
      settings.mailerEnabled ? this.boxService.listActiveMailerSpecs() : Promise.resolve([]),
      this.boxService.listAvailability({ planId: plan._id }),
      this.materialService.planningData(),
    ]);
    const padLayers: Partial<Record<PadMaterialType, number>> = {};
    for (const type of PAD_MATERIAL_TYPES) {
      const spec = materials.catalog.find((m) => m.type === type);
      if (spec) padLayers[type] = padLayerMm(type, spec);
    }
    const cm = (mm: number): number => Math.round(mm) / 10;
    return {
      items,
      padLayerMm: padLayers,
      materials: materials.catalog.map((m) => ({ code: m.code, name: m.name, unit: m.unit, priceVnd: m.price_vnd_per_unit })),
      boxes: [
        ...mailers.map((m) => ({ code: m.code, name: m.name, kind: 'mailer' as const, sizeCm: [cm(m.length_mm), cm(m.width_mm)], available: availability.get(m.code)?.available ?? 0 })),
        ...boxes.map((b) => ({
          code: b.code,
          name: b.name,
          kind: 'box' as const,
          sizeCm: [cm(b.inner.length_mm), cm(b.inner.width_mm), cm(b.inner.height_mm)],
          available: availability.get(b.code)?.available ?? 0,
        })),
      ],
    };
  }

  private reconfigureInvalid(message: string, details: Record<string, unknown>): AppException {
    return new AppException(PACKING_ERROR_CODES.RECONFIGURE_INVALID, message, HttpStatus.BAD_REQUEST, details);
  }

  // ------------------------------------------------------------------ chỉnh tay

  /** Đổi thùng cho 1 kiện: xếp lại đúng các món của kiện vào thùng mới, phải qua validator. */
  async changeBox(
    groupId: string,
    parcelNo: number,
    dto: ChangeBoxDto,
    userId: string,
  ): Promise<PackingPlanDocument> {
    this.assertNote(dto.reason, dto.note);
    const plan = await this.requireEditablePlan(groupId, dto.expected_version);
    const parcel = this.findParcel(plan, parcelNo);
    const container = await this.containerOf(dto.box_code);
    await this.assertBoxInStock(plan, container.code, parcelNo);

    const units = await this.unitsOfParcel(groupId, parcel, plan);
    const only = await this.packSingle(units, container, plan, parcelNo);
    const replaced = rebuildParcel(only, parcel.parcel_no, fragileKeysOf(units), {
      owners: ownerMapOf([parcel]),
      planOrders: plan.orders,
      shareGroup: parcel.share_group ?? null,
      fallbackOrderId: parcel.order_id,
    });
    const parcels = plan.parcels.map((p) => (p.parcel_no === parcelNo ? replaced : this.plain(p)));
    return this.saveManualEdit(plan, dto.expected_version, parcels, orderIdsOf(parcel), {
      kind: 'change_box',
      detail: `Kiện ${String(parcelNo)}: ${parcel.box.code} → ${container.code}`,
      skus: [...new Set(units.map((u) => u.sku))],
      box_codes: [parcel.box.code, container.code],
      reason: dto.reason,
      note: dto.note?.trim() ? dto.note.trim() : null,
      by: new Types.ObjectId(userId),
      at: new Date(),
    });
  }

  /**
   * C6 (14/10/2026) — CHỈ ĐỌC: với từng kiện của kế hoạch đang hoạt động, thử xếp đúng các
   * món của kiện vào TỪNG loại thùng đang dùng (cùng solver + validator như "đổi thùng"),
   * trả các phương án xếp vừa kèm cân ước tính, kích thước ngoài, giá thùng, vật tư chèn,
   * tồn khả dụng. Module `shipping` ghép thêm phí ship (bảng cước hoặc GHN) để so TỔNG chi
   * phí. Không ghi gì — áp dụng phương án bằng route đổi thùng sẵn có.
   */
  async boxOptionsForGroup(groupId: string): Promise<BoxOptionsOfParcel[]> {
    const plan = await this.requireActivePlan(groupId);
    const allocations = await this.orderGroupsService.allocatePickedItemsToOrders(groupId);
    const boxes = await this.boxService.listActiveSpecs();
    const availability = await this.boxService.listAvailability({ planId: plan._id });
    const materials = await this.materialService.planningData();
    const charge = await this.chargeOf(plan);
    const out: BoxOptionsOfParcel[] = [];
    for (const parcel of plan.parcels) {
      if (parcel.status === 'to_unpack' || parcel.status === 'voided') continue;
      const keys = new Set(parcel.placements.map((q) => q.item_key));
      const units = unitsOfParcelFrom(parcel, expandAllocations(allocations, unitOptionsOf(plan)));
      const options: BoxOptionsOfParcel['options'] = [];
      if (units.length === keys.size && units.length > 0) {
        for (const box of boxes) {
          const result = solveOrder(units, [box], { materials, charge });
          const [only] = result.parcels;
          if (result.status !== 'ok' || result.parcels.length !== 1 || !only) continue;
          const usedByOthers = plan.parcels.filter((p) => p.parcel_no !== parcel.parcel_no && p.box.code === box.code).length;
          options.push({
            boxCode: box.code,
            boxName: box.name,
            outerMm: { ...box.outer },
            estimatedWeightG: only.estimated_package_weight_g,
            boxPriceVnd: box.price_vnd ?? 0,
            materialsCostVnd: only.materials_cost_vnd,
            available: Math.max(0, (availability.get(box.code)?.available ?? 0) - usedByOthers),
          });
        }
      }
      out.push({
        parcelNo: parcel.parcel_no,
        orderId: parcel.order_id.toString(),
        platformOrderId: parcel.platform_order_id,
        sealed: parcel.box_consumed || parcel.status !== 'pending',
        current: {
          boxCode: parcel.box.code,
          boxName: parcel.box.name,
          outerMm: {
            length_mm: parcel.box.outer_mm.length_mm,
            width_mm: parcel.box.outer_mm.width_mm,
            height_mm: parcel.box.outer_mm.height_mm,
          },
          // So cùng thước đo với các phương án (cân ƯỚC TÍNH), không dùng cân thật.
          estimatedWeightG: parcel.estimated_weight_g,
          boxPriceVnd: parcel.box.price_vnd ?? 0,
          materialsCostVnd: parcel.materials_cost_vnd,
        },
        options,
      });
    }
    return out;
  }

  /**
   * Đổi thùng khi ĐANG đóng (08/10/2026): kế hoạch đã duyệt/đang đóng, kiện chưa
   * niêm phong (thùng chưa trừ tồn). Bắt buộc khai thùng cũ: `unused` = trả lại
   * kệ, không tốn gì; `damaged` = đã hỏng → trừ 1 thùng cũ khỏi tồn + ghi sổ
   * hao hụt (`waste`). Giữ nguyên các lần quét đã có của kiện.
   */
  async changeBoxInSession(
    groupId: string,
    parcelNo: number,
    dto: ChangeBoxInSessionDto,
    userId: string,
  ): Promise<PackingPlanDocument> {
    this.assertNote(dto.reason, dto.note);
    const plan = await this.requireActivePlan(groupId);
    if (plan.status !== 'approved' && plan.status !== 'packing') {
      throw this.wrongStatus(groupId, plan.status, 'đổi thùng khi đóng');
    }
    if (plan.version !== dto.expected_version) throw this.versionConflict(groupId);
    const parcel = this.findParcel(plan, parcelNo);
    if (parcel.status !== 'pending' || parcel.box_consumed) {
      throw new AppException(
        PACKING_ERROR_CODES.PARCEL_WRONG_STATUS,
        `Kiện ${String(parcelNo)} đã niêm phong hoặc đã trừ thùng — chỉ đổi được kiện chưa niêm phong.`,
        HttpStatus.CONFLICT,
        { parcelNo, status: parcel.status },
      );
    }
    const damaged = dto.old_box_outcome === 'damaged';
    const sameBox = dto.box_code === parcel.box.code;
    if (sameBox && !damaged) {
      throw new AppException(
        PACKING_ERROR_CODES.SAME_BOX,
        'Thùng mới trùng thùng hiện tại — chọn thùng khác, hoặc khai thùng cũ đã hỏng để thay cái mới cùng loại.',
        HttpStatus.BAD_REQUEST,
        { boxCode: dto.box_code },
      );
    }
    const container = await this.containerOf(dto.box_code);
    // Thùng cũ hỏng cùng loại: 1 cái bị bỏ, cần thêm 1 cái nữa cho kiện.
    await this.assertBoxInStock(plan, container.code, parcelNo, sameBox && damaged ? 1 : 0);

    let replaced: PlanParcel = this.plain(parcel);
    if (!sameBox) {
      const units = await this.unitsOfParcel(groupId, parcel, plan);
      const only = await this.packSingle(units, container, plan, parcelNo);
      // Giữ lần quét/cân đã có: chỉ đổi thùng + cách xếp.
      const kept = this.plain(parcel);
      replaced = Object.assign(
        {},
        rebuildParcel(only, parcel.parcel_no, fragileKeysOf(units), {
          owners: ownerMapOf([parcel]),
          planOrders: plan.orders,
          shareGroup: parcel.share_group ?? null,
          fallbackOrderId: parcel.order_id,
        }),
        { status: parcel.status, scans: kept.scans, weighings: kept.weighings, reviews: kept.reviews },
      );
    }
    const parcels = plan.parcels.map((p) => (p.parcel_no === parcelNo ? replaced : this.plain(p)));
    const oldCode = parcel.box.code;
    const wasted: { stock: WasteResult['stock'] } = { stock: null };
    const result = await this.runInTransaction(async (session) => {
      let wasteCost = 0;
      if (damaged) {
        const waste = await this.boxService.recordWaste(
          session,
          oldCode,
          { groupId: plan.order_group_id, planId: plan._id, parcelNo },
          userId,
          `Thùng hỏng trước khi niêm phong (kiện ${String(parcelNo)}): ${dto.reason}`,
        );
        wasteCost = waste.taken * waste.unitCostVnd;
        wasted.stock = waste.stock;
      }
      return this.saveManualEdit(
        plan,
        dto.expected_version,
        parcels,
        orderIdsOf(parcel),
        {
          kind: 'change_box_in_session',
          detail: `Kiện ${String(parcelNo)}: ${oldCode} → ${container.code} (thùng cũ: ${damaged ? 'đã hỏng, ghi hao hụt' : 'chưa dùng'})`,
          skus: [...new Set(parcel.placements.map((p) => p.sku))],
          box_codes: [oldCode, container.code],
          old_box_outcome: dto.old_box_outcome,
          waste_cost_vnd: wasteCost,
          reason: dto.reason,
          note: dto.note?.trim() ? dto.note.trim() : null,
          by: new Types.ObjectId(userId),
          at: new Date(),
        },
        { statuses: ['approved', 'packing'], session },
      );
    });
    if (wasted.stock) {
      await this.stockAlerts?.notifyIfWorse({ ...wasted.stock, kind: 'box', trigger: 'thùng hỏng lúc đóng gói, đã ghi hao hụt' });
    }
    return result;
  }

  /**
   * Chuyển 1 món sang kiện khác CÙNG đơn (giữ thùng của kiện đích) hoặc tách
   * ra kiện mới (hệ thống chọn thùng tốt nhất còn tồn). Kiện nguồn hết món
   * thì bị bỏ. Mọi kiện bị chạm đều xếp lại + qua validator.
   */
  async moveItem(
    groupId: string,
    parcelNo: number,
    dto: MoveItemDto,
    userId: string,
  ): Promise<PackingPlanDocument> {
    this.assertNote(dto.reason, dto.note);
    const plan = await this.requireEditablePlan(groupId, dto.expected_version);
    const source = this.findParcel(plan, parcelNo);
    if (!source.placements.some((p) => p.item_key === dto.item_key)) {
      throw new AppException(
        PACKING_ERROR_CODES.ITEM_NOT_IN_PARCEL,
        `Món "${dto.item_key}" không nằm trong kiện ${String(parcelNo)}.`,
        HttpStatus.NOT_FOUND,
        { parcelNo, itemKey: dto.item_key },
      );
    }
    const target =
      dto.to_parcel_no === undefined || dto.to_parcel_no === null
        ? null
        : this.findParcel(plan, dto.to_parcel_no);
    // AOFP-224 — chuyển được khi kiện đích đã có đơn của món, hoặc 2 kiện cùng bài gộp (cùng người nhận).
    const owners = ownerMapOf([source, ...(target ? [target] : [])]);
    const movingOwner = owners.get(dto.item_key) ?? source.order_id;
    const sameShareGroup = target !== null && (source.share_group ?? null) !== null && source.share_group === target.share_group;
    if (target && !sameShareGroup && !parcelHasOrder(target, movingOwner.toString())) {
      throw new AppException(
        PACKING_ERROR_CODES.MOVE_ACROSS_ORDERS,
        'Chỉ chuyển món giữa các kiện của CÙNG một đơn (hoặc cùng kiện gộp của một người nhận).',
        HttpStatus.BAD_REQUEST,
        { from: parcelNo, to: target.parcel_no },
      );
    }
    if (target?.parcel_no === parcelNo) return plan;

    const materials = await this.materialService.planningData();
    const charge = await this.chargeOf(plan);
    const sourceUnits = await this.unitsOfParcel(groupId, source, plan);
    const moving = sourceUnits.find((u) => u.item_key === dto.item_key);
    if (!moving) throw this.versionConflict(groupId);
    const rest = sourceUnits.filter((u) => u.item_key !== dto.item_key);

    const repack = (units: PackingUnit[], boxes: BoxSpec[], where: string, stock?: Map<string, number>): SolvedParcel => {
      const r = solveOrder(units, boxes, { materials, availability: stock, charge });
      const [one] = r.parcels;
      if (r.status !== 'ok' || r.parcels.length !== 1 || !one) {
        throw new AppException(
          PACKING_ERROR_CODES.BOX_DOES_NOT_FIT,
          `${where} không xếp vừa sau khi chuyển món — thử đổi thùng trước.`,
          HttpStatus.UNPROCESSABLE_ENTITY,
          { parcelNo, itemKey: dto.item_key },
        );
      }
      return one;
    };
    // 12/12/2026 — kiện túi xếp lại bằng túi (solveOrder coi túi là hộp đúng cỡ đã đầy → luôn "không vừa").
    const refit = async (units: PackingUnit[], p: PlanParcel): Promise<SolvedParcel> =>
      p.box.kind === 'mailer'
        ? this.packSingle(units, await this.containerOf(p.box.code), plan, p.parcel_no)
        : repack(units, [uncutBox(storedBoxOf(p))], `Kiện ${String(p.parcel_no)}`);

    const next: PlanParcel[] = [];
    for (const p of plan.parcels) {
      if (p.parcel_no === source.parcel_no) {
        if (rest.length > 0)
          next.push(
            rebuildParcel(await refit(rest, p), p.parcel_no, fragileKeysOf(rest), {
              owners,
              planOrders: plan.orders,
              shareGroup: p.share_group ?? null,
              fallbackOrderId: p.order_id,
            }),
          );
      } else if (p.parcel_no === target?.parcel_no) {
        const targetUnits = await this.unitsOfParcel(groupId, p, plan);
        next.push(
          rebuildParcel(
            await refit([...targetUnits, moving], p),
            p.parcel_no,
            fragileKeysOf([...targetUnits, moving]),
            { owners, planOrders: plan.orders, shareGroup: p.share_group ?? null, fallbackOrderId: p.order_id },
          ),
        );
      } else {
        next.push(this.plain(p));
      }
    }
    if (!target) {
      const settings = await this.settingsService.get();
      const [boxes, availability, mailers] = await Promise.all([
        this.boxService.listActiveSpecs(),
        this.boxService.listAvailability({ planId: plan._id }),
        settings.mailerEnabled ? this.boxService.listActiveMailerSpecs() : Promise.resolve([]),
      ]);
      // Tồn còn trống sau khi trừ các kiện còn lại của chính kế hoạch này.
      const stock = new Map([...availability].map(([code, a]) => [code, a.available]));
      for (const p of next) stock.set(p.box.code, (stock.get(p.box.code) ?? 0) - 1);
      // Kiện mới chọn như lúc tính kế hoạch: quần áo đi túi niêm phong được thì đi túi, không thì thùng.
      const solved = solveWithMailers([moving], boxes, { materials, availability: stock, charge }, {
        mailers,
        fit: mailerFitOf(settings),
        fee: { firstStepVnd: settings.estFeeFirstStepVnd, perExtraStepVnd: settings.estFeePerExtraStepVnd },
      });
      const [fresh] = solved.parcels;
      if (solved.unplaced.length > 0 || solved.parcels.length !== 1 || !fresh) {
        throw new AppException(
          PACKING_ERROR_CODES.BOX_DOES_NOT_FIT,
          'Kiện mới không có túi / thùng nào còn trống chứa vừa món này.',
          HttpStatus.UNPROCESSABLE_ENTITY,
          { parcelNo, itemKey: dto.item_key },
        );
      }
      next.push(
        rebuildParcel(
          fresh,
          Math.max(...plan.parcels.map((p) => p.parcel_no)) + 1,
          fragileKeysOf([moving]),
          { owners, planOrders: plan.orders, shareGroup: source.share_group ?? null, fallbackOrderId: movingOwner },
        ),
      );
    }

    return this.saveManualEdit(plan, dto.expected_version, next, [...orderIdsOf(source), ...(target ? orderIdsOf(target) : [])], {
      kind: 'move_item',
      detail: `${dto.item_key}: kiện ${String(parcelNo)} → ${target ? `kiện ${String(target.parcel_no)}` : 'kiện mới'}`,
      skus: [moving.sku],
      box_codes: [source.box.code, ...(target ? [target.box.code] : [])],
      reason: dto.reason,
      note: dto.note?.trim() ? dto.note.trim() : null,
      by: new Types.ObjectId(userId),
      at: new Date(),
    });
  }

  private async saveManualEdit(
    plan: PackingPlanDocument,
    expectedVersion: number,
    parcels: PlanParcel[],
    orderId: Types.ObjectId | Types.ObjectId[],
    adjustment: PackingPlan['adjustments'][number],
    opts: { statuses?: PackingPlan['status'][]; session?: ClientSession } = {},
  ): Promise<PackingPlanDocument> {
    const orderIds = plan.orders.map((o) => o.order_id);
    // Chỉnh tay = không còn là lời giải của bộ tối ưu → nhãn heuristic cho đơn đó.
    const touched = Array.isArray(orderId) ? orderId : [orderId];
    const orders = plan.orders.map((o) =>
      touched.some((id) => o.order_id.equals(id))
        ? {
            ...this.plain(o),
            proof: 'heuristic' as const,
            cp_sat: 'skipped' as const,
            // AOFP-575 — vết bộ giải không còn mô tả phương án đã chỉnh tay.
            search: null,
            cp_sat_checks: [],
            cp_sat_checked: 0,
            // Câu lấp đầy/gợi ý cỡ thùng mô tả kiện của bộ giải, chỉnh tay xong không còn đúng.
            explanation: [...o.explanation.filter((l) => !isFillNote(l)), `Đã chỉnh tay: ${adjustment.detail}.`],
          }
        : this.plain(o),
    );
    const compared = await this.fillComparisons(plan, parcels);
    const updated = await this.planModel.findOneAndUpdate(
      { _id: plan._id, version: expectedVersion, status: opts.statuses ? { $in: opts.statuses } : 'ready', is_active: true },
      {
        $set: { parcels: renumberParcels(compared, orderIds), orders },
        $push: { adjustments: adjustment },
        $inc: { version: 1 },
      },
      { returnDocument: 'after', session: opts.session },
    );
    if (!updated) throw this.versionConflict(plan.order_group_id.toString());
    return updated;
  }

  /**
   * (05/11/2026) Tính bảng so sánh thùng cho các kiện CHƯA có (kiện vừa dựng lại sau
   * chỉnh tay, hoặc dữ liệu trước 05/11). Kiện nhập tay / đã tháo giữ null. Chỉ đọc
   * DB (hồ sơ món, thùng, tồn) — không ghi; dựng món của 1 kiện lệch thì để null.
   */
  private async fillComparisons(plan: PackingPlanDocument, parcels: PlanParcel[]): Promise<PlanParcel[]> {
    const needs = (p: PlanParcel): boolean =>
      (p.box_comparison ?? null) === null && isLiveParcel(p) && !p.manual_layout && p.placements.length > 0;
    if (!parcels.some(needs)) return parcels;
    const groupId = plan.order_group_id.toString();
    const [allocations, boxes, availability, materials, charge, mailers, settings] = await Promise.all([
      this.orderGroupsService.allocatePickedItemsToOrders(groupId),
      this.boxService.listActiveSpecs(),
      this.boxService.listAvailability({ planId: plan._id }),
      this.materialService.planningData(),
      this.resolveChargeRule(),
      this.boxService.listActiveMailerSpecs(),
      this.settingsService.get(),
    ]);
    const mailerFit = mailerFitOf(settings);
    const expanded = expandAllocations(allocations, unitOptionsOf(plan));
    const stock = new Map([...availability].map(([code, a]) => [code, a.available]));
    const live = parcels.filter(isLiveParcel);
    return parcels.map((p) => {
      if (!needs(p)) return p;
      const rebuilt = restoreStoredParcel(p, expanded);
      if (!rebuilt) return p;
      const { ordered, shaped, placements } = rebuilt;
      const solved = summarizePlacements(storedBoxOf(p), shaped, placements, materials, charge);
      return {
        ...(p as Plain<PlanParcel>),
        box_comparison: comparisonOf(solved, ordered, boxes, {
          availability: stockForAlternatives(stock, live, live.indexOf(p)),
          materials,
          charge,
          prefer: plan.solver.options.prefer,
          excludeBoxCodes: plan.solver.options.exclude_box_codes,
          mailers,
          mailerFit,
        }),
      };
    });
  }

  // ------------------------------------------------------------------ hướng dẫn

  /** Ghi nhật ký dữ liệu đã gửi AI; lỗi ghi nhật ký không làm hỏng việc viết hướng dẫn. */
  private async recordGuideLog(
    plan: PackingPlanDocument,
    parcelNo: number,
    guide: Awaited<ReturnType<PackingGuideAiService['writeGuide']>>,
    exampleRefs: string[],
  ): Promise<void> {
    if (!this.guideMemory) return;
    try {
      await this.guideMemory.recordLog({
        planId: plan._id,
        groupId: plan.order_group_id,
        parcelNo,
        source: guide.source,
        model: guide.model,
        fallbackReason: guide.fallback_reason,
        trace: guide.trace,
        exampleRefs,
      });
    } catch (error: unknown) {
      this.logger.warn(`Không ghi được nhật ký hướng dẫn AI: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * (05/11/2026) Nhân viên chấm hướng dẫn của 1 kiện. "Dễ làm theo" + do AI viết →
   * thành ví dụ mẫu few-shot cho các lần viết sau; "khó hiểu" → gỡ khỏi bộ ví dụ.
   * Không tăng version (hướng dẫn là lời, không đổi phương án).
   */
  async rateGuide(
    groupId: string,
    parcelNo: number,
    dto: RateGuideDto,
    userId: string,
  ): Promise<{ plan: PackingPlanDocument; savedAsExample: boolean }> {
    const plan = await this.requireActivePlan(groupId);
    const parcel = this.findParcel(plan, parcelNo);
    const guide = parcel.guide;
    if (!guide) {
      throw new AppException(
        PACKING_ERROR_CODES.GUIDE_NOT_AVAILABLE,
        'Kiện này chưa có hướng dẫn để chấm — mở hướng dẫn trước.',
        HttpStatus.CONFLICT,
        { groupId, parcelNo },
      );
    }
    const comment = dto.comment?.trim() ? dto.comment.trim() : null;
    let savedAsExample = false;
    if (this.guideMemory) {
      if (dto.helpful && guide.source === 'ai') {
        const log = await this.guideMemory.latestLog(plan._id, parcelNo);
        const productTypes = [
          ...new Set(
            plan.item_profiles
              .filter((p) => parcel.placements.some((q) => q.sku === p.sku))
              .map((p) => p.product_category)
              .filter((t): t is string => t !== null),
          ),
        ];
        if (log?.source === 'ai') {
          savedAsExample = await this.guideMemory.saveExample({
            planId: plan._id,
            parcelNo,
            boxCode: parcel.box.code,
            productTypes,
            userPayload: log.user_payload,
            summary: guide.summary,
            steps: guide.steps.map((s) => ({ step: s.step, instruction: s.instruction, tip: s.tip })),
            ratedBy: userId,
          });
        }
      } else {
        await this.guideMemory.removeExample(plan._id, parcelNo);
      }
    }
    const index = plan.parcels.findIndex((p) => p.parcel_no === parcelNo);
    const updated = await this.planModel.findOneAndUpdate(
      { _id: plan._id, is_active: true },
      {
        $set: {
          [`parcels.${String(index)}.guide.rating`]: {
            helpful: dto.helpful,
            comment,
            by: new Types.ObjectId(userId),
            at: new Date(),
          },
        },
      },
      { returnDocument: 'after' },
    );
    if (!updated) throw this.versionConflict(groupId);
    return { plan: updated, savedAsExample };
  }

  /**
   * AOFP-489 — nhân viên góp ý cho 1 kiện; hiện ở Cài đặt đóng gói & AI.
   * AOFP-490 — chủ đề `box_choice` (có thùng hợp hơn) gửi được cả khi kiện chưa có hướng dẫn, kèm mã thùng đề xuất;
   * Admin duyệt thì thành luật ưu tiên thùng cho kiện cùng tập loại sản phẩm.
   */
  async submitGuideFeedback(
    groupId: string,
    parcelNo: number,
    dto: { topic: GuideFeedbackTopic; comment: string; suggested_box_code?: string; step_no?: number },
    user: { userId: string; email: string },
  ): Promise<void> {
    const plan = await this.requireActivePlan(groupId);
    const parcel = this.findParcel(plan, parcelNo);
    const guide = parcel.guide;
    const boxChoice = dto.topic === 'box_choice';
    if (!guide && !boxChoice) {
      throw new AppException(
        PACKING_ERROR_CODES.GUIDE_NOT_AVAILABLE,
        'Kiện này chưa có hướng dẫn để góp ý — mở hướng dẫn trước.',
        HttpStatus.CONFLICT,
        { groupId, parcelNo },
      );
    }
    const suggested = boxChoice ? await this.validSuggestedBox(dto.suggested_box_code, parcel.box.code) : null;
    if (dto.step_no !== undefined && dto.step_no > parcel.placements.length) {
      throw new AppException(PACKING_ERROR_CODES.PROPOSAL_INVALID, `Hướng dẫn của kiện không có bước ${String(dto.step_no)}.`, HttpStatus.BAD_REQUEST, { parcelNo });
    }
    const productTypes = this.categoryCodesOf(plan, parcel);
    await this.guideMemory?.addFeedback({
      planId: plan._id,
      groupId: new Types.ObjectId(groupId),
      parcelNo,
      topic: dto.topic,
      comment: dto.comment.trim(),
      guideSource: guide?.source ?? null,
      aiModel: guide?.model ?? null,
      summary: guide?.summary ?? '',
      steps: (guide?.steps ?? []).map((s) => ({ step: s.step, instruction: s.instruction, tip: s.tip })),
      boxCode: parcel.box.code,
      userId: user.userId,
      email: user.email,
      productTypes,
      suggestedBoxCode: suggested,
      stepNo: dto.step_no ?? null,
    });
  }

  /** Mã loại sản phẩm (không phải tên tiếng Việt) của các món trong kiện — khoá chung của góp ý, ví dụ mẫu và luật. */
  private categoryCodesOf(plan: Pick<PackingPlan, 'item_profiles'>, parcel: Pick<PlanParcel, 'placements'>): string[] {
    const skus = new Set(parcel.placements.map((p) => p.sku));
    return [
      ...new Set(
        plan.item_profiles
          .filter((p) => skus.has(p.sku))
          .map((p) => p.product_category)
          .filter((c): c is string => typeof c === 'string' && c !== ''),
      ),
    ];
  }

  /**
   * AOFP-772 — luật thứ tự đặt món (đề xuất đã duyệt) cho kiện cùng tập loại sản phẩm. Chỉ đổi THỨ TỰ, vị trí giữ theo
   * bộ giải. Thứ tự theo luật mà làm một món bị đặt trước món đỡ nó thì giữ thứ tự bộ giải và ghi lý do vào vết.
   * null = không có luật nào khớp.
   */
  private async orderRuleOf<T extends PlanParcel['placements'][number]>(
    placements: T[],
    categoryOf: (sku: string) => string | null,
  ): Promise<{ placements: T[]; order_rule: NonNullable<PlanParcel['order_rule']> } | null> {
    if (placements.length < 2) return null;
    const skuOf = new Map(placements.map((p) => [p.item_key, p.sku]));
    const types = [...new Set(placements.map((p) => categoryOf(p.sku)).filter((c): c is string => c !== null && c !== ''))];
    // Luật từ đề xuất Admin đã duyệt trước, rồi tới luật tự học từ các lần cấu hình lại.
    const rule = (await this.guideMemory?.orderRuleFor(types)) ?? (await this.learning?.orderRuleFor(types)) ?? null;
    if (!rule) return null;
    const order = orderByTypes(placements, (key) => categoryOf(skuOf.get(key) ?? ''), rule.typeOrder);
    const violation = firstOrderViolation(placements, order);
    const feedback_id = new Types.ObjectId(rule.feedbackId);
    if (violation) {
      return { placements, order_rule: { feedback_id, applied: false, reason: describeOrderViolation(violation, unitNamer(placements)) } };
    }
    return { placements: reorderSteps(placements, order), order_rule: { feedback_id, applied: true, reason: null } };
  }

  /**
   * AOFP-772 — nhân viên ĐỀ XUẤT sửa các bước đặt món của 1 kiện: câu chữ từng bước và / hoặc thứ tự đặt ("làm lại
   * từ đầu"; vị trí giữ theo bộ giải, chỉ đổi thứ tự). Kiện đang đóng không đổi; Admin duyệt thì câu thành ví dụ mẫu
   * và thứ tự thành luật cho các kiện cùng tập loại sản phẩm.
   */
  async submitStepProposal(groupId: string, parcelNo: number, dto: StepProposalDto, user: { userId: string; email: string }): Promise<void> {
    if (dto.reason === 'other' && !dto.note?.trim()) {
      throw new AppException(PACKING_ERROR_CODES.NOTE_REQUIRED, 'Lý do "Khác" phải ghi rõ.', HttpStatus.BAD_REQUEST);
    }
    const plan = await this.requireActivePlan(groupId);
    const parcel = this.findParcel(plan, parcelNo);
    const guide = parcel.guide;
    if (!guide) {
      throw new AppException(PACKING_ERROR_CODES.GUIDE_NOT_AVAILABLE, 'Kiện này chưa có hướng dẫn để đề xuất — mở hướng dẫn trước.', HttpStatus.CONFLICT, { groupId, parcelNo });
    }
    const invalid = (message: string, details: Record<string, unknown> = {}): AppException =>
      new AppException(PACKING_ERROR_CODES.PROPOSAL_INVALID, message, HttpStatus.BAD_REQUEST, { parcelNo, ...details });
    // Bước i của hướng dẫn = món thứ i theo thứ tự đặt.
    const placed = [...parcel.placements].sort((a, b) => a.step - b.step);
    const categoryOf = new Map(plan.item_profiles.map((p) => [p.sku, p.product_category]));
    const unitName = unitNamer(placed);
    const nameOf = (key: string): string => {
      const sku = placed.find((p) => p.item_key === key)?.sku ?? key;
      const category = categoryOf.get(sku);
      const label = category && isProductCategory(category) ? PRODUCT_CATEGORY_LABELS[category] : 'món';
      // Hai cái cùng SKU trong kiện thì ghi thêm "· món n" để câu báo chỉ đúng cái nào.
      return `${label} ${unitName(key)}`;
    };

    const stepEdits: StepEdit[] = [];
    for (const edit of dto.steps ?? []) {
      const before = guide.steps.find((s) => s.step === edit.step);
      const sku = placed[edit.step - 1]?.sku;
      if (!before || !sku) throw invalid(`Hướng dẫn của kiện không có bước ${String(edit.step)}.`, { step: edit.step });
      const instruction = edit.instruction.replace(/\s+/g, ' ').trim();
      const tip = edit.tip?.replace(/\s+/g, ' ').trim() ? edit.tip.replace(/\s+/g, ' ').trim() : null;
      // Cùng luật AI phải theo (parseGuide): câu phải còn nguyên mã SKU của món, để người đóng dò đúng hàng.
      if (!instruction.includes(sku)) throw invalid(`Bước ${String(edit.step)}: câu phải giữ nguyên mã ${sku}.`, { step: edit.step, sku });
      if (instruction === before.instruction && tip === (before.tip ?? null)) continue;
      stepEdits.push({ step: edit.step, sku, before: { instruction: before.instruction, tip: before.tip ?? null }, after: { instruction, tip } });
    }

    let order: string[] = [];
    if (dto.order && dto.order.length > 0) {
      if (!isSameItems(placed, dto.order)) {
        throw new AppException(PACKING_ERROR_CODES.ORDER_INVALID, 'Thứ tự mới phải gồm đủ mọi món của kiện, mỗi món một lần.', HttpStatus.BAD_REQUEST, { parcelNo });
      }
      const violation = firstOrderViolation(placed, dto.order);
      if (violation) {
        throw new AppException(PACKING_ERROR_CODES.ORDER_INVALID, describeOrderViolation(violation, nameOf), HttpStatus.BAD_REQUEST, { parcelNo, ...violation });
      }
      if (dto.order.some((key, index) => key !== placed[index]?.item_key)) order = [...dto.order];
    }
    if (stepEdits.length === 0 && order.length === 0) throw invalid('Chưa có thay đổi nào để gửi.');

    const typeOf = (key: string): string | null => categoryOf.get(placed.find((p) => p.item_key === key)?.sku ?? '') ?? null;
    const parts = [
      ...(stepEdits.length > 0 ? [`Sửa câu bước ${stepEdits.map((e) => String(e.step)).join(', ')}`] : []),
      ...(order.length > 0 ? [`Đổi thứ tự đặt: ${order.map((key) => placed.find((p) => p.item_key === key)?.sku ?? key).join(' > ')}`] : []),
    ];
    const note = dto.note?.trim() ?? '';
    if (!this.guideMemory) return;
    await this.guideMemory.addStepProposal({
      planId: plan._id,
      groupId: new Types.ObjectId(groupId),
      parcelNo,
      comment: `${parts.join('; ')}${note ? ` — ${note}` : ''}`.slice(0, 500),
      reasonCode: dto.reason,
      guideSource: guide.source,
      aiModel: guide.model,
      summary: guide.summary,
      steps: guide.steps.map((s) => ({ step: s.step, instruction: s.instruction, tip: s.tip })),
      boxCode: parcel.box.code,
      userId: user.userId,
      email: user.email,
      productTypes: this.categoryCodesOf(plan, parcel),
      stepEdits,
      orderItemKeys: order,
      orderTypes: order.length > 0 ? typeSequenceOf(order, typeOf) : [],
      // Dữ kiện đã gửi AI lúc viết: cần để câu được duyệt thành ví dụ mẫu (nhật ký giữ 30 ngày).
      factsPayload: (await this.guideMemory.latestLog(plan._id, parcelNo))?.user_payload ?? null,
    });
  }

  /** AOFP-772 — góp ý câu chữ đã có cho đúng bước này của kiện cùng tập loại sản phẩm, để "+1" thay vì viết lại. */
  async similarGuideFeedback(groupId: string, parcelNo: number, stepNo: number, userId: string): Promise<GuideFeedbackView[]> {
    const plan = await this.requireActivePlan(groupId);
    const parcel = this.findParcel(plan, parcelNo);
    return (await this.guideMemory?.similarFeedback(this.categoryCodesOf(plan, parcel), stepNo, userId)) ?? [];
  }

  private async validSuggestedBox(code: string | undefined, current: string): Promise<string> {
    const wanted = code?.trim() ?? '';
    const fail = (message: string): never => {
      throw new AppException(PACKING_ERROR_CODES.FEEDBACK_BOX_INVALID, message, HttpStatus.BAD_REQUEST, { code: wanted });
    };
    if (wanted === '') fail('Chọn thùng bạn thấy hợp hơn.');
    if (wanted === current) fail(`Kiện đang dùng ${current} rồi — chọn thùng khác.`);
    const boxes = await this.boxService.listActiveSpecs();
    if (!boxes.some((b) => b.code === wanted)) fail(`Không có thùng ${wanted} đang dùng trong kho vật tư.`);
    return wanted;
  }

  /** (05/11/2026) Lần viết hướng dẫn gần nhất của 1 kiện: đúng dữ liệu đã gửi cho AI và phản hồi thô. */
  async getGuideTrace(groupId: string, parcelNo: number): Promise<Awaited<ReturnType<PackingGuideMemoryService['latestLog']>>> {
    const plan = await this.requireActivePlan(groupId);
    this.findParcel(plan, parcelNo);
    return (await this.guideMemory?.latestLog(plan._id, parcelNo)) ?? null;
  }

  /**
   * AOFP-575 — kiểm lại kế hoạch đã lưu bằng code độc lập với bộ tìm kiếm: tọa độ qua
   * validator, cân quy đổi tính lại từ kích thước ngoài. Chỉ đọc.
   */
  async verifyPlan(groupId: string): Promise<PlanVerification> {
    const plan = await this.requireActivePlan(groupId);
    const [allocations, charge] = await Promise.all([
      this.orderGroupsService.allocatePickedItemsToOrders(groupId),
      this.chargeOf(plan),
    ]);
    const expanded = expandAllocations(allocations, unitOptionsOf(plan));
    return {
      prefer: plan.solver.options.prefer,
      parcels: plan.parcels.filter(isLiveParcel).map((p) => {
        const restored = p.manual_layout ? null : restoreStoredParcel(p, expanded);
        const unchecked = p.manual_layout
          ? 'Kiện đóng tay: không có tọa độ 3D để kiểm.'
          : p.placements.length === 0
            ? 'Kiện chưa có tọa độ 3D.'
            : restored
              ? null
              : 'Tọa độ có món không còn trong đơn (dữ liệu cũ).';
        const result = verifyParcel(
          {
            // Thùng đúng như đã đóng: kích thước sau cắt hạ.
            box: storedBoxOf(p),
            units: restored?.shaped ?? [],
            placements: unchecked === null ? (restored?.placements ?? []) : [],
            weight_g: p.actual_weight_kg !== null ? kgToGCeil(p.actual_weight_kg) : p.estimated_weight_g,
            weight_source: p.actual_weight_kg !== null ? 'actual' : 'estimated',
            stored_volumetric_g: p.volumetric_weight_g,
            rule_snapshot: Boolean(plan.solver.inputs),
          },
          charge,
        );
        return {
          parcel_no: p.parcel_no,
          box_code: p.box.code,
          item_count: p.placements.length,
          unchecked_reason: unchecked,
          ...result,
        };
      }),
    };
  }

  /**
   * AOFP-699 — cách xếp khác trong CÙNG thùng của 1 kiện và vì sao không chọn (sai luật /
   * thua bậc / ngang bằng). Chỉ đọc; kiện đóng tay hoặc dữ liệu cũ thì trả lý do.
   */
  async arrangementAlternatives(
    groupId: string,
    parcelNo: number,
  ): Promise<{
    prefer: SolvePreference;
    proof: PlanProofLabel | null;
    unavailable_reason: string | null;
    rows: ArrangementAlternative[];
    item_rules: ItemRule[];
    checks: HardCheck[];
    greedy_compare: GreedyCompare | null;
    smaller_boxes: SmallerBox[];
  }> {
    const plan = await this.requireActivePlan(groupId);
    const parcel = this.findParcel(plan, parcelNo);
    const prefer = plan.solver.options.prefer;
    const proof = plan.orders.find((o) => o.order_id.equals(parcel.order_id))?.proof ?? null;
    const none = (
      reason: string,
    ): { prefer: SolvePreference; proof: PlanProofLabel | null; unavailable_reason: string; rows: []; item_rules: []; checks: []; greedy_compare: null; smaller_boxes: [] } => ({
      prefer,
      proof,
      unavailable_reason: reason,
      rows: [],
      item_rules: [],
      checks: [],
      greedy_compare: null,
      smaller_boxes: [],
    });
    if (parcel.manual_layout) return none('Kiện đóng tay: không có cách xếp 3D để so.');
    if (parcel.placements.length === 0) return none('Kiện chưa có cách xếp 3D.');
    const [allocations, materials, charge, boxes] = await Promise.all([
      this.orderGroupsService.allocatePickedItemsToOrders(groupId),
      this.materialService.planningData(),
      this.chargeOf(plan),
      this.boxService.listActiveSpecs(),
    ]);
    const restored = restoreStoredParcel(parcel, expandAllocations(allocations, unitOptionsOf(plan)));
    if (!restored) return none('Tọa độ có món không còn trong đơn (dữ liệu cũ).');
    // shortcut: túi niêm phong (MailerSpec) không giải lại — dòng túi chỉ có chữ.
    const catalog = new Map(boxes.map((b) => [b.code, b]));
    // Đổi thùng: giải lại kiện trong đúng thùng đó để có từng bước (kiện lớn thì chỉ giữ chữ — tránh treo request).
    const layoutOf = (code: string): { box: BoxSpec; placements: Placement[] } | null => {
      const spec = catalog.get(code);
      if (!spec || restored.ordered.length > MAX_RESOLVE_UNITS) return null;
      const first = solveOrder(restored.ordered, [spec], { prefer, materials, charge, maxEvaluations: 600 }).parcels[0];
      return first ? { box: first.box, placements: first.placements } : null;
    };
    const input = {
      box: storedBoxOf(parcel),
      units: restored.ordered,
      shaped: restored.shaped,
      placements: restored.placements,
      prefer,
      chosenMaterials: parcel.materials,
      materials,
      charge,
    };
    // Cách thông thường: 1 lần giải mã tham lam trên đúng món của kiện, cùng danh mục thùng đang bật (không xét tồn).
    const greedy = greedyAlternative(input, solveOrder(restored.ordered, boxes, { prefer, materials, charge, greedyOnly: true }));
    const [chosen, ...alternatives] = arrangementAlternatives(input);
    const smaller = smallerBoxes(restored.ordered, input.box, parcel.box_comparison?.rows ?? [], catalog);
    // Thùng nhỏ hơn đã có khối riêng (có số đo) — nhóm "đổi thùng" chỉ giữ các thùng còn lại, không lặp.
    const otherRows = (parcel.box_comparison?.rows ?? []).filter((r) => !smaller.some((b) => b.box_code === r.box_code));
    return {
      prefer,
      proof,
      unavailable_reason: null,
      rows: [
        ...(chosen ? [chosen] : []),
        ...(greedy ? [greedy.row] : []),
        ...alternatives,
        ...otherBoxAlternatives(otherRows, layoutOf),
      ],
      item_rules: itemRules(restored.ordered, restored.shaped, restored.placements),
      checks: hardChecks(restored.shaped, input.box, restored.placements),
      greedy_compare: greedy?.compare ?? null,
      smaller_boxes: smaller,
    };
  }

  async getOrCreateGuide(groupId: string, parcelNo: number, regenerate: boolean): Promise<PackingPlanDocument> {
    const plan = await this.requireActivePlan(groupId);
    const parcel = this.findParcel(plan, parcelNo);
    if (parcel.placements.length === 0) {
      throw new AppException(
        PACKING_ERROR_CODES.GUIDE_NOT_AVAILABLE,
        'Kiện này chưa có cách xếp để hướng dẫn.',
        HttpStatus.CONFLICT,
        { groupId, parcelNo },
      );
    }
    if (parcel.guide && !regenerate) return plan;

    const placements: Placement[] = parcel.placements.map((p) => ({
      item_key: p.item_key,
      sku: p.sku,
      step: p.step,
      x: p.x,
      y: p.y,
      z: p.z,
      dx: p.dx,
      dy: p.dy,
      dz: p.dz,
      orientation: ALL_ORIENTATIONS.includes(p.orientation as Orientation) ? (p.orientation as Orientation) : 'LWH',
      folded: p.folded,
      ...(p.fold_count != null && p.fold_count > 1 && { fold_count: p.fold_count }),
    }));
    let units: PackingUnit[] = [];
    try {
      units = await this.unitsOfParcel(groupId, parcel, plan);
    } catch (error: unknown) {
      this.logger.warn(
        `Không lấy được hồ sơ món cho hướng dẫn (nhóm ${groupId}): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const bagCodes = [
      ...new Set(plan.item_profiles.map((p) => p.zip_bag_code).filter((c): c is string => c !== null)),
    ];
    const bagNames = await this.bagService.namesByCode(bagCodes);
    const profiles = new Map(
      plan.item_profiles.map((p) => [
        p.sku,
        {
          product_category: p.product_category,
          zip_bag:
            p.zip_bag_code === null
              ? null
              : { code: p.zip_bag_code, name: bagNames.get(p.zip_bag_code) ?? p.zip_bag_code, folded: p.zip_bag_folded },
          brand_box: p.has_brand_box === true,
          compressed_pct: p.compressible_pct ?? null,
          sharp_edges: p.has_sharp_edges === true,
        },
      ]),
    );
    const box = storedBoxOf(parcel);
    const facts = describePackingSteps(placements, box, units, profiles);
    // (05/11/2026) Ví dụ mẫu do nhân viên chấm tốt — giống kiện này nhất (loại sản phẩm).
    // AOFP-772 — tra theo MÃ loại sản phẩm: ví dụ mẫu và lưu ý đã duyệt đều lưu mã (trước đây tra bằng tên tiếng Việt
    // của dữ kiện nên không bao giờ khớp, lưu ý gắn loại hàng bị bỏ qua).
    const productTypes = this.categoryCodesOf(plan, parcel);
    const picked = (await this.guideMemory?.pickExamples(productTypes, { planId: plan._id, parcelNo })) ?? [];
    // AOFP-490 — lưu ý từ góp ý đã được Admin duyệt (cùng loại sản phẩm).
    const staffNotes = (await this.guideMemory?.pickGuideNotes(productTypes)) ?? [];
    const guide = await this.guideAi.writeGuide({
      box,
      facts,
      fill_ratio: parcel.fill_ratio,
      materials: parcel.materials.map((m) => ({ name: m.name, quantity: m.quantity, unit: m.unit })),
      examples: picked.map((p) => p.example),
      style_prompt: (await this.settingsService.get()).guideStylePrompt,
      staff_notes: staffNotes,
    });
    await this.recordGuideLog(plan, parcelNo, guide, picked.map((p) => p.ref));
    // Quy trình mẫu của KHO đang đóng nhóm này (kho chưa có bản riêng thì dùng bản chung).
    const warehouseId = this.procedures ? ((await this.orderGroupsService.findOrderGroupById(groupId)).warehouse_id?.toString() ?? null) : null;
    const procedure = await this.procedures?.snapshot(box.kind === 'mailer' ? 'mailer' : 'carton', warehouseId);
    const index = plan.parcels.findIndex((p) => p.parcel_no === parcelNo);
    // Không tăng version: hướng dẫn là lời, không đổi phương án.
    const updated = await this.planModel.findOneAndUpdate(
      { _id: plan._id, version: plan.version, is_active: true },
      {
        $set: {
          [`parcels.${String(index)}.guide`]: {
            source: guide.source,
            model: guide.model,
            fallback_reason: guide.fallback_reason,
            summary: guide.summary,
            steps: guide.steps,
            ...(procedure && { procedure }),
            generated_at: new Date(),
            examples_used: guide.trace.examples_used,
            rating: null,
          },
        },
      },
      { returnDocument: 'after' },
    );
    if (!updated) throw this.versionConflict(groupId);
    return updated;
  }

  // ------------------------------------------------------------------ CP-SAT nền

  /** Chạy CP-SAT cho các đơn chờ chứng minh — gọi KHÔNG chờ (fire-and-forget) sau compute. */
  runCpSatInBackground(tasks: CpSatTask[]): void {
    if (tasks.length === 0) return;
    void this.runCpSat(tasks).catch((error: unknown) => {
      this.logger.error(`CP-SAT nền lỗi: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  async runCpSat(tasks: CpSatTask[]): Promise<void> {
    const packer = this.packerConfig();
    const [materials, boxes] = await Promise.all([this.materialService.planningData(), this.boxService.listActiveSpecs()]);
    for (const task of tasks) {
      if (!packer) {
        await this.applyCpSat(task, null, { boxes, materials });
        continue;
      }
      // Packer không kết nối được: upgradeWithCpSat nuốt lỗi và trả heuristic → phải ghi unavailable, đừng ghi "done" với 0 tổ hợp đã kiểm.
      const http = httpCpSatChecker(packer.baseUrl, packer.timeoutMs);
      const link = { unreachable: false }; // object: TS không theo dõi phép gán trong callback
      const upgraded = await upgradeWithCpSat(
        task.result,
        task.units,
        {
          check: (request) =>
            http.check(request).catch((error: unknown) => {
              link.unreachable = true;
              throw error;
            }),
        },
        {
          availability: task.availability,
          materials,
          charge: task.charge,
          fee: task.fee,
          prefer: task.prefer,
          maxUnits: packer.maxUnits,
          deterministicTimePerCombo: packer.deterministicTimePerCombo,
          wallTimeLimitS: packer.wallTimeLimitS,
        },
      );
      await this.applyCpSat(task, link.unreachable ? null : upgraded, { boxes, materials });
    }
  }

  /**
   * Ghi kết quả CP-SAT của 1 đơn. Đổi KIỆN chỉ khi kế hoạch còn `ready` và
   * chưa ai chỉnh (version không đổi kể từ lần đọc); đã duyệt thì chỉ cập nhật
   * nhãn khi phương án giữ nguyên.
   */
  private async applyCpSat(
    task: CpSatTask,
    upgraded: SolveResult | null,
    ctx: { boxes: BoxSpec[]; materials: CompareBoxesOptions['materials'] },
  ): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const plan = await this.planModel.findOne({ _id: task.planId, is_active: true, revision: task.revision });
      if (!plan) return;
      const order = plan.orders.find((o) => o.order_id.toString() === task.orderId);
      if (order?.cp_sat !== 'pending') return;

      const changed = upgraded !== null && upgraded.parcels !== task.result.parcels;
      const canReplace = changed && plan.status === 'ready';
      // AOFP-310 — CP-SAT đổi kiện: câu lấp đầy + gợi ý cỡ thùng phải tính lại theo thùng mới.
      const replaced = canReplace
        ? withFreshFillNotes(upgraded, task.hasMailers ?? false, {
            materials: ctx.materials,
            charge: task.charge,
            fee: task.fee,
            prefer: task.prefer,
          })
        : null;
      // Kiện gộp: mọi đơn trong bài cùng nhận kết quả; đơn chủ kiện = đơn sớm nhất có hàng trong kiện.
      const bucket = task.owners ? [...new Set(task.owners.values())] : [task.orderId];
      const inBucket = new Set(bucket);
      const orders = plan.orders.map((o) => {
        if (!inBucket.has(o.order_id.toString())) return this.plain(o);
        if (!upgraded) return { ...this.plain(o), cp_sat: 'unavailable' as const };
        if (changed && !canReplace)
          return {
            ...this.plain(o),
            ...cpSatChecksOf(upgraded),
            cp_sat: 'done' as const,
            explanation: [
              ...o.explanation,
              'CP-SAT tìm được phương án tốt hơn sau khi kế hoạch đã duyệt — không tự thay; có thể tính lại nếu cần.',
            ],
          };
        return {
          ...this.plain(o),
          ...cpSatChecksOf(upgraded),
          cp_sat: 'done' as const,
          proof: upgraded.proof,
          explanation: [
            ...(replaced ?? upgraded).explanation,
            ...(task.owners ? o.explanation.filter((l) => l.startsWith('Đóng chung kiện')) : []),
          ],
        };
      });
      const update: Record<string, unknown> = { orders };
      if (replaced) {
        const owners = task.owners;
        const kept = plan.parcels.filter((p) => !inBucket.has(p.order_id.toString())).map((p) => this.plain(p));
        const unitByKey = new Map(task.units.map((u) => [u.item_key, u]));
        const platformIdOf = new Map(plan.orders.map((o) => [o.order_id.toString(), o.platform_order_id]));
        const fresh = replaced.parcels.map((p, i) => {
          const ids = owners ? bucket.filter((id) => p.placements.some((q) => owners.get(q.item_key) === id)) : [task.orderId];
          const primary = ids[0] ?? task.orderId;
          const shared: SharedParcelInfo = owners
            ? {
                orderIds: ids.map((id) => new Types.ObjectId(id)),
                shareGroup: task.orderId,
                placementOwner: (key) => {
                  const id = owners.get(key);
                  return id ? new Types.ObjectId(id) : null;
                },
              }
            : {};
          return toPlanParcel(p, new Types.ObjectId(primary), platformIdOf.get(primary) ?? order.platform_order_id, 10_000 + i, fragileKeysOf(task.units), shared,
            comparisonOf(p, unitsOfSolved(p, unitByKey), ctx.boxes, {
              availability: stockForAlternatives(task.availability, replaced.parcels, i),
              materials: ctx.materials,
              charge: task.charge,
              fee: task.fee,
              prefer: task.prefer,
              excludeBoxCodes: plan.solver.options.exclude_box_codes,
            }));
        });
        // AOFP-772 — kiện CP-SAT vừa thay cũng theo luật thứ tự đặt món như kiện bộ giải tính lần đầu.
        const categoryOfSku = new Map(task.units.map((u) => [u.sku, u.product_category ?? null]));
        for (const parcel of fresh) {
          const ruled = await this.orderRuleOf(parcel.placements, (sku) => categoryOfSku.get(sku) ?? null);
          if (ruled) Object.assign(parcel, ruled);
        }
        update.parcels = renumberParcels([...kept, ...fresh], plan.orders.map((o) => o.order_id));
      }
      const res = await this.planModel.updateOne(
        { _id: plan._id, version: plan.version },
        canReplace ? { $set: update, $inc: { version: 1 } } : { $set: update },
      );
      if (res.matchedCount > 0) {
        this.notifyChanged(plan.order_group_id.toString());
        return;
      }
    }
    this.logger.warn(`Không ghi được kết quả CP-SAT cho đơn ${task.orderId} (kế hoạch đổi liên tục).`);
  }

  // ------------------------------------------------------------------ tiện ích

  private packerConfig(): PackerConfig | null {
    return this.configService.get<PackerConfig | null>('packer.packer', null) ?? null;
  }

  private async requireEditablePlan(groupId: string, expectedVersion: number): Promise<PackingPlanDocument> {
    const plan = await this.requireActivePlan(groupId);
    this.assertStatus(plan, 'ready', 'chỉnh tay');
    if (plan.version !== expectedVersion) throw this.versionConflict(groupId);
    return plan;
  }

  findParcel(plan: PackingPlanDocument, parcelNo: number): PlanParcel {
    const parcel = plan.parcels.find((p) => p.parcel_no === parcelNo);
    if (!parcel) {
      throw new AppException(
        PACKING_ERROR_CODES.PARCEL_NOT_FOUND,
        `Kế hoạch không có kiện ${String(parcelNo)} (có ${String(plan.parcels.length)} kiện).`,
        HttpStatus.NOT_FOUND,
        { parcelNo, parcelCount: plan.parcels.length },
      );
    }
    return parcel;
  }

  /** Món (đúng dạng gốc, đã đệm dễ vỡ) của 1 kiện — dựng lại từ hàng đã lấy của đơn. */
  private async unitsOfParcel(groupId: string, parcel: PlanParcel, plan: PackingPlanDocument): Promise<PackingUnit[]> {
    const allocations = await this.orderGroupsService.allocatePickedItemsToOrders(groupId);
    const units = unitsOfParcelFrom(parcel, expandAllocations(allocations, unitOptionsOf(plan)));
    if (units.length !== new Set(parcel.placements.map((p) => p.item_key)).size) throw this.versionConflict(groupId);
    return units;
  }

  /** 12/12/2026 — mã đổi sang có thể là túi niêm phong (kiện túi đổi túi khác) hoặc thùng. */
  private async containerOf(code: string, shared?: PackLookups): Promise<{ code: string; mailer: MailerSpec | null; box: BoxSpec | null }> {
    const mailer = (await (shared ? shared.mailers() : this.boxService.listActiveMailerSpecs())).find((m) => m.code === code) ?? null;
    if (mailer) return { code, mailer, box: null };
    const known = shared ? (await shared.boxes()).find((b) => b.code === code) : undefined;
    // Không thấy trong danh mục đã nạp thì để boxService báo lỗi "không có thùng" như cũ.
    return { code, mailer: null, box: known ?? (await this.boxService.findActiveSpecByCode(code)) };
  }

  /** Xếp mọi món của kiện vào đúng 1 túi / 1 thùng; không vừa → BOX_DOES_NOT_FIT. */
  private async packSingle(
    units: PackingUnit[],
    container: { code: string; mailer: MailerSpec | null; box: BoxSpec | null },
    plan: PackingPlanDocument,
    parcelNo: number,
    shared?: PackLookups,
  ): Promise<SolvedParcel> {
    const materials = await (shared ? shared.materials() : this.materialService.planningData());
    const charge = await (shared ? shared.charge() : this.chargeOf(plan));
    const notFit = (message: string): AppException =>
      new AppException(PACKING_ERROR_CODES.BOX_DOES_NOT_FIT, message, HttpStatus.UNPROCESSABLE_ENTITY, { boxCode: container.code, parcelNo });
    if (container.mailer) {
      if (!units.every((u) => u.mailer_ok === true)) {
        throw notFit(`Kiện ${String(parcelNo)} có món không đi túi niêm phong được (hàng cứng / dễ vỡ) — chọn thùng carton.`);
      }
      const packed = packIntoMailers(units, [container.mailer], { fit: mailerFitOf(await this.settingsService.get()), charge, materials });
      if (packed?.length === 1 && packed[0]) return packed[0];
      throw notFit(`Túi "${container.code}" không chứa vừa các món của kiện ${String(parcelNo)}.`);
    }
    const result = solveOrder(units, container.box ? [container.box] : [], { materials, charge });
    const [only] = result.parcels;
    if (result.status === 'ok' && result.parcels.length === 1 && only) return only;
    throw notFit(`Thùng "${container.code}" không xếp vừa các món của kiện ${String(parcelNo)}.`);
  }

  private async assertBoxInStock(plan: PackingPlanDocument, code: string, parcelNo: number, extraNeeded = 0): Promise<void> {
    const stock = (await this.boxService.listAvailability({ planId: plan._id })).get(code);
    // AOFP-338 F-45 — kiện đã niêm phong đã trừ tồn thật, kiện đang/đã tháo không cần thùng: không đếm lại
    // (cùng luật giữ chỗ của listAvailability).
    const usedByOthers = plan.parcels.filter(
      (p) =>
        p.parcel_no !== parcelNo &&
        p.box.code === code &&
        !p.box_consumed &&
        p.status !== 'to_unpack' &&
        p.status !== 'voided',
    ).length;
    if (!stock || stock.available - usedByOthers - extraNeeded <= 0) {
      throw new AppException(
        'PKG_BOX_OUT_OF_STOCK',
        `Kho không còn thùng "${code}" trống (tồn ${String(stock?.onHand ?? 0)}, đang giữ chỗ ${String(stock?.reserved ?? 0)}).`,
        HttpStatus.CONFLICT,
        { boxCode: code },
      );
    }
  }

  private assertStatus(plan: PackingPlanDocument, expected: PackingPlan['status'], action: string): void {
    if (plan.status !== expected) throw this.wrongStatus(plan.order_group_id.toString(), plan.status, action);
  }

  private assertNote(reason: string, note: string | undefined): void {
    if (reason === 'OTHER' && !note?.trim()) {
      throw new AppException(
        PACKING_ERROR_CODES.NOTE_REQUIRED,
        'Chọn lý do "Khác" thì phải ghi chú cụ thể.',
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  wrongStatus(groupId: string, status: string, action: string): AppException {
    return new AppException(
      PACKING_ERROR_CODES.WRONG_PLAN_STATUS,
      `Không thể ${action} khi kế hoạch đang ở trạng thái "${status}".`,
      HttpStatus.CONFLICT,
      { groupId, status },
    );
  }

  versionConflict(groupId: string): AppException {
    return new AppException(
      PACKING_ERROR_CODES.VERSION_CONFLICT,
      'Kế hoạch đóng gói vừa được thay đổi — tải lại dữ liệu mới nhất rồi thử lại.',
      HttpStatus.CONFLICT,
      { groupId },
    );
  }

  /** Bản sao thuần (không phải subdocument Mongoose) để ghi lại an toàn. */
  private plain<T>(value: T): Plain<T> {
    const v = value as unknown as { toObject?: () => Plain<T> };
    return typeof v.toObject === 'function' ? v.toObject() : (value);
  }

  private objectId(id: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(
        PACKING_ERROR_CODES.INVALID_ID,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { id },
      );
    }
    return new Types.ObjectId(id);
  }

  private isDuplicateKey(error: unknown): boolean {
    return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000;
  }

  private async runInTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
    const session = await this.connection.startSession();
    try {
      return await session.withTransaction(() => work(session));
    } finally {
      await session.endSession();
    }
  }

  // ------------------------------------------------------------------ thông báo (best-effort)

  private async safeNotify(params: Parameters<NotificationsService['notify']>[0]): Promise<void> {
    try {
      await this.notificationsService.notify(params);
    } catch (error: unknown) {
      this.logger.error(`Gửi thông báo thất bại: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async groupCodeOf(groupId: string): Promise<string> {
    return groupCodeLabel((await this.orderGroupsService.getGroupCodes([groupId])).get(groupId));
  }

  private async notifyPendingPlan(groupId: string, plan: PackingPlanDocument): Promise<void> {
    const blocked = plan.orders.filter((o) => o.status !== 'ok').length;
    const boxSummary =
      blocked === 0
        ? `${String(plan.orders.length)} đơn, ${String(plan.parcels.length)} kiện`
        : `${String(plan.orders.length)} đơn, trong đó ${String(blocked)} đơn chưa xếp hết món`;
    const { title, message } = this.notificationsService.buildPendingPackagingPlanMessage({ groupCode: await this.groupCodeOf(groupId), boxSummary });
    await this.safeNotify({
      recipientRole: UserRole.PACKAGING_STAFF,
      type: NotificationType.PENDING_APPROVAL,
      severity: 'info',
      title,
      message,
      relatedEntityType: 'order_group',
      relatedEntityId: groupId,
    });
  }
}

const CATEGORY_SET: ReadonlySet<string> = new Set(PRODUCT_CATEGORY_VALUES);
function isProductCategory(value: string): value is (typeof PRODUCT_CATEGORY_VALUES)[number] {
  return CATEGORY_SET.has(value);
}
