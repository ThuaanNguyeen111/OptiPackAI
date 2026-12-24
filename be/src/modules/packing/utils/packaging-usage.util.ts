import { isLiveParcel } from './parcels.util';
import type { PlanParcel } from '../schemas/packing-plan.schema';

/**
 * AOFP-780 — tồn TRƯỚC → SAU của từng vật tư mà mỗi kiện dùng (thùng/túi niêm phong, vật tư chèn, túi zip).
 * - Kiện đã trừ kho: đọc sổ `packaging_movements` (số thật lúc niêm phong).
 * - Kiện chưa trừ: tính thử trên tồn hiện tại, trừ lần lượt theo số kiện để 2 kiện cùng loại
 *   thùng không hiện cùng một số.
 * Hàm thuần, chỉ đọc — không ảnh hưởng cách trừ kho khi niêm phong.
 */
export type PackagingUsageKind = 'box' | 'mailer' | 'cushioning' | 'bag';

export interface PackagingUsageLine {
  parcelNo: number;
  code: string;
  name: string;
  kind: PackagingUsageKind;
  /** Số lượng kiện này dùng. */
  quantity: number;
  /** null = sổ kho cũ không ghi tồn sau thao tác. */
  before: number | null;
  after: number | null;
  /** Số còn thiếu (kho không đủ). */
  missing: number;
  /** true = đã trừ kho lúc niêm phong; false = dự kiến. */
  consumed: boolean;
}

export interface UsageStock {
  name: string;
  kind: PackagingUsageKind;
  usable: number;
}

export interface UsageMovement {
  material_code: string;
  parcel_no: number | null;
  delta: number;
  balance_after: number | null;
}

type ParcelInput = Pick<PlanParcel, 'parcel_no' | 'status' | 'box_consumed'> & {
  box: { code: string; name: string; kind?: string | null };
  materials: { code: string | null; name: string; quantity: number }[];
  placements: { sku: string }[];
  materials_shortfall?: { code: string; missing: number }[];
};

interface Need {
  code: string;
  name: string;
  kind: PackagingUsageKind;
  quantity: number;
}

function needsOf(p: ParcelInput, bagOfSku: ReadonlyMap<string, string>): Need[] {
  const out = new Map<string, Need>();
  const add = (need: Need): void => {
    const row = out.get(need.code);
    if (row) row.quantity += need.quantity;
    else out.set(need.code, need);
  };
  add({ code: p.box.code, name: p.box.name, kind: p.box.kind === 'mailer' ? 'mailer' : 'box', quantity: 1 });
  for (const q of p.placements) {
    const code = bagOfSku.get(q.sku);
    if (code) add({ code, name: code, kind: 'bag', quantity: 1 });
  }
  for (const m of p.materials) {
    if (m.code !== null && m.quantity > 0) add({ code: m.code, name: m.name, kind: 'cushioning', quantity: m.quantity });
  }
  return [...out.values()];
}

/** Lần trừ GẦN NHẤT của 1 mã cho 1 kiện (niêm phong lại sau khi thùng hỏng thì sổ có nhiều lần). */
function lastTaken(rows: UsageMovement[], quantity: number): { before: number | null; after: number | null } {
  let taken = 0;
  let before: number | null = null;
  // 1 lần trừ có thể là 2 dòng (tái sử dụng + mới) → đi ngược tới khi đủ số lượng.
  for (let i = rows.length - 1; i >= 0 && taken < quantity; i -= 1) {
    const row = rows[i];
    if (!row) break;
    taken -= row.delta;
    before = row.balance_after === null ? null : row.balance_after - row.delta;
  }
  return { before, after: rows.at(-1)?.balance_after ?? null };
}

/** `movements` phải xếp cũ → mới. */
export function packagingUsage(
  parcels: ParcelInput[],
  bagOfSku: ReadonlyMap<string, string>,
  stock: ReadonlyMap<string, UsageStock>,
  movements: UsageMovement[],
): PackagingUsageLine[] {
  const left = new Map([...stock].map(([code, s]) => [code, s.usable]));
  return [...parcels]
    .sort((a, b) => a.parcel_no - b.parcel_no)
    .flatMap((p) => {
      if (!isLiveParcel(p)) return [];
      return needsOf(p, bagOfSku).map((need): PackagingUsageLine => {
        const s = stock.get(need.code);
        const base = { parcelNo: p.parcel_no, code: need.code, name: s?.name ?? need.name, kind: s?.kind ?? need.kind, quantity: need.quantity };
        if (p.box_consumed) {
          const rows = movements.filter((m) => m.parcel_no === p.parcel_no && m.material_code === need.code);
          const missing = p.materials_shortfall?.find((m) => m.code === need.code)?.missing ?? 0;
          return { ...base, ...lastTaken(rows, need.quantity - missing), missing, consumed: true };
        }
        const before = left.get(need.code) ?? 0;
        const after = Math.max(0, before - need.quantity);
        left.set(need.code, after);
        return { ...base, before, after, missing: Math.max(0, need.quantity - before), consumed: false };
      });
    });
}
