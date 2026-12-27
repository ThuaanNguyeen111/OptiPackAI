/**
 * AOFP-772 — quy trình mẫu: các bước thao tác chung của một kiện (đặt phiếu, đếm món, dán thùng, dán tem…),
 * 2 bản Thùng / Túi niêm phong. Hàm thuần, không gọi DB.
 *
 * Khối "các bước đặt món" (mã `placements`) do bộ giải sinh, chỉ giữ một chỗ trong danh sách.
 * Quy trình chỉ là hướng dẫn hiển thị — KHÔNG đổi cổng chặn của phiên đóng gói (in phiếu, quét, cân, niêm phong).
 */
export const PROCEDURE_KINDS = ['carton', 'mailer'] as const;
export type ProcedureKind = (typeof PROCEDURE_KINDS)[number];

export const PLACEMENTS_CODE = 'placements';

/** Bước có cổng chặn ở BE (in phiếu trước niêm phong, tem mã nhóm, đếm đủ món): sửa câu được, không xoá được. */
export const LOCKED_STEP_CODES = ['slip', 'count', 'label'] as const;

/** Bước có sẵn của từng loại bao bì (web có hoạt ảnh riêng cho phần lớn các bước này). */
const BUILTIN_CODES: Record<ProcedureKind, readonly string[]> = {
  carton: ['fill', 'slip', 'count', 'close', 'label'],
  mailer: ['slip', 'count', 'bagIn', 'seal', 'label'],
};

export const PROCEDURE_REASONS = ['faster', 'safer', 'missing_step', 'wrong_in_practice', 'other'] as const;
export type ProcedureReason = (typeof PROCEDURE_REASONS)[number];

export const PROCEDURE_MAX_STEPS = 30;
export const PROCEDURE_TEXT_MAX = 300;

export interface ProcedureStep {
  code: string;
  /** Câu hướng dẫn, hiện nguyên văn (không đưa AI viết lại). Rỗng với khối `placements`. */
  text: string;
  tip: string | null;
}

const step = (code: string, text: string): ProcedureStep => ({ code, text, tip: null });
const SLIP = 'Đặt phiếu đơn hàng (mỗi đơn 1 tờ) lên trên chồng hàng.';

export const DEFAULT_PROCEDURES: Record<ProcedureKind, ProcedureStep[]> = {
  carton: [
    step(PLACEMENTS_CODE, ''),
    step('fill', 'Chèn vật liệu chèn vào khoảng trống cho hàng không xê dịch.'),
    step('slip', SLIP),
    step('count', 'Đếm lại đủ số món của kiện trước khi dán thùng.'),
    step('close', 'Gập 2 nắp ngắn rồi 2 nắp dài, dán băng keo.'),
    step('label', 'Dán tem mã nhóm lên mặt trên của thùng.'),
  ],
  mailer: [
    step(PLACEMENTS_CODE, ''),
    step('slip', SLIP),
    step('count', 'Đếm lại đủ số món của kiện trước khi cho vào túi.'),
    step('bagIn', 'Cho cả chồng hàng vào túi, món lớn và nặng nằm dưới.'),
    step('seal', 'Ép bớt không khí, bóc lớp giấy bảo vệ keo, gập nắp dán kín. Không cần băng keo.'),
    step('label', 'In tem mã nhóm, dán lên mặt phẳng lớn của túi.'),
  ],
};

export function isLockedStep(code: string): boolean {
  return (LOCKED_STEP_CODES as readonly string[]).includes(code);
}

const CUSTOM_CODE = /^custom_[a-z0-9]{6,24}$/;

export type ProcedureCheck = { ok: true; steps: ProcedureStep[] } | { ok: false; message: string };

/**
 * Kiểm một quy trình gửi lên và chuẩn hoá (cắt khoảng trắng, cấp mã cho bước mới).
 * `newCode` tách ra để test không phụ thuộc số ngẫu nhiên.
 */
export function checkProcedure(
  kind: ProcedureKind,
  input: readonly { code?: string | null; text?: string | null; tip?: string | null }[],
  newCode: () => string,
): ProcedureCheck {
  if (input.length === 0 || input.length > PROCEDURE_MAX_STEPS) {
    return { ok: false, message: `Quy trình phải có từ 1 đến ${String(PROCEDURE_MAX_STEPS)} bước.` };
  }
  const seen = new Set<string>();
  const steps: ProcedureStep[] = [];
  for (const [index, raw] of input.entries()) {
    const at = `Bước ${String(index + 1)}`;
    const given = raw.code?.trim() ?? '';
    const code = given === '' ? newCode() : given;
    if (code !== PLACEMENTS_CODE && !BUILTIN_CODES[kind].includes(code) && !CUSTOM_CODE.test(code)) {
      return { ok: false, message: `${at}: mã bước "${code}" không dùng được cho quy trình này.` };
    }
    if (seen.has(code)) return { ok: false, message: `${at}: bước "${code}" bị lặp.` };
    seen.add(code);
    const text = raw.text?.replace(/\s+/g, ' ').trim() ?? '';
    const tip = raw.tip?.replace(/\s+/g, ' ').trim() ?? '';
    if (code === PLACEMENTS_CODE) {
      steps.push({ code, text: '', tip: null });
      continue;
    }
    if (text === '') return { ok: false, message: `${at}: chưa có câu hướng dẫn.` };
    if (text.length > PROCEDURE_TEXT_MAX || tip.length > PROCEDURE_TEXT_MAX) {
      return { ok: false, message: `${at}: câu hướng dẫn và lưu ý tối đa ${String(PROCEDURE_TEXT_MAX)} ký tự.` };
    }
    steps.push({ code, text, tip: tip === '' ? null : tip });
  }
  if (!seen.has(PLACEMENTS_CODE)) return { ok: false, message: 'Quy trình phải giữ khối "Các bước đặt món".' };
  const missing = LOCKED_STEP_CODES.filter((c) => !seen.has(c));
  if (missing.length > 0) {
    const names: Record<(typeof LOCKED_STEP_CODES)[number], string> = { slip: 'đặt phiếu đơn hàng', count: 'đếm đủ món', label: 'dán tem mã nhóm' };
    return { ok: false, message: `Không xoá được bước bắt buộc: ${missing.map((c) => names[c]).join(', ')}. Chỉ sửa được câu của các bước này.` };
  }
  return { ok: true, steps };
}
