import { isStorefrontPlatform } from '../marketplace-integration/enums/platform.enum';
import { STANDARD_SHIPPING_FEE } from '../storefront/storefront-pricing';
import { ReturnStatus, ReturnType } from './enums/return.enums';

/**
 * 25/12/2026 — SHOP MẤT BAO NHIÊU cho 1 lần trả hàng (chỉ AURELLE, Chợ Phiên). Hàm thuần, không đụng DB.
 *
 * Quy tắc Thuận chốt 24–25/12/2026 (CLAUDE.md, "QUY TẮC TIỀN CUỐI CÙNG"):
 * - Shop luôn chịu ship chuyến về và chuyến gửi hàng đổi; giao thất bại chịu thêm chuyến đi.
 * - Phí chuyến về chưa có số thật thì tính BẰNG phí chuyến đi của chính kiện đó (GHN và Ahamove như nhau).
 * - Thùng: khách gửi về đúng thùng và kho nhập lại dùng tiếp được thì không mất; còn lại thì mất.
 * - Bịch niêm phong, vật tư đóng gói: khách đã xé thì mất. Giao thất bại thì khách chưa mở, NHÂN VIÊN kho mở ra nên
 *   coi như còn dùng được, không tính lỗ (Thuận chốt 25/12/2026).
 * - Tiền hoàn cho khách KHÔNG nằm ở đây (đã trừ vào doanh thu).
 */

/** Khách gửi hàng về bằng gì. null / không có = phiếu cũ, kho chưa ghi. */
export const RETURN_BOX_STATES = ['own_reusable', 'own_damaged', 'other_packaging'] as const;
export type ReturnBoxState = (typeof RETURN_BOX_STATES)[number];

/** Số tiền ship lấy từ đâu. Trừ `carrier` và `manual`, mọi nguồn đều là ƯỚC TÍNH. */
export type ShippingFeeSource =
  | 'carrier' // hãng đã tính thật
  | 'manual' // Admin / Chủ cửa hàng nhập
  | 'outbound' // bằng phí chuyến đi của chính kiện đó
  | 'default' // phí ship niêm yết của website
  | 'none'; // không có chuyến nào phải trả

export interface ShippingCostLine {
  /** null = chưa biết, không được coi là 0. */
  amountVnd: number | null;
  source: ShippingFeeSource;
  estimated: boolean;
}

export interface PackagingPiece {
  code: string | null;
  name: string;
  quantity: number;
  costVnd: number;
}

/** 1 kiện đã đóng của đơn được trả, gồm phí hãng tính lúc đi. */
export interface ReturnedParcel {
  parcelNo: number;
  /** 'mailer' = bịch niêm phong: cắt ra là bỏ, không bao giờ thu hồi. */
  kind: 'box' | 'mailer';
  packCode: string;
  packName: string;
  packPriceVnd: number;
  materials: PackagingPiece[];
  /** Hãng thu cho kiện này lúc đi; null = không có số. */
  feeTotalVnd: number | null;
}

export interface ReturnCostInput {
  platform: string;
  type: ReturnType;
  status: ReturnStatus;
  boxState: ReturnBoxState | null;
  packagingInspection: readonly { material_code: string; quantity: number; recovered_to_reuse: boolean }[];
  /** Phí chuyến về đã ghi: hãng tính thật hoặc người có quyền nhập. */
  recordedReturnFee: { amountVnd: number; source: 'carrier' | 'manual' } | null;
  parcels: readonly ReturnedParcel[];
  /** Kiện đã tính bao bì ở phiếu khác của cùng nhóm (2 đơn chung thùng trả 2 lần): không tính lần 2. */
  settledParcelNos?: ReadonlySet<number>;
  /**
   * Phiếu của chính đơn hàng đổi (EXC-…): chuyến đi và bao bì của đơn này đã tính ở phiếu đổi hàng sinh ra nó,
   * nên ở đây chỉ còn phí chuyến về.
   */
  exchangeOrder?: boolean;
  /** Kiện về kho còn nguyên rồi giao lại: chỉ mất hai chuyến xe, thùng và vật tư vẫn dùng tiếp. */
  redelivered?: boolean;
  /** Chỉ phiếu đổi hàng: kiện gửi hàng mới. null = chưa tạo đơn thay thế. */
  replacement: { feeVnd: number | null; packagingVnd: number | null } | null;
}

export type ReturnCostStatus =
  | 'ready' // đủ số
  | 'pending' // phiếu chưa kiểm xong, hoặc hàng đổi chưa đi
  | 'missing_fee' // chưa biết phí ship chuyến về
  | 'not_applicable' // sàn khác (Lazada, Tiki)
  | 'no_cost'; // từ chối, hủy, hoàn tiền không cần trả hàng

export interface ReturnCost {
  status: ReturnCostStatus;
  outboundShipping: ShippingCostLine;
  returnShipping: ShippingCostLine;
  exchangeShipping: ShippingCostLine;
  /** Thùng của đơn gốc. `unchecked` = kho không ghi kiểm thùng (phiếu cũ), tính như mất. */
  box: { state: ReturnBoxState | 'unchecked' | 'settled' | 'none'; costVnd: number; recoveredVnd: number };
  /** Bịch niêm phong + vật tư của đơn gốc. */
  materials: { costVnd: number; recoveredVnd: number };
  exchangePackagingVnd: number | null;
  /** null khi chưa đủ số — màn hình ghi "Chưa tính", không ghi 0 đ. */
  totalVnd: number | null;
  estimated: boolean;
}

const NO_SHIPPING: ShippingCostLine = { amountVnd: 0, source: 'none', estimated: false };

const estimate = (amountVnd: number, source: ShippingFeeSource): ShippingCostLine => ({
  amountVnd: Math.round(amountVnd),
  source,
  estimated: true,
});

/** Phí chuyến về: số đã ghi → bằng phí chuyến đi → phí niêm yết của website khi không biết phí chuyến đi. */
export function returnShippingOf(input: Pick<ReturnCostInput, 'type' | 'recordedReturnFee' | 'parcels' | 'settledParcelNos'>): ShippingCostLine {
  if (input.recordedReturnFee) {
    return { amountVnd: input.recordedReturnFee.amountVnd, source: input.recordedReturnFee.source, estimated: false };
  }
  if (input.type === ReturnType.FAILED_DELIVERY) {
    // Hãng chở từng kiện về; kiện chung của 2 phiếu chỉ tính ở 1 phiếu.
    const own = input.parcels.filter((p) => !input.settledParcelNos?.has(p.parcelNo));
    if (own.length === 0) return input.parcels.length > 0 ? NO_SHIPPING : estimate(STANDARD_SHIPPING_FEE, 'default');
    return estimate(
      own.reduce((sum, p) => sum + (p.feeTotalVnd ?? STANDARD_SHIPPING_FEE), 0),
      own.every((p) => p.feeTotalVnd !== null) ? 'outbound' : 'default',
    );
  }
  // Khách gửi về 1 lần: lấy phí của kiện lớn nhất, không cộng dồn các kiện.
  const fees = input.parcels.flatMap((p) => (p.feeTotalVnd !== null && p.feeTotalVnd > 0 ? [p.feeTotalVnd] : []));
  return fees.length > 0 ? estimate(Math.max(...fees), 'outbound') : estimate(STANDARD_SHIPPING_FEE, 'default');
}

/** Phần của thùng / vật tư kho đã nhập lại để dùng tiếp, theo mã. */
function recoveredByCode(lines: ReturnCostInput['packagingInspection']): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of lines) if (l.recovered_to_reuse) out.set(l.material_code, (out.get(l.material_code) ?? 0) + l.quantity);
  return out;
}

export function computeReturnCost(input: ReturnCostInput): ReturnCost {
  const empty = (status: ReturnCostStatus): ReturnCost => ({
    status,
    outboundShipping: NO_SHIPPING,
    returnShipping: NO_SHIPPING,
    exchangeShipping: NO_SHIPPING,
    box: { state: 'none', costVnd: 0, recoveredVnd: 0 },
    materials: { costVnd: 0, recoveredVnd: 0 },
    exchangePackagingVnd: null,
    totalVnd: status === 'no_cost' ? 0 : null,
    estimated: false,
  });
  if (!isStorefrontPlatform(input.platform)) return empty('not_applicable');
  if (input.type === ReturnType.REFUND_ONLY || input.status === ReturnStatus.REJECTED || input.status === ReturnStatus.CANCELED) {
    return empty('no_cost');
  }
  if (input.status !== ReturnStatus.CLOSED) return empty('pending');

  const outboundShipping =
    input.type === ReturnType.FAILED_DELIVERY && !input.exchangeOrder
      ? outboundOf(input.parcels, input.settledParcelNos)
      : NO_SHIPPING;
  const returnShipping = returnShippingOf(input);

  // ---- bao bì của đơn gốc
  const left = recoveredByCode(input.packagingInspection);
  const take = (code: string | null, quantity: number): number => {
    const have = code === null ? 0 : (left.get(code) ?? 0);
    const used = Math.min(have, quantity);
    if (code !== null && used > 0) left.set(code, have - used);
    return used;
  };
  const openedByStaff = input.type === ReturnType.FAILED_DELIVERY;
  const open = input.parcels.filter((p) => !input.settledParcelNos?.has(p.parcelNo));
  const box = { costVnd: 0, recoveredVnd: 0 };
  const materials = { costVnd: 0, recoveredVnd: 0 };
  for (const p of open) {
    if (p.kind === 'box') {
      if (take(p.packCode, 1) === 1) box.recoveredVnd += p.packPriceVnd;
      else box.costVnd += p.packPriceVnd;
    } else {
      materials[openedByStaff ? 'recoveredVnd' : 'costVnd'] += p.packPriceVnd;
    }
    for (const m of p.materials) {
      const back = openedByStaff ? m.costVnd : m.quantity > 0 ? Math.round((m.costVnd * take(m.code, m.quantity)) / m.quantity) : 0;
      materials.recoveredVnd += back;
      materials.costVnd += m.costVnd - back;
    }
  }
  if (input.redelivered) {
    box.recoveredVnd = 0;
    materials.recoveredVnd = 0;
  }
  if (input.exchangeOrder || input.redelivered) {
    box.costVnd = 0;
    materials.costVnd = 0;
  }
  const hasBox = input.parcels.some((p) => p.kind === 'box');
  const boxState = !hasBox || input.redelivered
    ? 'none'
    : !open.some((p) => p.kind === 'box')
      ? 'settled'
      : box.recoveredVnd > 0 && box.recoveredVnd === open.reduce((sum, p) => sum + (p.kind === 'box' ? p.packPriceVnd : 0), 0)
        ? 'own_reusable'
        : input.boxState !== null && input.boxState !== 'own_reusable'
          ? input.boxState
          : input.packagingInspection.some((l) => input.parcels.some((p) => p.kind === 'box' && p.packCode === l.material_code))
            ? 'own_damaged'
            : 'unchecked';

  // ---- hàng đổi
  const exchange = input.type === ReturnType.EXCHANGE;
  const exchangeShipping: ShippingCostLine = !exchange
    ? NO_SHIPPING
    : { amountVnd: input.replacement?.feeVnd ?? null, source: input.replacement?.feeVnd == null ? 'none' : 'carrier', estimated: false };
  const exchangePackagingVnd = exchange ? (input.replacement?.packagingVnd ?? null) : null;

  const shipping = [outboundShipping, returnShipping, exchangeShipping];
  const waiting = exchange && (exchangeShipping.amountVnd === null || exchangePackagingVnd === null);
  const unknownFee = returnShipping.amountVnd === null || outboundShipping.amountVnd === null;
  const status: ReturnCostStatus = waiting ? 'pending' : unknownFee ? 'missing_fee' : 'ready';
  return {
    status,
    outboundShipping,
    returnShipping,
    exchangeShipping,
    box: { state: boxState, ...box },
    materials,
    exchangePackagingVnd,
    totalVnd:
      status === 'ready'
        ? shipping.reduce((sum, s) => sum + (s.amountVnd ?? 0), 0) + box.costVnd + materials.costVnd + (exchangePackagingVnd ?? 0)
        : null,
    estimated: shipping.some((s) => s.estimated),
  };
}

/** Giao thất bại: khách chưa trả đồng nào nên shop trả trọn phí chuyến đi của các kiện quay về. */
function outboundOf(parcels: readonly ReturnedParcel[], settled?: ReadonlySet<number>): ShippingCostLine {
  const own = parcels.filter((p) => !settled?.has(p.parcelNo));
  if (parcels.length > 0 && own.length === 0) return NO_SHIPPING;
  if (own.length === 0 || own.some((p) => p.feeTotalVnd === null)) return { amountVnd: null, source: 'none', estimated: false };
  return { amountVnd: own.reduce((sum, p) => sum + (p.feeTotalVnd ?? 0), 0), source: 'carrier', estimated: false };
}
