import { createHash } from 'crypto';
import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, type Types } from 'mongoose';
import { PRODUCT_CATEGORY_LABELS, PRODUCT_CATEGORY_VALUES } from '../../common/enums/product-category.enum';
import { AppException } from '../../common/exceptions/app-exception';
import type { PackableItem } from '../../common/interfaces/packaging.interface';
import { resolveOuterRequirement, type OuterRequirement } from '../../common/enums/outer-requirement.enum';
import { RedisCacheService } from '../../common/redis/redis-cache.service';
import { mapWithConcurrency } from '../../common/utils/concurrency.util';
import type { BagSize } from '../packaging/bag-fit.util';
import type { BoxSpec, DimensionsMm, MailerSpec, MaterialPlanning, PackingUnit } from '../packaging/engine/types';
import { expandToUnits } from '../packaging/engine/units';
import { PackagingBagService } from '../packaging/packaging-bag.service';
import { PackagingBoxService } from '../packaging/packaging-box.service';
import { PackagingMaterialService } from '../packaging/packaging-material.service';
import { ORD_GROUP_ERROR_CODES } from '../order-groups/order-groups.errors';
import { OrderGroupsService } from '../order-groups/order-groups.service';
import { packableItemOf } from '../product-master/packable-item.util';
import { ProductMasterService } from '../product-master/product-master.service';
import { ProductMaster, type ProductMasterDocument } from '../product-master/schemas/product-master.schema';
import { PACKING_ERROR_CODES } from './packing.errors';
import { PackingGuideMemoryService, type BoxPreference } from './packing-guide-memory.service';
import { mailerFitOf, PackingPlanService } from './packing-plan.service';
import { ReconfigureLearningService } from './reconfigure-learning.service';
import { PackingSettingsService } from './packing-settings.service';
import { solveBucket, type BucketInput } from './solver/solve-bucket';
import { runSolveBucket } from './solver/solve-bucket.runner';
import type { MailerSolveOptions } from './solver/solve-with-mailers';
import { SOLVER_VERSION, type ChargeRule } from './solver';
import type { SolvedParcel, SolvePreference } from './solver/types';
import { toItemProfiles } from './utils/item-profiles.util';
import { expectedZipBags, type ZipPricedProfile } from './utils/parcels.util';
import { bucketAllocations, prefixUnits } from './utils/shared-parcel.util';

export type EstimateLineKind = 'box' | 'mailer' | 'material' | 'zip_bag';

export interface EstimateLine {
  kind: EstimateLineKind;
  code: string;
  name: string;
  quantity: number;
  costVnd: number;
}

/** Vì sao kiện được đóng như vậy: FE dịch mã ra câu (vi/en). */
export type EstimateReason = 'fragile' | 'box_required' | 'mailer' | 'zip_bag' | 'brand_box' | 'compressed' | 'sharp_edge';

export interface EstimateParcel {
  boxCode: string;
  boxName: string;
  boxKind: 'box' | 'mailer';
  /** Kích thước ngoài của kiện (mm) + cân: #652 dùng để hỏi cước. */
  outerMm: DimensionsMm;
  estimatedWeightG: number;
  billableWeightG: number;
  items: { sku: string; quantity: number }[];
  lines: EstimateLine[];
  costVnd: number;
  reasons: EstimateReason[];
}

export interface PackingEstimate {
  parcelCount: number;
  totalVnd: number;
  parcels: EstimateParcel[];
  /** SKU chưa có hồ sơ đóng gói được kho xác nhận: chưa ước tính được. */
  notReady: string[];
  /** Món không thùng / túi nào chứa vừa. */
  unplaced: { sku: string; reason: string }[];
}

/** Quy cách đang sửa dở của một SKU: các trường của `PackableItem` trừ mã và số lượng. */
export type DraftProfile = Omit<PackableItem, 'sku' | 'quantity' | 'model_id'>;

/** Một dòng của bảng "Chi phí bao bì theo sản phẩm". */
export interface SkuCostRow {
  productId: string;
  sku: string;
  name: string | null;
  category: string | null;
  isFragile: boolean;
  hasBrandBox: boolean;
  /** % ép của hàng mềm; null = không ép. */
  compressiblePct: number | null;
  hasSharpEdges: boolean;
  outerRequirement: OuterRequirement | null;
  /** Ước tính khi gửi lẻ 1 cái; null = hồ sơ đọc ra không đủ số đo. */
  estimate: PackingEstimate | null;
}

export interface SkuCostPage {
  items: SkuCostRow[];
  total: number;
  page: number;
  limit: number;
}

/** Khoá lưu tạm đã gồm mọi đầu vào nên không bao giờ cũ; hạn chỉ để Redis tự dọn. */
const ESTIMATE_TTL_S = 24 * 3600;
/** Số SKU giải cùng lúc khi lưu tạm trống (mỗi lượt giải 1 món chỉ vài mili giây, giới hạn để không dồn truy vấn luật ưu tiên). */
const SKU_COST_CONCURRENCY = 4;

/** Dưới ngưỡng này giải ngay trên luồng gọi (vài mili giây); nhiều hơn thì đẩy sang worker như lúc lập kế hoạch thật. */
const INLINE_SOLVE_MAX_UNITS = 3;
/** "Không trừ tồn": ước tính cho sản phẩm không phụ thuộc hôm nay kho hết thùng nào. */
const UNLIMITED_STOCK = 1_000_000;

/** Một kiện bộ giải trả về → các khoản tiền bao bì. Hàm thuần để test. */
export function estimateParcel(
  solved: SolvedParcel,
  profiles: readonly ZipPricedProfile[],
  bagNames: ReadonlyMap<string, string>,
): EstimateParcel {
  const kind = solved.box.kind ?? 'box';
  const vnd = (value: number | null | undefined): number => Math.round(value ?? 0);
  const zip = expectedZipBags(solved.placements, profiles);
  const lines: EstimateLine[] = [
    { kind, code: solved.box.code, name: solved.box.name, quantity: 1, costVnd: vnd(solved.box.price_vnd) },
    ...solved.materials.map((m): EstimateLine => ({ kind: 'material', code: m.code, name: m.name, quantity: m.quantity, costVnd: vnd(m.cost_vnd) })),
    ...zip.map((b): EstimateLine => ({ kind: 'zip_bag', code: b.code, name: bagNames.get(b.code) ?? b.code, quantity: b.quantity, costVnd: b.cost_vnd })),
  ];
  const items = new Map<string, number>();
  for (const q of solved.placements) items.set(q.sku, (items.get(q.sku) ?? 0) + 1);
  const reasons: EstimateReason[] = [];
  if (solved.units.some((u) => u.is_fragile)) reasons.push('fragile');
  else if (kind === 'mailer') reasons.push('mailer');
  else if (solved.units.some((u) => !u.mailer_ok)) reasons.push('box_required');
  if (zip.length > 0) reasons.push('zip_bag');
  if (solved.units.some((u) => u.brand_box)) reasons.push('brand_box');
  if (solved.units.some((u) => u.compressed_pct)) reasons.push('compressed');
  if (solved.units.some((u) => u.sharp_edges && !u.is_fragile)) reasons.push('sharp_edge');
  return {
    boxCode: solved.box.code,
    boxName: solved.box.name,
    boxKind: kind,
    outerMm: solved.box.outer,
    estimatedWeightG: solved.estimated_package_weight_g,
    billableWeightG: solved.billable_weight_g,
    items: [...items].map(([sku, quantity]) => ({ sku, quantity })),
    lines,
    costVnd: lines.reduce((sum, line) => sum + line.costVnd, 0),
    reasons,
  };
}

/**
 * AOFP-763 — ƯỚC TÍNH tiền bao bì bằng cách cho bộ giải chạy thử: cùng danh mục, cùng luật vật tư, cùng cài đặt như lúc lập kế
 * hoạch thật (`PackingPlanService.compute`) nên con số khớp lúc đóng. Không ghi DB, không chạy CP-SAT, không bảng so sánh thùng.
 */
@Injectable()
export class PackingEstimateService {
  private readonly logger = new Logger(PackingEstimateService.name);

  constructor(
    private readonly planService: PackingPlanService,
    private readonly orderGroupsService: OrderGroupsService,
    private readonly boxService: PackagingBoxService,
    private readonly materialService: PackagingMaterialService,
    private readonly bagService: PackagingBagService,
    private readonly settingsService: PackingSettingsService,
    @InjectModel(ProductMaster.name) private readonly productModel: Model<ProductMasterDocument>,
    @Optional() private readonly guideMemory?: PackingGuideMemoryService,
    @Optional() private readonly productMaster?: ProductMasterService,
    @Optional() private readonly cache?: RedisCacheService,
    // AOFP-772 — luật thùng tự học từ các lần cấu hình lại, để ước tính ra đúng thùng kế hoạch thật sẽ chọn.
    @Optional() private readonly learning?: ReconfigureLearningService,
  ) {}

  /** Gửi các sản phẩm này trong MỘT đơn thì tốn bao nhiêu bao bì. Dùng toàn bộ thùng đang bật, không trừ tồn. */
  async estimateProducts(lines: { productId: string; quantity: number; profile?: DraftProfile }[]): Promise<PackingEstimate> {
    const products = await this.productModel
      .find({ _id: { $in: lines.map((l) => l.productId) } })
      .select(
        'seller_sku packaging_profile_status is_fragile dimension orientation_rule max_stack_load_kg product_category model_id zip_bag_code zip_bag_folded can_fold_in_half outer_requirement has_brand_box compressible_pct has_sharp_edges',
      )
      .lean();
    const byId = new Map(products.map((p) => [p._id.toString(), p]));
    const items: PackableItem[] = [];
    const notReady: string[] = [];
    for (const line of lines) {
      const product = byId.get(line.productId);
      if (!product) {
        throw new AppException(PACKING_ERROR_CODES.ESTIMATE_PRODUCT_NOT_FOUND, 'Không tìm thấy sản phẩm cần ước tính.', HttpStatus.NOT_FOUND, {
          productId: line.productId,
        });
      }
      // Quy cách đang sửa dở (hộp quy cách chưa lưu) thay cho hồ sơ đã lưu, kể cả khi SKU chưa từng được đo.
      const item = line.profile
        ? { sku: product.seller_sku, quantity: line.quantity, ...line.profile }
        : packableItemOf(product.seller_sku, line.quantity, product);
      if (item) items.push(item);
      else notReady.push(product.seller_sku);
    }
    if (notReady.length > 0) return { parcelCount: 0, totalVnd: 0, parcels: [], notReady, unplaced: [] };
    return this.solve([{ items, shared: false }], null);
  }

  /** Nhóm đơn chưa có kế hoạch: ước theo số ĐẶT, chia từng đơn như kế hoạch thật, tồn thùng thật của kho. */
  async estimateGroup(groupId: string): Promise<PackingEstimate> {
    const group = await this.orderGroupsService.findOrderGroupById(groupId);
    let allocations: Awaited<ReturnType<OrderGroupsService['allocatePickedItemsToOrders']>>;
    try {
      allocations = await this.orderGroupsService.allocatePickedItemsToOrders(groupId, 'ordered');
    } catch (error: unknown) {
      const skus = notReadySkus(error);
      if (!skus) throw error;
      return { parcelCount: 0, totalVnd: 0, parcels: [], notReady: skus, unplaced: [] };
    }
    const buckets = bucketAllocations(allocations, group.platform).map((bucket) => ({
      shared: bucket.length > 1,
      items: bucket.flatMap((a) => a.items),
      perOrder: bucket.map((a) => ({ platformOrderId: a.platform_order_id, items: a.items })),
    }));
    const availability = await this.boxService.listAvailability({ groupId });
    return this.solve(buckets, new Map([...availability].map(([code, a]) => [code, a.available])));
  }

  /**
   * Bảng "gửi lẻ 1 cái thì tốn bao nhiêu bao bì" cho các SKU đã đo, một dòng cho một hàng thật (Lazada + website cùng SKU gộp lại).
   * Mỗi dòng là một lượt chạy thử, lưu tạm Redis theo (danh mục + giá + luật + cài đặt, quy cách của SKU): mở lại trang không giải lại.
   * shortcut: lọc loại hàng và phân trang trong bộ nhớ trên tối đa 200 SKU của `listProfiles`; nhiều SKU hơn thì chuyển sang truy vấn có phân trang.
   */
  async skuCosts(query: { page: number; limit: number; category?: string; search?: string }): Promise<SkuCostPage> {
    if (!this.productMaster) return { items: [], total: 0, page: query.page, limit: query.limit };
    const ready = await this.productMaster.listProfiles({ status: 'ready', search: query.search });
    const products = (await this.productMaster.groupSameProduct(ready as (ProductMaster & { _id: Types.ObjectId })[]))
      .map((g) => g.representative)
      .filter((p) => !query.category || (p.product_category as string | undefined) === query.category);
    const pageRows = products.slice((query.page - 1) * query.limit, query.page * query.limit);
    const ctx = await this.loadContext();
    const items = await mapWithConcurrency(pageRows, SKU_COST_CONCURRENCY, async (p): Promise<SkuCostRow> => {
      const item = packableItemOf(p.seller_sku, 1, p);
      return {
        productId: p._id.toString(),
        sku: p.seller_sku,
        name: p.product_name ?? null,
        category: p.product_category ?? null,
        isFragile: p.is_fragile ?? false,
        hasBrandBox: p.has_brand_box === true,
        compressiblePct: p.is_fragile ? null : (p.compressible_pct ?? null),
        hasSharpEdges: p.has_sharp_edges === true,
        outerRequirement: item ? resolveOuterRequirement(item) : null,
        estimate: item ? await this.cachedSingle(ctx, item) : null,
      };
    });
    return { items, total: products.length, page: query.page, limit: query.limit };
  }

  /** Ước tính 1 cái của một quy cách, có lưu tạm. Lỗi Redis thì giải lại, không làm trang lỗi. */
  private async cachedSingle(ctx: SolveContext, item: PackableItem): Promise<PackingEstimate> {
    const category = item.product_category ?? '';
    const preference = await ctx.preferenceOf(category ? [category] : []);
    // model_id chỉ để dựng hình 3D, không ảnh hưởng tiền bao bì.
    const profile = hash([{ ...item, model_id: null }, preference?.boxCode ?? null]);
    const key = `pkg-estimate:v1:${ctx.fingerprint}:${profile}`;
    const hit = await this.cache?.getTemp(key).catch((): null => null);
    if (hit) return JSON.parse(hit) as PackingEstimate;
    const estimate = await this.solveWith(ctx, [{ items: [item], shared: false }], null);
    await this.cache?.setTemp(key, JSON.stringify(estimate), ESTIMATE_TTL_S).catch((error: unknown) => {
      this.logger.warn(`Không lưu được ước tính bao bì vào Redis: ${error instanceof Error ? error.message : String(error)}`);
    });
    return estimate;
  }

  /** Danh mục, luật, cài đặt của một lượt ước tính: nạp MỘT lần rồi dùng cho mọi bài giải của lượt đó. */
  private async loadContext(): Promise<SolveContext> {
    const settings = await this.settingsService.get();
    const [boxes, materials, charge, mailers, bags] = await Promise.all([
      this.boxService.listActiveSpecs(),
      this.materialService.planningData(),
      this.planService.resolveChargeRule(),
      settings.mailerEnabled ? this.boxService.listActiveMailerSpecs() : Promise.resolve([]),
      this.bagService.list(true),
    ]);
    const mailerOptions: MailerSolveOptions = {
      mailers,
      fit: mailerFitOf(settings),
      splitMinSavingVnd: settings.splitMinSavingVnd,
      fee: { firstStepVnd: settings.estFeeFirstStepVnd, perExtraStepVnd: settings.estFeePerExtraStepVnd },
    };
    const byCode = <T extends { code: string }>(list: T[]): T[] => [...list].sort((a, b) => a.code.localeCompare(b.code));
    const memo = new Map<string, Promise<BoxPreference | null>>();
    return {
      boxes,
      mailers,
      materials,
      charge,
      bags,
      mailerOptions,
      bagNames: new Map(bags.map((b) => [b.code, b.name])),
      unitOptions: { fragileCushionMm: settings.fragileCushionMm },
      prefer: settings.defaultPrefer,
      // Mọi thứ làm đổi kết quả ước tính: đổi một giá, một luật hay một cài đặt là khoá lưu tạm đổi theo.
      fingerprint: hash([
        SOLVER_VERSION,
        byCode(boxes),
        byCode(mailers),
        byCode(materials.catalog),
        materials.rules,
        charge,
        byCode(bags.map((b) => ({ code: b.code, width_mm: b.width_mm, length_mm: b.length_mm, price_vnd: b.price_vnd ?? null }))),
        [settings.fragileCushionMm, settings.defaultPrefer, settings.mailerEnabled, mailerOptions.fit, mailerOptions.splitMinSavingVnd, mailerOptions.fee],
      ]),
      // AOFP-490 — luật ưu tiên thùng đã duyệt cũng áp cho ước tính, để ra đúng thùng kế hoạch thật sẽ chọn.
      preferenceOf: (types) => {
        const key = [...types].sort().join('+');
        let found = memo.get(key);
        if (!found) {
          found = (async () => (await this.guideMemory?.boxPreferenceFor(types)) ?? (await this.learning?.boxRuleFor(types)) ?? null)();
          memo.set(key, found);
        }
        return found;
      },
    };
  }

  /** Mỗi `bucket` là một bài giải (một đơn, hoặc các đơn website cùng người nhận đóng chung). `stock` null = không trừ tồn. */
  private async solve(buckets: SolveBucketSpec[], stock: Map<string, number> | null): Promise<PackingEstimate> {
    return this.solveWith(await this.loadContext(), buckets, stock);
  }

  private async solveWith(ctx: SolveContext, buckets: SolveBucketSpec[], stock: Map<string, number> | null): Promise<PackingEstimate> {
    const { boxes, mailers, materials, charge, bags, mailerOptions, bagNames, unitOptions, prefer } = ctx;
    const remaining = stock ?? new Map([...boxes, ...mailers].map((b) => [b.code, UNLIMITED_STOCK]));

    const parcels: EstimateParcel[] = [];
    const unplaced: PackingEstimate['unplaced'] = [];
    for (const bucket of buckets) {
      const units: PackingUnit[] =
        bucket.shared && bucket.perOrder
          ? bucket.perOrder.flatMap((o) => prefixUnits(expandToUnits(o.items, unitOptions), o.platformOrderId))
          : expandToUnits(bucket.items, unitOptions);
      if (units.length === 0) continue;
      const types = [...new Set(units.map((u) => u.product_category).filter((c): c is string => typeof c === 'string' && c !== ''))];
      const preference = await ctx.preferenceOf(types);
      const input: BucketInput = {
        units,
        boxes,
        solveOptions: { availability: new Map(remaining), materials, excludeBoxCodes: [], prefer, charge, fee: mailerOptions.fee },
        mailerOptions,
        preference: preference ? { boxCode: preference.boxCode, label: types.map(categoryLabel).join(' + ') } : null,
        compare: { materials, charge, fee: mailerOptions.fee, prefer, excludeBoxCodes: [], mailers, mailerFit: mailerOptions.fit },
        skipCompare: true,
      };
      const { result } = units.length <= INLINE_SOLVE_MAX_UNITS ? solveBucket(input) : await runSolveBucket(input);
      const profiles = toItemProfiles(bucket.items, bags);
      for (const solved of result.parcels) {
        remaining.set(solved.box.code, (remaining.get(solved.box.code) ?? 0) - 1);
        parcels.push(estimateParcel(solved, profiles, bagNames));
      }
      const skuOf = new Map(units.map((u) => [u.item_key, u.sku]));
      for (const u of result.unplaced) unplaced.push({ sku: skuOf.get(u.item_key) ?? u.item_key, reason: u.reason });
    }
    return {
      parcelCount: parcels.length,
      totalVnd: parcels.reduce((sum, p) => sum + p.costVnd, 0),
      parcels,
      notReady: [],
      unplaced,
    };
  }
}

interface SolveBucketSpec {
  items: PackableItem[];
  shared: boolean;
  perOrder?: { platformOrderId: string; items: PackableItem[] }[];
}

interface SolveContext {
  boxes: BoxSpec[];
  mailers: MailerSpec[];
  materials: MaterialPlanning;
  charge: ChargeRule;
  bags: (BagSize & { code: string; name: string; price_vnd?: number | null })[];
  mailerOptions: MailerSolveOptions;
  bagNames: Map<string, string>;
  unitOptions: { fragileCushionMm: number };
  prefer: SolvePreference;
  fingerprint: string;
  preferenceOf: (types: string[]) => Promise<BoxPreference | null>;
}

const hash = (value: unknown): string => createHash('sha1').update(JSON.stringify(value)).digest('hex').slice(0, 16);

function categoryLabel(type: string): string {
  return (PRODUCT_CATEGORY_VALUES as readonly string[]).includes(type) ? PRODUCT_CATEGORY_LABELS[type as keyof typeof PRODUCT_CATEGORY_LABELS] : type;
}

/** SKU chưa đo trong lỗi `PACKAGING_PROFILE_NOT_READY` của order-groups; null = lỗi khác. */
function notReadySkus(error: unknown): string[] | null {
  if (!(error instanceof AppException) || error.errorCode !== ORD_GROUP_ERROR_CODES.PACKAGING_PROFILE_NOT_READY) return null;
  const { skus, sku } = error.details ?? {};
  if (Array.isArray(skus)) return skus.filter((s): s is string => typeof s === 'string');
  return typeof sku === 'string' ? [sku] : [];
}
