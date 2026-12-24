/**
 * ===================================================================
 * Tính cước vận chuyển — hàm THUẦN (30/09/2026)
 * ===================================================================
 * Cước = tổng cước từng KIỆN. Mỗi kiện tính theo khối lượng tính cước =
 * max(cân thực, cân quy đổi thể tích) — chuẩn ngành: hãng thu theo số lớn hơn.
 * Bảng cước theo bậc khối lượng; vượt bậc cuối thì cộng theo mỗi 500 g.
 * Số trong bảng cước là DỮ LIỆU CẤU HÌNH (đánh dấu `is_sample` khi là số mẫu),
 * không phải cước thật của hãng nào.
 * ===================================================================
 */
import { type OuterDimensionsMm, volumetricWeightG } from '../../../common/utils/units';

// Công thức cân quy đổi dùng chung (AOFP-357) — giữ export cũ cho các chỗ đang import từ đây.
export { type OuterDimensionsMm, volumetricWeightG };

export interface RateBand {
  /** Bậc áp dụng cho khối lượng tính cước ≤ giá trị này (g). */
  up_to_g: number;
  price_vnd: number;
}

export interface RateService {
  code: string;
  name: string;
  eta_min_days: number;
  eta_max_days: number;
  /** Tăng dần theo up_to_g. */
  bands: RateBand[];
  /** Vượt bậc cuối: cộng mỗi 500 g (làm tròn lên). */
  extra_price_vnd_per_500g: number;
}

/** Khối lượng tính cước của 1 kiện (g) = max(cân thực, cân quy đổi). */
export function chargeableWeightG(
  actualG: number,
  outer: OuterDimensionsMm,
  divisor: number,
): number {
  return Math.max(Math.ceil(actualG), volumetricWeightG(outer, divisor));
}

/** Giá cước của 1 kiện theo bảng bậc của dịch vụ. */
export function priceForWeight(service: RateService, weightG: number): number {
  const bands = [...service.bands].sort((a, b) => a.up_to_g - b.up_to_g);
  const last = bands[bands.length - 1];
  if (!last) return 0;
  const hit = bands.find((b) => weightG <= b.up_to_g);
  if (hit) return hit.price_vnd;
  const over = weightG - last.up_to_g;
  return (
    last.price_vnd + Math.ceil(over / 500) * service.extra_price_vnd_per_500g
  );
}

export interface ParcelInput {
  orderId: string | null;
  /** AOFP-224 — mọi đơn có hàng trong kiện (kiện gộp cùng người nhận); bỏ trống = [orderId]. */
  orderIds?: string[];
  cartonIndex: number;
  /** C4 (14/10/2026) — số kiện trong kế hoạch (dùng khi tạo vận đơn hãng theo kiện). */
  parcelNo?: number;
  actualG: number;
  outer: OuterDimensionsMm;
  /** Món trong kiện theo từng đơn — dùng chia COD và khai giá trị hàng. */
  contents?: { orderId: string; sku: string; quantity: number }[];
}

export interface ParcelQuote {
  orderId: string | null;
  orderIds?: string[];
  cartonIndex: number;
  parcelNo?: number;
  actualG: number;
  volumetricG: number;
  chargeableG: number;
  costVnd: number;
}

export interface ServiceQuote {
  carrierCode: string;
  carrierName: string;
  serviceCode: string;
  serviceName: string;
  etaMinDays: number;
  etaMaxDays: number;
  parcels: ParcelQuote[];
  totalChargeableG: number;
  totalCostVnd: number;
  isSample: boolean;
  /** C4 (14/10/2026) — true = cước do API hãng thật trả (GHN preview), không phải bảng cước. */
  isLive?: boolean;
  /** C4 — hãng không báo giá được (VD sai địa chỉ) → dịch vụ không chọn được, kèm lý do. */
  unavailableReason?: string | null;
  /** C4 — giá trị hệ thống tự bổ sung vì đơn bị che (VD tỉnh mặc định, SĐT demo). */
  assumptions?: string[];
}

export function quoteService(
  carrier: {
    code: string;
    name: string;
    volumetric_divisor: number;
    is_sample: boolean;
  },
  service: RateService,
  parcels: ParcelInput[],
): ServiceQuote {
  const quoted = parcels.map((parcel): ParcelQuote => {
    const volumetricG = volumetricWeightG(
      parcel.outer,
      carrier.volumetric_divisor,
    );
    const chargeableG = Math.max(Math.ceil(parcel.actualG), volumetricG);
    return {
      orderId: parcel.orderId,
      ...(parcel.orderIds ? { orderIds: parcel.orderIds } : {}),
      cartonIndex: parcel.cartonIndex,
      ...(parcel.parcelNo !== undefined ? { parcelNo: parcel.parcelNo } : {}),
      actualG: parcel.actualG,
      volumetricG,
      chargeableG,
      costVnd: priceForWeight(service, chargeableG),
    };
  });
  return {
    carrierCode: carrier.code,
    carrierName: carrier.name,
    serviceCode: service.code,
    serviceName: service.name,
    etaMinDays: service.eta_min_days,
    etaMaxDays: service.eta_max_days,
    parcels: quoted,
    totalChargeableG: quoted.reduce((sum, p) => sum + p.chargeableG, 0),
    totalCostVnd: quoted.reduce((sum, p) => sum + p.costVnd, 0),
    isSample: carrier.is_sample,
  };
}

export type ShippingStrategy = 'cheapest' | 'fastest' | 'fixed';

/**
 * Ngưỡng GHN (service_type_id 2 vs 5): Hàng nhẹ &lt; 20 kg, Hàng nặng ≥ 20 kg.
 * So với tổng cân tính cước các kiện của nhóm (cùng số kg hiện trên màn Giao hàng).
 */
export const GHN_HEAVY_MIN_CHARGEABLE_G = 20_000;

/** Tổng cân tính cước (g) của các kiện theo hệ số quy đổi của hãng. */
export function totalChargeableForParcels(
  parcels: readonly ParcelInput[],
  volumetricDivisor: number,
): number {
  return parcels.reduce(
    (sum, parcel) => sum + chargeableWeightG(parcel.actualG, parcel.outer, volumetricDivisor),
    0,
  );
}

/**
 * LIGHT chỉ khi &lt; 20 kg; HEAVY chỉ khi ≥ 20 kg. Mã dịch vụ khác (BIKE, ECO…) luôn qua.
 */
export function serviceFitsChargeableWeight(
  serviceCode: string,
  totalChargeableG: number,
): boolean {
  const code = serviceCode.trim().toUpperCase();
  if (code === 'LIGHT') return totalChargeableG < GHN_HEAVY_MIN_CHARGEABLE_G;
  if (code === 'HEAVY') return totalChargeableG >= GHN_HEAVY_MIN_CHARGEABLE_G;
  return true;
}

/**
 * Chọn dịch vụ đề xuất theo chiến lược của Store Owner. `fixed` = dịch vụ mặc
 * định đã cấu hình (nếu còn hợp lệ), không có thì rơi về rẻ nhất. Hòa thì rẻ
 * hơn / nhanh hơn / mã nhỏ hơn (xác định).
 */
export function pickRecommended(
  quotes: ServiceQuote[],
  strategy: ShippingStrategy,
  fixed: { carrierCode: string | null; serviceCode: string | null },
): ServiceQuote | null {
  if (quotes.length === 0) return null;
  const byCost = (a: ServiceQuote, b: ServiceQuote): number =>
    a.totalCostVnd - b.totalCostVnd ||
    a.etaMaxDays - b.etaMaxDays ||
    a.serviceCode.localeCompare(b.serviceCode);
  const byEta = (a: ServiceQuote, b: ServiceQuote): number =>
    a.etaMaxDays - b.etaMaxDays ||
    a.etaMinDays - b.etaMinDays ||
    a.totalCostVnd - b.totalCostVnd ||
    a.serviceCode.localeCompare(b.serviceCode);
  if (strategy === 'fixed') {
    const hit = quotes.find(
      (q) =>
        q.carrierCode === fixed.carrierCode &&
        q.serviceCode === fixed.serviceCode,
    );
    if (hit) return hit;
  }
  return [...quotes].sort(strategy === 'fastest' ? byEta : byCost)[0] ?? null;
}
