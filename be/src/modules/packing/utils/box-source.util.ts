import { isLiveParcel } from './parcels.util';
import type { PlanParcel } from '../schemas/packing-plan.schema';

/**
 * ===================================================================
 * Nguồn thùng của từng kiện (21/10/2026)
 * ===================================================================
 * Kho thùng có 2 ngăn giao hàng được: MỚI (`qty_new`) và TÁI SỬ DỤNG hạng A
 * (`qty_reused`, thu hồi từ hàng hoàn). Từ 01/12/2026 thùng chỉ phân biệt "dùng
 * được hay không": mọi kiện lấy được cả 2 ngăn (đã bỏ luật hàng dễ vỡ chỉ dùng
 * thùng mới); hệ thống tự lấy tái sử dụng trước để tiết kiệm. Hàm thuần dưới đây
 * MÔ PHỎNG thứ tự trừ đó cho các kiện CHƯA trừ thùng để biết kiện nào hết thùng.
 * Hạng B (nội bộ) không bao giờ dùng để giao hàng nên không có ở đây.
 * ===================================================================
 */

export type BoxSource = 'new' | 'reused';

/** Vì sao gợi ý thùng MỚI dù hệ thống ưu tiên tái sử dụng. */
export type ForcedNewReason = 'NOT_REUSABLE' | 'NO_REUSED_STOCK';

export interface BoxStock {
  qtyNew: number;
  qtyReused: number;
  reusable: boolean;
}

export type BoxSourceState = 'to_consume' | 'consumed' | 'inactive';

export interface BoxSourcePlan {
  parcelNo: number;
  boxCode: string;
  /** to_consume = niêm phong sẽ trừ thùng; consumed = đã trừ; inactive = kiện đã hủy/phải tháo. */
  state: BoxSourceState;
  /** Luôn true từ 01/12/2026 — giữ trong response cho app cũ. */
  reusedAllowed: boolean;
  /** Nguồn hệ thống sẽ lấy nếu niêm phong ngay (chỉ khi to_consume và còn hàng). */
  planned: BoxSource | null;
  forcedNewReason: ForcedNewReason | null;
  /** to_consume mà cả 2 ngăn đều không đủ cho kiện này. */
  outOfStock: boolean;
  /** Nguồn THẬT đã lấy (consumed). */
  used: BoxSource | null;
}

type ParcelInput = Pick<PlanParcel, 'parcel_no' | 'status' | 'box_consumed'> & {
  box: Pick<PlanParcel['box'], 'code'>;
  box_source_used?: BoxSource | null;
};

export function planBoxSources(
  parcels: ParcelInput[],
  stock: ReadonlyMap<string, BoxStock>,
): BoxSourcePlan[] {
  const left = new Map([...stock].map(([code, s]) => [code, { qtyNew: s.qtyNew, qtyReused: s.qtyReused }]));
  return [...parcels]
    .sort((a, b) => a.parcel_no - b.parcel_no)
    .map((p): BoxSourcePlan => {
      const base = {
        parcelNo: p.parcel_no,
        boxCode: p.box.code,
        reusedAllowed: true,
        planned: null,
        forcedNewReason: null,
        outOfStock: false,
        used: p.box_source_used ?? null,
      };
      if (!isLiveParcel(p)) return { ...base, state: 'inactive' };
      if (p.box_consumed) return { ...base, state: 'consumed' };
      const s = stock.get(p.box.code);
      const pool = left.get(p.box.code);
      if (!s || !pool) return { ...base, state: 'to_consume', outOfStock: true };
      if (s.reusable && pool.qtyReused > 0) {
        pool.qtyReused -= 1;
        return { ...base, state: 'to_consume', planned: 'reused' };
      }
      const forcedNewReason: ForcedNewReason = !s.reusable ? 'NOT_REUSABLE' : 'NO_REUSED_STOCK';
      if (pool.qtyNew > 0) {
        pool.qtyNew -= 1;
        return { ...base, state: 'to_consume', planned: 'new', forcedNewReason };
      }
      return { ...base, state: 'to_consume', forcedNewReason, outOfStock: true };
    });
}
