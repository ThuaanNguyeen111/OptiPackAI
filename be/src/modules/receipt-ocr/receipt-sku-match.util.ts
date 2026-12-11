/**
 * 11/12/2026 — dò SKU cho từng dòng phiếu NCC mà AI đọc được (hàm thuần, không đọc DB).
 *
 * - Dòng có mã in trên phiếu: so mã với mã SKU (bỏ dấu, hoa/thường, khoảng trắng, gạch).
 *   Mã không khớp SKU nào (NCC dùng mã riêng) thì thử theo tên.
 * - Dòng chỉ có tên: so từ của tên trên phiếu với tên sản phẩm (kèm màu, size) của SKU, lấy SKU khớp nhất.
 *   VD phiếu ghi "Áo thun trắng size M", có 3 SKU áo thun trắng S / M / L → lấy SKU size M.
 * - Không đủ giống (điểm < NAME_MATCH_MIN_SCORE) → null, nhân viên tự chọn mã.
 * Kết quả chỉ để điền sẵn; nhân viên xem lại và sửa trước khi lưu phiếu.
 */

export const NAME_MATCH_MIN_SCORE = 0.5;

export interface SkuCandidate {
  kind: 'master' | 'seller';
  /** SKU nội bộ (kind master), hoặc SKU nội bộ mà SKU sàn đã nối (kind seller, có thể null). */
  master_sku: string | null;
  seller_sku: string | null;
  platform: string | null;
  shop_id: string | null;
  /** Mã đem so với mã trên phiếu. */
  code: string;
  /** Tên hiển thị. */
  name: string;
  /** Chữ đem so khi dò theo tên (tên + màu + size). */
  match_text: string;
}

export interface SkuLineMatch {
  candidate: SkuCandidate;
  matched_by: 'code' | 'name';
  /** 1 = khớp mã; dò theo tên = độ giống 0–1. */
  score: number;
}

/** Bỏ dấu tiếng Việt, đ → d, chữ thường. */
function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

/** Mã so khớp: chỉ còn chữ + số, chữ HOA. "atHun 021-trang_m" → "ATHUN021TRANGM". */
export function normalizeSkuCode(value: string): string {
  return fold(value).replace(/[^a-z0-9]/g, '').toUpperCase();
}

// Từ hay có trên phiếu nhưng không giúp phân biệt sản phẩm.
const STOP_WORDS = new Set(['size', 'sz', 'mau', 'color', 'loai', 'hang', 'sp', 'san', 'pham']);

export function nameTokens(value: string): string[] {
  return fold(value)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0 && !STOP_WORDS.has(t));
}

/** Độ giống 2 tên (Dice trên tập từ): 2·chung / (từ phiếu + từ SKU). */
export function nameSimilarity(slipName: string, skuText: string): number {
  const a = new Set(nameTokens(slipName));
  const b = new Set(nameTokens(skuText));
  if (a.size === 0 || b.size === 0) return 0;
  let common = 0;
  for (const t of a) if (b.has(t)) common += 1;
  return (2 * common) / (a.size + b.size);
}

/** SKU nội bộ trước SKU sàn; cùng loại thì mã nhỏ hơn trước (kết quả ổn định). */
function preferOrder(x: SkuCandidate, y: SkuCandidate): number {
  if (x.kind !== y.kind) return x.kind === 'master' ? -1 : 1;
  return x.code.localeCompare(y.code);
}

export interface SkuMatcher {
  match(line: { text: string; code: string | null }): SkuLineMatch | null;
}

export function buildSkuMatcher(candidates: SkuCandidate[]): SkuMatcher {
  const byCode = new Map<string, SkuCandidate[]>();
  for (const c of candidates) {
    const key = normalizeSkuCode(c.code);
    if (!key) continue;
    const list = byCode.get(key) ?? [];
    list.push(c);
    byCode.set(key, list);
  }
  for (const list of byCode.values()) list.sort(preferOrder);

  const byName = (name: string): SkuLineMatch | null => {
    let best: SkuLineMatch | null = null;
    for (const c of candidates) {
      const score = nameSimilarity(name, c.match_text);
      if (score < NAME_MATCH_MIN_SCORE) continue;
      if (!best || score > best.score || (score === best.score && preferOrder(c, best.candidate) < 0)) {
        best = { candidate: c, matched_by: 'name', score: Math.round(score * 100) / 100 };
      }
    }
    return best;
  };

  return {
    match(line) {
      if (line.code) {
        const hit = byCode.get(normalizeSkuCode(line.code))?.[0];
        if (hit) return { candidate: hit, matched_by: 'code', score: 1 };
      }
      return byName(line.text);
    },
  };
}

/** Mã lô in trên phiếu → đúng khuôn ô mã lô của phiếu nhập (chữ, số, gạch ngang, 3–40), sai khuôn → null. */
export function cleanLotCode(value: string | null): string | null {
  if (!value) return null;
  const v = value.trim().replace(/\s+/g, '-').toUpperCase();
  return /^[A-Z0-9-]{3,40}$/.test(v) ? v : null;
}
