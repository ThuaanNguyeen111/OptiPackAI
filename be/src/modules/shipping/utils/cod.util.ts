import { isStorefrontPlatform } from '../../marketplace-integration/enums/platform.enum';

/**
 * AOFP-319 — tiền hãng phải thu hộ của 1 đơn: đơn COD thu đủ `total_amount`, đơn đã trả trước = 0.
 * AURELLE chỉ có COD nên đơn đồng bộ trước khi lưu `payment_method` (null) vẫn tính là COD.
 * 26/11/2026 — đơn giao thiếu: trừ phần thiếu (`short_shipped_amount`), phí ship giữ nguyên.
 */
export function codAmountOf(order: {
  platform: string;
  payment_method?: string | null;
  total_amount: number;
  short_shipped_amount?: number | null;
}): number {
  const method = order.payment_method?.trim().toUpperCase() ?? (isStorefrontPlatform(order.platform) ? 'COD' : '');
  return method === 'COD' ? amountAfterShortage(order) : 0;
}

/** 26/11/2026 — số tiền đơn sau khi trừ phần kho giao thiếu (không âm). */
export function amountAfterShortage(order: { total_amount: number; short_shipped_amount?: number | null }): number {
  return Math.max(0, Math.round(order.total_amount - (order.short_shipped_amount ?? 0)));
}

export interface ParcelCharge {
  /** Tiền hãng thu hộ ở kiện này. */
  codAmount: number;
  /** Phần của từng đơn trong `codAmount` (kiện gộp nhiều đơn). */
  codByOrder: Record<string, number>;
  /** Giá trị hàng trong kiện (không gồm phí ship) — khai với hãng. */
  goodsValue: number;
  /** Món trong kiện gửi hãng. */
  items: { name: string; code: string; quantity: number; price: number }[];
}

export interface ChargeParcel {
  parcelNo?: number;
  orderIds: string[];
  contents: { orderId: string; sku: string; quantity: number }[];
}

export interface ChargeOrder {
  platform: string;
  payment_method?: string | null;
  total_amount: number;
  short_shipped_amount?: number | null;
  items: { sku: string; name: string; quantity: number; unit_price: number }[];
}

/** Phần chia làm tròn xuống nghìn cho dễ thu tiền mặt; kiện cuối nhận phần lẻ. */
const COD_STEP = 1000;

/** Chia `total` theo `weights`; tổng các phần luôn đúng bằng `total`. Mọi trọng số = 0 → dồn vào phần đầu. */
function splitByWeight(total: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (sum <= 0) return weights.map((_, i) => (i === 0 ? total : 0));
  const last = weights.reduce((found, w, i) => (w > 0 ? i : found), 0);
  const parts = weights.map((w, i) => (i === last ? 0 : Math.floor((total * w) / sum / COD_STEP) * COD_STEP));
  parts[last] = total - parts.reduce((s, p) => s + p, 0);
  return parts;
}

/**
 * Tiền thu hộ và giá trị khai của từng kiện (cùng thứ tự `parcels`).
 *
 * - COD của mỗi đơn chia theo giá trị hàng của đơn đó trong từng kiện, phí ship chia theo cùng
 *   tỷ lệ: khách nhận kiện nào trả tiền kiện đó.
 * - Đơn có kiện không ghi món, hoặc hàng giá 0 → thu cả đơn ở kiện có số nhỏ nhất.
 * - `bookedCod[i]` = tiền kiện i ĐANG thu ở hãng (null = chưa có mã). Kiện này giữ nguyên, các
 *   kiện còn lại chỉ thu phần đơn chưa thu — kể cả khi kiện đó đặt theo cách chia cũ.
 */
export function chargesPerParcel(
  parcels: ChargeParcel[],
  orders: Map<string, ChargeOrder>,
  bookedCod: (number | null)[] = [],
): ParcelCharge[] {
  const out = parcels.map((): ParcelCharge => ({ codAmount: 0, codByOrder: {}, goodsValue: 0, items: [] }));
  const order = parcels.map((_, i) => i).sort((a, b) => (parcels[a]?.parcelNo ?? a) - (parcels[b]?.parcelNo ?? b));

  const split = new Map<string, { idx: number[]; cod: number; shares: number[] }>();
  for (const [orderId, o] of orders) {
    const idx = order.filter((i) => parcels[i]?.orderIds.includes(orderId));
    const bySku = new Map<string, { name: string; value: number; quantity: number }>();
    for (const line of o.items) {
      const known = bySku.get(line.sku) ?? { name: line.name, value: 0, quantity: 0 };
      known.value += line.unit_price * line.quantity;
      known.quantity += line.quantity;
      bySku.set(line.sku, known);
    }
    const values = idx.map((i) => {
      let value = 0;
      for (const c of parcels[i]?.contents.filter((x) => x.orderId === orderId) ?? []) {
        const known = bySku.get(c.sku);
        // Một SKU nhiều dòng khác giá: lấy giá bình quân.
        const price = known && known.quantity > 0 ? known.value / known.quantity : 0;
        value += price * c.quantity;
        out[i]?.items.push({ name: (known?.name ?? c.sku).slice(0, 500), code: c.sku, quantity: c.quantity, price: Math.round(price) });
      }
      return Math.round(value);
    });
    const complete = idx.every((i) => parcels[i]?.contents.some((c) => c.orderId === orderId));
    if (complete) {
      idx.forEach((i, k) => {
        const charge = out[i];
        if (charge) charge.goodsValue += values[k] ?? 0;
      });
    } else {
      // Kiện không ghi món (kế hoạch cũ): gửi hãng danh sách món của cả đơn như trước.
      for (const i of idx) {
        const charge = out[i];
        if (charge && !parcels[i]?.contents.some((c) => c.orderId === orderId)) {
          charge.items.push(...o.items.map((l) => ({ name: l.name.slice(0, 500), code: l.sku, quantity: l.quantity, price: Math.round(l.unit_price) })));
        }
      }
    }
    const cod = codAmountOf(o);
    split.set(orderId, { idx, cod, shares: splitByWeight(cod, complete ? values : idx.map(() => 0)) });
  }

  // Phần mỗi đơn đã được các kiện đang có mã nhận thu.
  const taken = new Map<string, number>();
  parcels.forEach((p, i) => {
    const booked = bookedCod[i];
    if (booked === null || booked === undefined) return;
    const shareNow = p.orderIds.map((id) => split.get(id)?.shares[split.get(id)?.idx.indexOf(i) ?? -1] ?? 0);
    const wholeAtFirst = p.orderIds.map((id) => (split.get(id)?.idx[0] === i ? (split.get(id)?.cod ?? 0) : 0));
    const total = (list: number[]): number => list.reduce((s, v) => s + v, 0);
    const parts =
      total(shareNow) === booked ? shareNow : total(wholeAtFirst) === booked ? wholeAtFirst : splitByWeight(booked, shareNow);
    p.orderIds.forEach((id, k) => taken.set(id, (taken.get(id) ?? 0) + (parts[k] ?? 0)));
    const charge = out[i];
    if (charge) {
      charge.codAmount = booked;
      p.orderIds.forEach((id, k) => (charge.codByOrder[id] = parts[k] ?? 0));
    }
  });

  for (const [orderId, s] of split) {
    const open = s.idx.map((i, k) => ({ i, share: s.shares[k] ?? 0 })).filter(({ i }) => bookedCod[i] === null || bookedCod[i] === undefined);
    if (open.length === 0) continue;
    const left = Math.max(0, s.cod - (taken.get(orderId) ?? 0));
    splitByWeight(left, open.map((x) => x.share)).forEach((part, k) => {
      const charge = out[open[k]?.i ?? -1];
      if (charge) {
        charge.codAmount += part;
        charge.codByOrder[orderId] = part;
      }
    });
  }
  return out;
}
