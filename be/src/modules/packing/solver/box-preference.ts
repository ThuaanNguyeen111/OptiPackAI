import type { BoxSpec, PackingUnit } from '../../packaging/engine/types';
import { solveWithMailers, type MailerSolveOptions } from './solve-with-mailers';
import type { SolveOptions, SolveResult } from './types';

/**
 * AOFP-490 — luật ưu tiên thùng học từ góp ý của nhân viên (Admin đã duyệt).
 * Giải lại đơn CHỈ với thùng được đề xuất; nhận khi vẫn xếp đủ mọi món và không thêm kiện.
 * Không đạt thì giữ phương án của bộ giải, kèm câu giải thích vì sao luật không dùng được.
 */
export interface BoxPreferenceRule {
  boxCode: string;
  /** Tên loại sản phẩm để viết câu giải thích, VD "áo thun + quần dài/jean". */
  label: string;
}

export function applyBoxPreference(
  units: PackingUnit[],
  boxes: BoxSpec[],
  options: SolveOptions,
  mailerOptions: MailerSolveOptions,
  normal: SolveResult,
  rule: BoxPreferenceRule,
): { result: SolveResult; applied: boolean; note: string } {
  const head = `Góp ý đã duyệt: kiện gồm ${rule.label} nên dùng thùng ${rule.boxCode}`;
  const keep = (why: string): { result: SolveResult; applied: boolean; note: string } => ({
    result: normal,
    applied: false,
    note: `${head} — chưa áp dụng: ${why}.`,
  });
  if (normal.parcels.length > 0 && normal.parcels.every((p) => p.box.code === rule.boxCode)) {
    return { result: normal, applied: true, note: `${head} — trùng với phương án bộ giải chọn.` };
  }
  const box = boxes.find((b) => b.code === rule.boxCode);
  if (!box || (options.excludeBoxCodes ?? []).includes(rule.boxCode)) return keep('thùng này không còn dùng hoặc đang bị loại');
  if (options.availability && (options.availability.get(rule.boxCode) ?? 0) <= 0) return keep('kho đã hết thùng này');

  const tried = solveWithMailers(units, [box], options, { ...mailerOptions, mailers: [] });
  if (tried.unplaced.length > 0) return keep(`thùng ${rule.boxCode} không chứa đủ mọi món`);
  if (tried.parcels.length > normal.parcels.length) {
    return keep(`cần ${String(tried.parcels.length)} kiện thay vì ${String(normal.parcels.length)}`);
  }
  return {
    result: { ...tried, explanation: [`${head} — đã áp dụng.`, ...tried.explanation] },
    applied: true,
    note: '',
  };
}
