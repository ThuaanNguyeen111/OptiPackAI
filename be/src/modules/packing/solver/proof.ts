import type { BoxSpec, PackingUnit } from '../../packaging/engine/types';
import { formatGAsKg } from '../../../common/utils/measure-format.util';
import { DEFAULT_CHARGE_RULE, FILL_TARGET, MIN_BOX_CUT_MM, billableWeightG, isLowFill, objectiveOf, uncutBox, type ChargeRule } from './objective';
import type { ProofLabel, SolvedParcel, Variant } from './types';

/**
 * ===================================================================
 * Chứng minh "tối ưu toàn cục" (optimal_global) bằng ĐIỀU KIỆN CẦN
 * ===================================================================
 * Mục tiêu "ít kiện trước" so theo bậc: số kiện → cân tính cước → giá thùng.
 * Phương án k kiện, tổng cước B, tổng giá thùng C là tối ưu (trên 3 bậc đó)
 * nếu MỌI tổ hợp thùng (còn tồn) CÓ THỂ tốt hơn đều vi phạm một điều kiện cần.
 * "Có thể tốt hơn" = ít kiện hơn (từ cận dưới), hoặc k kiện mà cận dưới cước
 * < B, hoặc cận dưới cước = B và giá < C. Cận dưới cước mỗi thùng = cước của
 * thùng rỗng (bì) với cân quy đổi ở chiều cao cắt hạ thấp nhất có thể; cả tổ
 * hợp còn ≥ cước của tổng cân hàng + bì. (Audit 20/11/2026, F2: trước đây chỉ
 * xét giá thùng nên thùng to giá rẻ được gắn nhãn tối ưu dù cước cao hơn.)
 * Điều kiện cần (không vừa, thể tích, cân, diện tích sàn) đúng với MỌI cách
 * xếp nên kết luận không phụ thuộc mô hình. Tổ hợp chưa loại được → CP-SAT
 * trả lời → nhãn heuristic. Vật tư không thuộc phần chứng minh.
 * ===================================================================
 */

/** Trần số tổ hợp duyệt — vượt thì không kết luận (heuristic). */
const MAX_MULTISETS = 10_000;

export interface ProofResult {
  label: ProofLabel;
  explanation: string[];
  /** Tổ hợp có thể tốt hơn chưa loại được — đầu vào cho CP-SAT, sắp theo (số kiện, cận dưới cước, giá). */
  openCandidates: BoxSpec[][];
  /** Số tổ hợp có thể tốt hơn đã bị phép đo loại. */
  rejected: number;
}

const innerVol = (b: BoxSpec): number =>
  b.inner.length_mm * b.inner.width_mm * b.inner.height_mm;
const unitVol = (u: PackingUnit): number =>
  u.length_mm * u.width_mm * u.height_mm;
/** Giá thùng đúng như mục tiêu tính (`objectiveOf`: chưa nhập giá = 0). */
const price = (b: BoxSpec): number => b.price_vnd ?? 0;
const sumPrice = (combo: BoxSpec[]): number => combo.reduce((s, b) => s + price(b), 0);

/** Mức cần vượt để tốt hơn: số kiện, tổng cước (g), tổng giá thùng (legacy `cheapest`), cân quy đổi (g) cho chế độ không xét chi phí. */
export interface ProofTarget {
  parcels: number;
  billable_g: number;
  box_price_vnd: number;
  /** Có giá trị = dùng bậc cân quy đổi thay cho chi phí bao bì (chế độ `fewest_parcels` / `fullest`). */
  volumetric_g?: number;
  /** Có giá trị = xét bậc số kiện dưới 80% rồi số thùng cắt hạ ngay sau số kiện (`fewest_parcels` / `fullest`). */
  low_fill?: number;
  cuts?: number;
}

export interface ComboBound {
  /** Cận dưới cước (g) của 1 thùng (dù chứa phần nào của đơn, hoặc cả đơn khi `holdsAll`). */
  floorG: (b: BoxSpec, holdsAll?: boolean) => number;
  /** Cận dưới cân quy đổi (g) của 1 thùng ở chiều cao cắt thấp nhất. */
  floorVolG: (b: BoxSpec, holdsAll?: boolean) => number;
  /** Cận dưới tổng cước (g) của cả tổ hợp khi chứa đủ đơn. */
  billableLb: (combo: BoxSpec[]) => number;
  /** Cận dưới tổng cân quy đổi (g) của cả tổ hợp. */
  volumetricLb: (combo: BoxSpec[]) => number;
  /** Cân quy đổi (g) của 1 thùng khi lòng còn `h` mm. */
  volAtHeight: (b: BoxSpec, h: number) => number;
  /** Tổ hợp này CÓ THỂ tốt hơn mục tiêu `t` không (theo luật bậc "ít kiện trước"). */
  canBeat: (combo: BoxSpec[], t: ProofTarget) => boolean;
  /** Cước 1 thùng chứa cả đơn khi lòng còn `h` mm. */
  billAtHeight: (b: BoxSpec, h: number) => number;
  /**
   * Tổ hợp cùng số kiện, ở bậc (số kiện dưới 80%, số thùng cắt): -1 = có thể hơn `t`, 0 = chỉ có thể hòa
   * (hơn thì phải hơn ở bậc sau, với 0 thùng cắt), 1 = chắc chắn thua. `t` không xét 2 bậc này → 0.
   */
  headSign: (combo: BoxSpec[], t: ProofTarget) => number;
  /** 1 thùng chứa cả đơn, lòng còn `h`: như headSign; null = không có trạng thái này (cắt mà vẫn dưới 80%). */
  headAt: (b: BoxSpec, h: number, t: ProofTarget) => number | null;
  /**
   * Tổ hợp cùng số kiện với `t`: lòng mỗi thùng sau cắt cao tối đa bao nhiêu (mm)
   * thì tổng cước mới có thể tốt hơn `t` (các thùng khác lấy cước thấp nhất có thể);
   * null ở thùng nào = không chiều cao nào đủ.
   */
  beatHeights: (combo: BoxSpec[], t: ProofTarget) => (number | null)[];
  /**
   * Tổ hợp ≥ 2 thùng cùng số kiện với `t`: chia ngân sách cước thành trần cho từng
   * thùng (tổng còn tốt hơn `t`); mỗi cách chia = tổ hợp thùng đã hạ lòng và hạ tải
   * sao cho cước từng thùng ≤ trần. Phương án tốt hơn nào cũng vừa một cách chia và
   * cách xếp nào vừa một cách chia cũng tốt hơn. [] = không cách nào; null = quá nhiều.
   */
  billSplits: (combo: BoxSpec[], t: ProofTarget) => BoxSpec[][] | null;
}

/** Trần số cách chia cước còn lại sau kiểm tra nhanh (mỗi cách = 1 tổ hợp gửi CP-SAT). */
const MAX_BILL_SPLITS = 8;
/** Trần số cách chia trước khi gộp hoán vị — dừng duyệt sớm để không nổ tổ hợp. */
const MAX_RAW_SPLITS = 200;

/** Lòng sau cắt có thể có (thùng gốc), cao → thấp: nguyên thùng, rồi bội 10 mm (≥ min_cut) khi bỏ được ≥ MIN_BOX_CUT_MM — đúng các mức cutBoxToLoad sinh ra. */
function cutHeights(b: BoxSpec): number[] {
  if (b.kind === 'mailer') return [b.inner.height_mm]; // túi không cắt hạ
  const out = [b.inner.height_mm];
  const floor = Math.max(10, b.min_cut_height_mm ?? 0);
  for (let h = Math.floor((b.inner.height_mm - MIN_BOX_CUT_MM) / 10) * 10; h >= floor; h -= 10) out.push(h);
  if (floor % 10 !== 0 && b.inner.height_mm - floor >= MIN_BOX_CUT_MM) out.push(floor);
  return out;
}

/** Cận dưới cước cho đơn này — dùng chung cho chứng minh nhanh và cho CP-SAT khi nhận phương án mới. */
export function comboBound(
  units: PackingUnit[],
  variants: Variant[][],
  charge: ChargeRule = DEFAULT_CHARGE_RULE,
): ComboBound {
  const minTop = Math.min(...variants.flat().map((v) => v.dz));
  const itemsG = units.reduce((s, u) => s + u.weight_g, 0);
  const itemsVol = units.reduce((s, u) => s + unitVol(u), 0);
  // Mỗi món lấy dạng (nguyên/gập, hướng) thể tích lớn nhất — cận trên thể tích hàng trong 1 thùng.
  const maxVol = variants.reduce((s, vs) => s + Math.max(...vs.map((v) => v.dx * v.dy * v.dz)), 0);
  const fillAt = (u: BoxSpec, h: number): number => maxVol / (u.inner.length_mm * u.inner.width_mm * h);
  const cmp = (x: number, y: number): number => Math.sign(x - y);
  // Thùng đạt 80% thì hàng trong nó ≥ 80% lòng (làm tròn 3 chữ số như isLowFill); các thùng chia nhau maxVol.
  const need = (vol: number): number => (FILL_TARGET - 0.0005) * vol;
  const lowestVol = (b: BoxSpec): number => {
    const u = uncutBox(b);
    return u.inner.length_mm * u.inner.width_mm * Math.min(...cutHeights(u));
  };
  const sumSmallest = (xs: number[], n: number): number => [...xs].sort((a, b) => a - b).slice(0, n).reduce((s, x) => s + x, 0);
  /** Có thể có ≤ `lf` kiện dưới 80% và ≤ `cuts` thùng cắt không (điều kiện cần theo thể tích). */
  const reachable = (combo: BoxSpec[], lf: number, cuts: number): boolean => {
    // Túi niêm phong không tính dưới 80%, không cắt.
    const cartons = combo.filter((b) => b.kind !== 'mailer');
    const full = cartons.length - lf;
    if (full <= 0) return true;
    if (need(sumSmallest(cartons.map(lowestVol), full)) > maxVol) return false;
    const uncut = full - cuts;
    return uncut <= 0 || need(sumSmallest(cartons.map((b) => innerVol(uncutBox(b))), uncut)) <= maxVol;
  };
  const headSign = (combo: BoxSpec[], t: ProofTarget): number => {
    if (t.low_fill === undefined) return 0;
    const cuts = t.cuts ?? 0;
    if (t.low_fill > 0 && reachable(combo, t.low_fill - 1, combo.length)) return -1;
    if (cuts > 0 && reachable(combo, t.low_fill, cuts - 1)) return -1;
    return reachable(combo, t.low_fill, cuts) ? 0 : 1;
  };
  const headAt = (b: BoxSpec, h: number, t: ProofTarget): number | null => {
    const u = uncutBox(b);
    const cut = h < u.inner.height_mm;
    const low = isLowFill(u, fillAt(u, h));
    if (cut && low) return null;
    if (t.low_fill === undefined) return 0;
    return cmp(low ? 1 : 0, t.low_fill) || cmp(cut ? 1 : 0, t.cuts ?? 0);
  };
  // Thùng chứa cả đơn: chồng hàng cao ít nhất món "thấp nhất có thể" cao nhất.
  const allTop = Math.max(...variants.map((vs) => Math.min(...vs.map((v) => v.dz))));
  const lowestOuterH = (cut: BoxSpec, holdsAll = false): number => {
    const b = uncutBox(cut);
    let outerH = b.outer.height_mm;
    if (b.kind !== 'mailer') {
      // Giống cutBoxToLoad, với chồng hàng thấp nhất có thể.
      const top = holdsAll
        ? Math.max(allTop, itemsVol / (b.inner.length_mm * b.inner.width_mm))
        : minTop;
      const lowest = Math.min(
        b.inner.height_mm,
        Math.max(Math.ceil(top / 10) * 10, b.min_cut_height_mm ?? 0),
      );
      const saved = b.inner.height_mm - lowest;
      if (saved >= MIN_BOX_CUT_MM) outerH -= saved;
    }
    return outerH;
  };
  const floorVolG = (cut: BoxSpec, holdsAll = false): number => {
    const b = uncutBox(cut);
    const outerH = lowestOuterH(cut, holdsAll);
    return Math.ceil(
      ((b.outer.length_mm * b.outer.width_mm * outerH) / 1000 / charge.volumetricDivisor) * 1000,
    );
  };
  /** `holdsAll` = thùng chứa cả đơn → chồng hàng còn cao ít nhất thể tích ÷ diện tích sàn. */
  const floorG = (cut: BoxSpec, holdsAll = false): number => {
    const b = uncutBox(cut);
    return billableWeightG(b.tare_g, floorVolG(cut, holdsAll), charge.billingStepG);
  };
  const billableLb = (combo: BoxSpec[]): number =>
    Math.max(
      combo.reduce((s, b) => s + floorG(b, combo.length === 1), 0),
      billableWeightG(itemsG + combo.reduce((s, b) => s + b.tare_g, 0), 0, charge.billingStepG),
    );
  const volumetricLb = (combo: BoxSpec[]): number =>
    combo.reduce((s, b) => s + floorVolG(b, combo.length === 1), 0);
  const tieCanBeat = (combo: BoxSpec[], t: ProofTarget): boolean =>
    t.volumetric_g !== undefined
      ? volumetricLb(combo) < t.volumetric_g
      : sumPrice(combo) < t.box_price_vnd;
  const canBeat = (combo: BoxSpec[], t: ProofTarget): boolean => {
    if (combo.length !== t.parcels) return combo.length < t.parcels;
    if (combo.length === 1 && t.low_fill !== undefined) return beatHeights(combo, t)[0] != null;
    const head = headSign(combo, t);
    if (head !== 0) return head < 0;
    const lb = billableLb(combo);
    return lb < t.billable_g || (lb === t.billable_g && tieCanBeat(combo, t));
  };
  const volAtHeight = (b: BoxSpec, h: number): number => {
    const u = uncutBox(b);
    const outerH = u.outer.height_mm - (u.inner.height_mm - h);
    return Math.ceil(((u.outer.length_mm * u.outer.width_mm * outerH) / 1000 / charge.volumetricDivisor) * 1000);
  };
  const billAt = (b: BoxSpec, h: number, actualG: number): number =>
    billableWeightG(actualG, volAtHeight(b, h), charge.billingStepG);
  const heightWithin = (b: BoxSpec, maxBill: number, actualG: number): number | null =>
    cutHeights(b).find((h) => billAt(b, h, actualG) <= maxBill) ?? null;
  const billSplits = (combo: BoxSpec[], t: ProofTarget): BoxSpec[][] | null => {
    const step = charge.billingStepG;
    if (step <= 0) return null;
    const maxBill = Math.floor((tieCanBeat(combo, t) ? t.billable_g : t.billable_g - 1) / step) * step;
    const lightest = Math.min(...units.map((u) => u.weight_g));
    const bases = combo.map((box) => uncutBox(box));
    // Cước thấp nhất mỗi thùng: chồng hàng thấp nhất, chỉ có bì thùng.
    const mins = bases.map((b) => billAt(b, [...cutHeights(b)].reverse().find((h) => h >= minTop) ?? b.inner.height_mm, b.tare_g));
    const raw: number[][] = [];
    const walk = (i: number, left: number, caps: number[]): void => {
      if (raw.length > MAX_RAW_SPLITS) return;
      const restMin = mins.slice(i + 1).reduce((s, m) => s + m, 0);
      const min = mins[i] ?? 0;
      // Thùng cuối nhận hết phần còn lại — mức thấp hơn bị bộ này bao.
      if (i === combo.length - 1) {
        if (left >= min) raw.push([...caps, left]);
        return;
      }
      for (let cap = min; cap <= left - restMin; cap += step) walk(i + 1, left - cap, [...caps, cap]);
    };
    walk(0, maxBill, []);
    if (raw.length > MAX_RAW_SPLITS) return null;
    // Thùng cùng mã đổi chỗ được: sắp trần cước giảm dần trong từng mã rồi bỏ trùng.
    const canon = raw.map((caps) => {
      const out = [...caps];
      for (const code of new Set(combo.map((b) => b.code))) {
        const idx = combo.flatMap((b, i) => (b.code === code ? [i] : []));
        const sorted = idx.map((i) => caps[i] ?? 0).sort((x, y) => y - x);
        idx.forEach((i, j) => (out[i] = sorted[j] ?? 0));
      }
      return out;
    });
    const unique = [...new Map(canon.map((caps) => [caps.join(','), caps])).values()];
    const splits = unique.flatMap((caps) => {
      const boxes = bases.map((b, i) => {
        const cap = caps[i] ?? 0;
        const h = heightWithin(b, cap, b.tare_g) ?? b.inner.height_mm;
        // Cước thùng ≤ trần ⇔ lòng ≤ h (quy đổi thể tích) và hàng ≤ trần − bì (cân thật).
        return { ...loweredBox(b, h), max_load_g: Math.min(b.max_load_g, cap - b.tare_g), catalog_max_load_g: b.max_load_g };
      });
      // Thùng nào cũng phải chứa được ít nhất 1 món.
      return boxes.every((b) => b.max_load_g >= lightest) ? [boxes] : [];
    });
    return splits;
  };
  const beatHeights = (combo: BoxSpec[], t: ProofTarget): (number | null)[] => {
    const floors = combo.map((b) => floorG(b));
    const floorSum = floors.reduce((s, f) => s + f, 0);
    if (combo.length === 1 && t.volumetric_g !== undefined) {
      const only = combo[0];
      if (!only) return [null];
      const b = uncutBox(only);
      const actualG = itemsG + b.tare_g;
      const volLimit = t.volumetric_g;
      return [
        cutHeights(b).find((h) => {
          const head = headAt(b, h, t);
          if (head !== 0) return head !== null && head < 0;
          const bill = billAt(b, h, actualG);
          return bill < t.billable_g || (bill === t.billable_g && volAtHeight(b, h) < volLimit);
        }) ?? null,
      ];
    }
    // Có thể hơn ngay ở bậc dưới 80% / cắt hạ → cước không ràng buộc chiều cao.
    if (headSign(combo, t) < 0) return combo.map((b) => uncutBox(b).inner.height_mm);
    const maxBill = tieCanBeat(combo, t) ? t.billable_g : t.billable_g - 1;
    return combo.map((box, i) => {
      const b = uncutBox(box);
      // Nhiều thùng: chưa biết thùng này chứa món nào, cận dưới cân thật chỉ là bì thùng.
      const actualG = combo.length === 1 ? itemsG + b.tare_g : b.tare_g;
      return heightWithin(b, maxBill - (floorSum - (floors[i] ?? 0)), actualG);
    });
  };
  /** Cước 1 thùng chứa cả đơn khi lòng cắt còn `h` (cân thật = hàng + bì) — cận dưới vì chưa tính vật tư. */
  const billAtHeight = (b: BoxSpec, h: number): number => {
    const u = uncutBox(b);
    return billAt(u, h, itemsG + u.tare_g);
  };
  return { floorG, floorVolG, billableLb, volumetricLb, volAtHeight, canBeat, beatHeights, billSplits, billAtHeight, headSign, headAt };
}

/** Thùng `b` hạ lòng còn `h` mm (dạng thùng cắt hạ: uncutBox trả lại thùng gốc). */
export function loweredBox(b: BoxSpec, h: number): BoxSpec {
  const base = uncutBox(b);
  if (h >= base.inner.height_mm) return base;
  const saved = base.inner.height_mm - h;
  return {
    ...base,
    inner: { ...base.inner, height_mm: h },
    outer: { ...base.outer, height_mm: base.outer.height_mm - saved },
    cut_from: { inner_height_mm: base.inner.height_mm, outer_height_mm: base.outer.height_mm },
  };
}

/** Trần số món để chạy kiểm từng cặp (O(n²·biến thể²)). */
const PAIR_CHECK_MAX_UNITS = 40;

/**
 * Điều kiện cần khi MỌI món chung 1 thùng: mỗi cặp món phải hoặc chồng được
 * (tổng chiều cao ≤ lòng thùng), hoặc đặt cạnh nhau theo một trục sàn. Cặp nào
 * không cách nào đặt chung → thùng không chứa được đơn.
 */
const fittingIn = (vs: Variant[], box: BoxSpec): Variant[] =>
  vs.filter((v) => v.dx <= box.inner.length_mm && v.dy <= box.inner.width_mm && v.dz <= box.inner.height_mm);

/** Hai món (đã lọc hướng vừa thùng) đặt chung được: chồng lên nhau hoặc cạnh nhau theo một trục sàn. */
function pairFits(fa: Variant[], fb: Variant[], box: BoxSpec): boolean {
  const { length_mm: L, width_mm: W, height_mm: H } = box.inner;
  return fa.some((a) =>
    fb.some(
      (b) =>
        a.dz + b.dz <= H ||
        (a.dx + b.dx <= L && Math.max(a.dy, b.dy) <= W) ||
        (a.dy + b.dy <= W && Math.max(a.dx, b.dx) <= L),
    ),
  );
}

function pairReject(units: PackingUnit[], variants: Variant[][], box: BoxSpec): string | null {
  if (units.length > PAIR_CHECK_MAX_UNITS) return null;
  const fitting = variants.map((vs) => fittingIn(vs, box));
  for (let i = 0; i < units.length; i += 1)
    for (let j = i + 1; j < units.length; j += 1) {
      const ok = pairFits(fitting[i] ?? [], fitting[j] ?? [], box);
      if (!ok) return `món ${units[i]?.sku ?? ''} và ${units[j]?.sku ?? ''} không thể đặt chung (không chồng được, không đặt cạnh nhau được)`;
    }
  return null;
}

/** Trần số bước duyệt khi chia món vào thùng — quá thì bỏ cuộc (không loại). */
const ASSIGN_MAX_NODES = 5_000;

/**
 * Điều kiện cần cho tổ hợp nhiều thùng: phải có cách giao MỖI món cho một thùng
 * sao cho món vừa thùng, tổng thể tích ≤ lòng, tổng cân ≤ tải, và từng cặp món
 * cùng thùng đặt chung được. Không có cách nào → tổ hợp không chứa được đơn.
 */
function assignReject(units: PackingUnit[], variants: Variant[][], combo: BoxSpec[]): string | null {
  if (units.length > PAIR_CHECK_MAX_UNITS) return null;
  const items = units
    .map((u, i) => ({ u, vol: unitVol(u), fit: combo.map((b) => (u.weight_g <= b.max_load_g ? fittingIn(variants[i] ?? [], b) : [])) }))
    .sort((x, y) => y.vol - x.vol);
  // `kind`: thùng giống hệt nhau — món vào thùng trống chỉ thử thùng trống đầu tiên cùng loại.
  const bins = combo.map((box) => ({
    box,
    vol: innerVol(box),
    load: box.max_load_g,
    kind: `${box.code}|${String(box.inner.height_mm)}|${String(box.max_load_g)}`,
    members: [] as typeof items,
  }));
  const state = { nodes: 0, gaveUp: false };
  const place = (k: number): boolean => {
    const item = items[k];
    if (!item) return true;
    if ((state.nodes += 1) > ASSIGN_MAX_NODES) {
      state.gaveUp = true;
      return true;
    }
    const tried = new Set<string>();
    for (const [b, bin] of bins.entries()) {
      const fb = item.fit[b] ?? [];
      if (fb.length === 0 || item.vol > bin.vol || item.u.weight_g > bin.load) continue;
      if (bin.members.length === 0) {
        if (tried.has(bin.kind)) continue;
        tried.add(bin.kind);
      }
      if (!bin.members.every((m) => pairFits(fb, m.fit[b] ?? [], bin.box))) continue;
      bin.vol -= item.vol;
      bin.load -= item.u.weight_g;
      bin.members.push(item);
      const ok = place(k + 1);
      bin.members.pop();
      bin.vol += item.vol;
      bin.load += item.u.weight_g;
      if (ok) return true;
    }
    return false;
  };
  if (place(0) || state.gaveUp) return null;
  return 'không có cách chia món vào các thùng thoả thể tích, tải và từng cặp món đặt chung';
}

function fits(variants: Variant[], u: PackingUnit, box: BoxSpec): boolean {
  return (
    u.weight_g <= box.max_load_g &&
    variants.some(
      (v) =>
        v.dx <= box.inner.length_mm &&
        v.dy <= box.inner.width_mm &&
        v.dz <= box.inner.height_mm,
    )
  );
}

/** Lý do tổ hợp KHÔNG THỂ chứa đơn (điều kiện cần bị vi phạm), hoặc null nếu chưa loại được. */
export function cheapReject(
  units: PackingUnit[],
  variants: Variant[][],
  combo: BoxSpec[],
): string | null {
  for (const [i, u] of units.entries()) {
    if (!combo.some((b) => fits(variants[i] ?? [], u, b)))
      return `món ${u.sku} không vừa thùng nào trong tổ hợp`;
  }
  const vol = units.reduce((s, u) => s + unitVol(u), 0);
  if (vol > combo.reduce((s, b) => s + innerVol(b), 0))
    return 'tổng thể tích hàng vượt tổng lòng thùng';
  const weight = units.reduce((s, u) => s + u.weight_g, 0);
  if (weight > combo.reduce((s, b) => s + b.max_load_g, 0))
    return 'tổng cân hàng vượt tổng tải thùng';
  const lightest = Math.min(...units.map((u) => u.weight_g));
  const nonBearing = units.every(
    (u) =>
      u.is_fragile ||
      u.max_stack_load_g === null ||
      u.max_stack_load_g < lightest,
  );
  if (nonBearing) {
    const footprint = units.reduce(
      (s, _u, i) =>
        s + Math.min(...(variants[i] ?? []).map((v) => v.dx * v.dy)),
      0,
    );
    const floor = combo.reduce(
      (s, b) => s + b.inner.length_mm * b.inner.width_mm,
      0,
    );
    if (footprint > floor)
      return 'mọi món không chịu được tải đè và tổng diện tích đáy vượt diện tích sàn';
  }
  const [only] = combo;
  if (combo.length === 1 && only) return pairReject(units, variants, only);
  return assignReject(units, variants, combo);
}

/**
 * Liệt kê tổ hợp (multiset) k thùng, tôn trọng tồn, có tổng `key` ≤ `limit`
 * (`key` ≥ 0, cộng được; sắp tăng dần để cắt nhánh). null nếu vượt trần.
 */
function multisets(
  boxes: BoxSpec[],
  k: number,
  key: (b: BoxSpec) => number,
  limit: number,
  stock: Map<string, number> | undefined,
): BoxSpec[][] | null {
  const sorted = [...boxes].sort((a, b) => key(a) - key(b) || a.code.localeCompare(b.code));
  const out: BoxSpec[][] = [];
  // Cờ trong object: TS không theo dõi được phép gán bên trong hàm lồng.
  const state = { overflow: false };
  const walk = (start: number, picked: BoxSpec[], total: number): void => {
    if (state.overflow) return;
    if (picked.length === k) {
      out.push([...picked]);
      if (out.length > MAX_MULTISETS) state.overflow = true;
      return;
    }
    for (let i = start; i < sorted.length; i += 1) {
      const b = sorted[i];
      if (!b) continue;
      // Tổng tối thiểu khi lấp phần còn lại bằng chính thùng này (đã sắp tăng dần).
      if (total + key(b) * (k - picked.length) > limit) break;
      const usedSame = picked.filter((x) => x.code === b.code).length;
      if (stock && usedSame + 1 > (stock.get(b.code) ?? 0)) continue;
      picked.push(b);
      walk(i, picked, total + key(b));
      picked.pop();
    }
  };
  walk(0, [], 0);
  return state.overflow ? null : out;
}

/** Số dòng "tổ hợp X bị loại" tối đa đưa vào lời giải thích (còn lại gộp thành 1 dòng đếm). */
const MAX_REJECT_LINES = 6;

/**
 * Lọc 1 tổ hợp: trả các dạng cần CP-SAT kiểm (`open`) hoặc lý do loại. `lower` = chỉ tốt hơn khi cước xuống dưới
 * mục tiêu → hạ lòng/tải từng thùng tới mức còn có thể tốt hơn rồi mới kiểm nhanh (xếp được = chắc chắn tốt hơn).
 */
function screenCombo(
  units: PackingUnit[],
  variants: Variant[][],
  bound: ComboBound,
  combo: BoxSpec[],
  target: ProofTarget,
  lower: boolean,
): { open: BoxSpec[][] } | { reason: string } {
  const splits = lower && combo.length > 1 && bound.headSign(combo, target) === 0 ? bound.billSplits(combo, target) : null;
  const alive: BoxSpec[][] | null = splits ? [] : null;
  for (const c of splits ?? []) {
    if (cheapReject(units, variants, c)) continue;
    alive?.push(c);
    if ((alive?.length ?? 0) > MAX_BILL_SPLITS) break;
  }
  // Còn quá nhiều cách chia sau kiểm tra nhanh → gửi CP-SAT không kịp, dùng cách hạ từng thùng.
  if (alive && alive.length <= MAX_BILL_SPLITS) {
    return alive.length > 0 ? { open: alive } : { reason: 'không cách cắt hạ nào vừa hàng mà tổng cước xuống được bậc dưới' };
  }
  let check = combo;
  let prefix = '';
  if (lower) {
    const hs = bound.beatHeights(combo, target);
    if (hs.some((h) => h === null)) return { reason: 'cắt hạ thấp nhất vẫn không xuống được bậc cước dưới' };
    check = combo.map((b, i) => loweredBox(b, hs[i] ?? b.inner.height_mm));
    const cuts = check.flatMap((b) =>
      b.cut_from ? [`${combo.length > 1 ? `${b.code} ` : ''}≤ ${String(b.inner.height_mm / 10)} cm`] : [],
    );
    if (cuts.length > 0) prefix = `chỉ tốt hơn nếu cắt còn ${cuts.join(', ')}, mà `;
  }
  const reason = cheapReject(units, variants, check);
  return reason ? { reason: `${prefix}${reason}` } : { open: [check] };
}

export function proveOptimality(
  units: PackingUnit[],
  variants: Variant[][],
  boxes: BoxSpec[],
  stock: Map<string, number> | undefined,
  chosen: SolvedParcel[],
  lowerBound: number,
  charge: ChargeRule = DEFAULT_CHARGE_RULE,
): ProofResult {
  const k = chosen.length;
  const explanation: string[] = [];
  if (k === 0) return { label: 'heuristic', explanation, openCandidates: [], rejected: 0 };
  const target: ProofTarget = {
    parcels: k,
    billable_g: chosen.reduce((s, p) => s + p.billable_weight_g, 0),
    box_price_vnd: sumPrice(chosen.map((p) => p.box)),
    volumetric_g: chosen.reduce((s, p) => s + p.volumetric_weight_g, 0),
    low_fill: objectiveOf(chosen, 0).low_fill,
    cuts: objectiveOf(chosen, 0).cuts,
  };
  const bound = comboBound(units, variants, charge);
  const combos: BoxSpec[][] = [];
  for (let size = Math.max(1, lowerBound); size <= k; size += 1) {
    // Ít kiện hơn: mọi tổ hợp; đủ k kiện: chỉ tổ hợp có tổng cận dưới cước ≤ B.
    const found =
      size < k
        ? multisets(boxes, size, () => 0, 0, stock)
        : multisets(boxes, size, bound.floorG, target.billable_g, stock);
    if (found === null || combos.length + found.length > MAX_MULTISETS) {
      explanation.push('Quá nhiều tổ hợp thùng tốt hơn cần kiểm tra — không chứng minh.');
      return { label: 'heuristic', explanation, openCandidates: [], rejected: 0 };
    }
    combos.push(...found.filter((c) => bound.canBeat(c, target)));
  }
  combos.sort(
    (a, b) =>
      a.length - b.length || bound.billableLb(a) - bound.billableLb(b) || bound.volumetricLb(a) - bound.volumetricLb(b),
  );
  if (lowerBound >= k) {
    explanation.push(
      `Không thể dùng ít hơn ${String(k)} kiện (cận dưới theo thể tích, cân và diện tích sàn).`,
    );
  }
  const open: BoxSpec[][] = [];
  let rejected = 0;
  for (const combo of combos) {
    // Cùng số kiện: chỉ tốt hơn khi chồng hàng đủ thấp để cắt hạ xuống bậc cước dưới.
    const r = screenCombo(units, variants, bound, combo, target, combo.length === target.parcels);
    if ('open' in r) {
      open.push(...r.open);
      continue;
    }
    rejected += 1;
    if (rejected <= MAX_REJECT_LINES) explanation.push(`${combo.map((b) => b.code).join(' + ')}: không thể — ${r.reason}.`);
  }
  if (rejected > MAX_REJECT_LINES)
    explanation.push(`… và ${String(rejected - MAX_REJECT_LINES)} tổ hợp khác cũng bị loại.`);
  if (open.length > 0) {
    explanation.push(
      `${String(open.length)} tổ hợp có thể tốt hơn chưa loại được bằng kiểm tra nhanh (vd ${open[0]?.map((b) => b.code).join(' + ') ?? ''}).`,
    );
    return { label: 'heuristic', explanation, openCandidates: open, rejected };
  }
  explanation.push(
    'Mọi tổ hợp ít kiện hơn, cước thấp hơn hoặc cùng cước mà cân quy đổi thấp hơn đều không thể chứa đơn → tối ưu về số kiện, cân tính cước và cân quy đổi.',
  );
  return { label: 'optimal_global', explanation, openCandidates: [], rejected };
}

// ─────────────────────────────────────────────────────────────────────────────
// AOFP-597 — chứng minh cho chế độ "Đầy thùng nhất" (bậc: số kiện → độ lấp đầy → cước → giá).
// Độ lấp đầy = thể tích hàng đã đặt ÷ thể tích lòng sau cắt hạ (objectiveOf), so ở 3 chữ số.
// ─────────────────────────────────────────────────────────────────────────────

/** Mức cần vượt ở chế độ Đầy thùng nhất. */
export interface FullestTarget extends ProofTarget {
  fill: number;
}

/** Làm tròn như firstObjectiveDifference trước khi so độ lấp đầy. */
const r3 = (n: number): number => Math.round(n * 1000);

export interface FullestBound {
  /** Tổ hợp này CÓ THỂ tốt hơn `t` theo luật bậc Đầy thùng nhất không. */
  canBeat: (combo: BoxSpec[], t: FullestTarget) => boolean;
  /**
   * 1 thùng chứa cả đơn: lòng cao nhất (trong các mức cắt được) mà ở đó vẫn có thể tốt hơn `t`; null = không mức nào.
   * Cách xếp nào tốt hơn `t` cũng có lòng sau cắt ≤ mức này, nên CP-SAT báo không xếp được ở mức này là đủ loại thùng.
   */
  beatHeight: (b: BoxSpec, t: FullestTarget) => number | null;
  /** Độ lấp đầy cao nhất có thể của tổ hợp (thể tích hàng lớn nhất ÷ lòng thấp nhất cắt được). */
  maxFill: (combo: BoxSpec[]) => number;
}

export function fullestBound(units: PackingUnit[], variants: Variant[][], charge: ChargeRule = DEFAULT_CHARGE_RULE): FullestBound {
  const bound = comboBound(units, variants, charge);
  // Mỗi món chọn dạng (nguyên/gập, hướng) có thể tích lớn nhất — cận trên thể tích hàng đã đặt.
  const maxVol = variants.reduce((s, vs) => s + Math.max(...vs.map((v) => v.dx * v.dy * v.dz)), 0);
  const base = (b: BoxSpec): number => b.inner.length_mm * b.inner.width_mm;
  const floorVol = (b: BoxSpec): number => {
    const u = uncutBox(b);
    return base(u) * Math.min(...cutHeights(u));
  };
  const maxFill = (combo: BoxSpec[]): number => maxVol / combo.reduce((s, b) => s + floorVol(b), 0);
  const beatHeight = (b: BoxSpec, t: FullestTarget): number | null => {
    const u = uncutBox(b);
    // Lòng thấp hơn thì đầy hơn: lấy mức cao nhất thỏa điều kiện cần.
    return (
      cutHeights(u).find((h) => {
        const head = bound.headAt(u, h, t);
        if (head !== 0) return head !== null && head < 0;
        const f = r3(maxVol / (base(u) * h));
        if (f !== r3(t.fill)) return f > r3(t.fill);
        // Hòa độ lấp đầy: phải hơn ở cước, rồi cân quy đổi.
        const bill = bound.billAtHeight(u, h);
        return (
          bill < t.billable_g ||
          (bill === t.billable_g &&
            (t.volumetric_g !== undefined ? bound.volAtHeight(u, h) < t.volumetric_g : price(u) < t.box_price_vnd))
        );
      }) ?? null
    );
  };
  const canBeat = (combo: BoxSpec[], t: FullestTarget): boolean => {
    if (combo.length !== t.parcels) return combo.length < t.parcels;
    if (combo.length === 1) return combo[0] !== undefined && beatHeight(combo[0], t) !== null;
    const head = bound.headSign(combo, t);
    if (head !== 0) return head < 0;
    const f = r3(maxFill(combo));
    return f > r3(t.fill) || (f === r3(t.fill) && bound.canBeat(combo, t));
  };
  return { canBeat, beatHeight, maxFill };
}

const pct = (n: number): string => `${String(Math.round(n * 100))}%`;

/**
 * Chứng minh chế độ Đầy thùng nhất: liệt kê mọi tổ hợp ít kiện hơn hoặc cùng số kiện mà có thể đầy hơn
 * (hoặc bằng độ đầy nhưng cước/giá thấp hơn), loại bằng điều kiện cần; còn lại gửi CP-SAT như chế độ Ít kiện nhất.
 */
export function proveFullest(
  units: PackingUnit[],
  variants: Variant[][],
  boxes: BoxSpec[],
  stock: Map<string, number> | undefined,
  chosen: SolvedParcel[],
  lowerBound: number,
  charge: ChargeRule = DEFAULT_CHARGE_RULE,
): ProofResult {
  const k = chosen.length;
  const explanation: string[] = [];
  if (k === 0) return { label: 'heuristic', explanation, openCandidates: [], rejected: 0 };
  const target: FullestTarget = {
    parcels: k,
    billable_g: chosen.reduce((s, p) => s + p.billable_weight_g, 0),
    box_price_vnd: sumPrice(chosen.map((p) => p.box)),
    volumetric_g: chosen.reduce((s, p) => s + p.volumetric_weight_g, 0),
    fill: objectiveOf(chosen, 0).fill,
    low_fill: objectiveOf(chosen, 0).low_fill,
    cuts: objectiveOf(chosen, 0).cuts,
  };
  const bound = fullestBound(units, variants, charge);
  const combos: BoxSpec[][] = [];
  for (let size = Math.max(1, lowerBound); size <= k; size += 1) {
    const found = multisets(boxes, size, () => 0, 0, stock);
    if (found === null || combos.length + found.length > MAX_MULTISETS) {
      explanation.push('Quá nhiều tổ hợp thùng tốt hơn cần kiểm tra — không chứng minh.');
      return { label: 'heuristic', explanation, openCandidates: [], rejected: 0 };
    }
    combos.push(...found.filter((c) => bound.canBeat(c, target)));
  }
  combos.sort((a, b) => a.length - b.length || bound.maxFill(b) - bound.maxFill(a));
  if (lowerBound >= k) explanation.push(`Không thể dùng ít hơn ${String(k)} kiện (cận dưới theo thể tích, cân và diện tích sàn).`);
  explanation.push(`Độ lấp đầy đang có ${pct(target.fill)}: chỉ xét tổ hợp ít kiện hơn, hoặc cùng số kiện mà có thể đầy hơn.`);
  const open: BoxSpec[][] = [];
  let rejected = 0;
  for (const combo of combos) {
    let check = combo;
    let prefix = '';
    const only = combo.length === 1 && k === 1 ? combo[0] : undefined;
    if (only) {
      // Cùng 1 kiện: chỉ đầy hơn khi lòng sau cắt đủ thấp — kiểm thùng hạ ở mức đó.
      const h = bound.beatHeight(only, target) ?? only.inner.height_mm;
      check = [loweredBox(only, h)];
      if (check[0]?.cut_from) prefix = `chỉ đầy hơn nếu cắt còn ≤ ${String(h / 10)} cm, mà `;
    }
    const reason = cheapReject(units, variants, check);
    if (!reason) {
      open.push(check);
      continue;
    }
    rejected += 1;
    if (rejected <= MAX_REJECT_LINES) explanation.push(`${combo.map((b) => b.code).join(' + ')}: không thể — ${prefix}${reason}.`);
  }
  if (rejected > MAX_REJECT_LINES) explanation.push(`… và ${String(rejected - MAX_REJECT_LINES)} tổ hợp khác cũng bị loại.`);
  if (open.length > 0) {
    explanation.push(
      `${String(open.length)} tổ hợp có thể đầy hơn chưa loại được bằng kiểm tra nhanh (vd ${open[0]?.map((b) => b.code).join(' + ') ?? ''}).`,
    );
    return { label: 'heuristic', explanation, openCandidates: open, rejected };
  }
  explanation.push('Mọi tổ hợp ít kiện hơn, hoặc cùng số kiện mà đầy hơn (hay cùng độ đầy mà cước/cân quy đổi thấp hơn), đều không thể chứa đơn → tối ưu về số kiện và độ lấp đầy.');
  return { label: 'optimal_global', explanation, openCandidates: [], rejected };
}

// ─────────────────────────────────────────────────────────────────────────────
// AOFP-597 — chứng minh cho chế độ "Rẻ nhất" (bậc: cân tính cước → giá thùng → số kiện).
// Nhiều kiện hơn vẫn có thể thắng, nhưng mỗi kiện tốn ít nhất 1 bậc cước → số kiện ≤ cước hiện tại ÷ bậc.
// ─────────────────────────────────────────────────────────────────────────────

/** Mức cần vượt cho tổ hợp `size` kiện: ít kiện hơn thì hòa cước + giá vẫn thắng ở bậc số kiện (giá ≤ thay vì <). */
function cheapestTarget(t: ProofTarget, size: number): ProofTarget {
  return size < t.parcels ? { ...t, box_price_vnd: t.box_price_vnd + 1 } : t;
}

/** Tổ hợp này CÓ THỂ tốt hơn `t` theo luật bậc Rẻ nhất không (cận dưới cước, rồi giá thùng, rồi số kiện). */
export function cheapestCanBeat(bound: ComboBound, combo: BoxSpec[], t: ProofTarget): boolean {
  const lb = bound.billableLb(combo);
  return lb < t.billable_g || (lb === t.billable_g && sumPrice(combo) < cheapestTarget(t, combo.length).box_price_vnd);
}

export function proveCheapest(
  units: PackingUnit[],
  variants: Variant[][],
  boxes: BoxSpec[],
  stock: Map<string, number> | undefined,
  chosen: SolvedParcel[],
  lowerBound: number,
  charge: ChargeRule = DEFAULT_CHARGE_RULE,
): ProofResult {
  const k = chosen.length;
  const explanation: string[] = [];
  if (k === 0 || charge.billingStepG <= 0) return { label: 'heuristic', explanation, openCandidates: [], rejected: 0 };
  const target: ProofTarget = {
    parcels: k,
    billable_g: chosen.reduce((s, p) => s + p.billable_weight_g, 0),
    box_price_vnd: sumPrice(chosen.map((p) => p.box)),
  };
  const bound = comboBound(units, variants, charge);
  const maxSize = Math.min(units.length, Math.floor(target.billable_g / charge.billingStepG));
  const combos: BoxSpec[][] = [];
  for (let size = Math.max(1, lowerBound); size <= maxSize; size += 1) {
    // Chỉ tổ hợp có tổng cận dưới cước ≤ cước hiện tại.
    const found = multisets(boxes, size, bound.floorG, target.billable_g, stock);
    if (found === null || combos.length + found.length > MAX_MULTISETS) {
      explanation.push('Quá nhiều tổ hợp thùng tốt hơn cần kiểm tra — không chứng minh.');
      return { label: 'heuristic', explanation, openCandidates: [], rejected: 0 };
    }
    combos.push(...found.filter((c) => cheapestCanBeat(bound, c, target)));
  }
  combos.sort((a, b) => bound.billableLb(a) - bound.billableLb(b) || sumPrice(a) - sumPrice(b) || a.length - b.length);
  explanation.push(
    `Cân tính cước đang có ${formatGAsKg(target.billable_g)}: mỗi kiện tốn ít nhất ${formatGAsKg(charge.billingStepG)} nên chỉ xét tổ hợp tới ${String(maxSize)} kiện.`,
  );
  const open: BoxSpec[][] = [];
  let rejected = 0;
  for (const combo of combos) {
    // Cước là bậc đầu: tổ hợp nào cũng phải hạ xuống mức cước còn có thể thắng.
    const r = screenCombo(units, variants, bound, combo, cheapestTarget(target, combo.length), true);
    if ('open' in r) {
      open.push(...r.open);
      continue;
    }
    rejected += 1;
    if (rejected <= MAX_REJECT_LINES) explanation.push(`${combo.map((b) => b.code).join(' + ')}: không thể — ${r.reason}.`);
  }
  if (rejected > MAX_REJECT_LINES) explanation.push(`… và ${String(rejected - MAX_REJECT_LINES)} tổ hợp khác cũng bị loại.`);
  if (open.length > 0) {
    explanation.push(`${String(open.length)} tổ hợp có thể rẻ hơn chưa loại được bằng kiểm tra nhanh (vd ${open[0]?.map((b) => b.code).join(' + ') ?? ''}).`);
    return { label: 'heuristic', explanation, openCandidates: open, rejected };
  }
  explanation.push('Mọi tổ hợp cước thấp hơn, cùng cước mà giá thùng thấp hơn, hoặc cùng cả hai mà ít kiện hơn đều không thể chứa đơn → tối ưu về cân tính cước, giá thùng và số kiện.');
  return { label: 'optimal_global', explanation, openCandidates: [], rejected };
}
