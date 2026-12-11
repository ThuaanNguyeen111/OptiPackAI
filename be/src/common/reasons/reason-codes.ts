import { ValidationOptions, registerDecorator } from 'class-validator';

/**
 * 07/12/2026 (10.5) — lý do bắt buộc chọn từ DANH SÁCH thay vì gõ tự do (gõ "." cũng qua).
 * Chỉ khi chọn "other" (Khác) mới phải tự ghi, và ghi chú phải "có nghĩa" (isMeaningfulNote).
 * Lưu xuống DB vẫn là CHỮ (nhãn, hoặc "Khác: <ghi chú>") để màn hình / thông báo cũ hiện như trước.
 */
export const OTHER_REASON = 'other' as const;

/** Số nhập khác số trên phiếu NCC (dòng phiếu nhập, nhập vật tư). */
export const MISMATCH_REASONS = {
  supplier_short: 'NCC giao thiếu',
  supplier_over: 'NCC giao dư',
  damaged_returned: 'Hàng hỏng lúc nhận, đã trả NCC',
  slip_wrong: 'Phiếu NCC ghi sai',
  ai_misread_quantity: 'AI đọc sai số trên phiếu',
  other: 'Khác',
} as const;

/** Phiếu chỉ khớp một phần (dòng phiếu chưa gắn / dòng nhập không gắn dòng phiếu). */
export const PARTIAL_REASONS = {
  supplier_missing_item: 'NCC giao thiếu mã',
  ai_missed_line: 'AI đọc thiếu dòng',
  ai_extra_line: 'AI đọc thừa dòng',
  other: 'Khác',
} as const;

/** Admin nhập thêm không có ảnh phiếu. */
export const NO_PHOTO_REASONS = {
  opening_stock: 'Nhập tồn đầu kỳ',
  slip_lost: 'Phiếu NCC bị mất',
  other: 'Khác',
} as const;

/** 07/12/2026 (10.3) — Admin chọn ngày nhập cũ hơn 30 ngày. */
export const BACKDATE_REASONS = {
  opening_stock: 'Nhập tồn đầu kỳ',
  late_entry: 'Nhập bù phiếu cũ',
  slip_date: 'Sửa ngày theo phiếu NCC',
  other: 'Khác',
} as const;

/** 07/12/2026 (10.4 a) — số phiếu nhân viên gõ khác số AI đọc trên ảnh (cả 2 số đều chưa từng nhập). */
export const DOCUMENT_NO_MISMATCH_REASONS = {
  ai_misread_document_no: 'AI đọc sai số phiếu',
  slip_wrong: 'Phiếu NCC ghi sai',
  other: 'Khác',
} as const;

/**
 * 11/12/2026 — "Từ chối lô": hàng NCC giao không khớp phiếu → không nhập kho, lưu phiếu "Từ chối nhận", báo Admin + Store Owner.
 * Số phiếu NCC bị khoá: NCC giao lại phải dùng tờ phiếu mới (số mới).
 */
export const REJECT_LOT_REASONS = {
  count_short: 'Giao thiếu so với phiếu',
  count_over: 'Giao dư so với phiếu',
  wrong_items: 'Giao sai mã hàng',
  wrong_lot: 'Sai lô hàng',
  damaged: 'Hàng hỏng, không đạt',
  other: 'Khác',
} as const;
export type RejectLotReasonCode = keyof typeof REJECT_LOT_REASONS;

export type MismatchReasonCode = keyof typeof MISMATCH_REASONS;
export type PartialReasonCode = keyof typeof PARTIAL_REASONS;
export type NoPhotoReasonCode = keyof typeof NO_PHOTO_REASONS;
export type BackdateReasonCode = keyof typeof BACKDATE_REASONS;
export type DocumentNoMismatchReasonCode = keyof typeof DOCUMENT_NO_MISMATCH_REASONS;

export const MEANINGFUL_NOTE_MIN_LENGTH = 10;
export const MEANINGFUL_NOTE_MESSAGE = 'Ghi rõ lý do: ít nhất 10 ký tự và ít nhất 2 từ có từ 2 chữ cái trở lên (VD "Thùng bị ướt 5 cái").';

/**
 * Ghi chú "có nghĩa": ≥ 10 ký tự (bỏ khoảng trắng 2 đầu) VÀ có ít nhất 2 từ dài ≥ 2 CHỮ CÁI
 * (các từ khác dài bao nhiêu cũng được — "5", "ở" vẫn hợp lệ).
 * VD qua: "Thùng bị ướt 5 cái", "Hàng ở kho cũ". Chặn: ".", "a b c d e", "aaaaaaaaaa", "12345 67890".
 */
export function isMeaningfulNote(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  if (text.length < MEANINGFUL_NOTE_MIN_LENGTH) return false;
  const words = text.split(/\s+/).filter((w) => (w.match(/\p{L}/gu) ?? []).length >= 2);
  return words.length >= 2;
}

/**
 * Đặt trên ô MÃ lý do: chọn "other" thì ô ghi chú `noteField` phải "có nghĩa" (isMeaningfulNote).
 * (Đặt trên ô mã vì ô ghi chú là tùy chọn — @IsOptional bỏ qua mọi kiểm tra khi ghi chú bỏ trống.)
 */
export function OtherNeedsMeaningfulNote(noteField: string, options?: ValidationOptions): PropertyDecorator {
  return (target: object, propertyName: string | symbol): void => {
    registerDecorator({
      name: 'otherNeedsMeaningfulNote',
      target: target.constructor,
      propertyName: String(propertyName),
      constraints: [noteField],
      options: { message: `Chọn "Khác" thì ${noteField}: ${MEANINGFUL_NOTE_MESSAGE}`, ...options },
      validator: {
        validate: (value: unknown, args): boolean =>
          value !== OTHER_REASON || isMeaningfulNote((args?.object as Record<string, unknown> | undefined)?.[noteField]),
      },
    });
  };
}

/**
 * Chữ lưu xuống DB từ mã + ghi chú. "other" → "Khác: <ghi chú>"; mã khác → nhãn (+ " — <ghi chú>" nếu có ghi thêm).
 * Không có mã → null (caller tự quyết có bắt buộc hay không).
 */
export function reasonText(labels: Readonly<Record<string, string>>, code: string | undefined | null, note?: string | null): string | null {
  if (!code) return null;
  const label = labels[code] ?? code;
  const extra = note?.trim() ?? '';
  if (code === OTHER_REASON) return `${label}: ${extra}`;
  return extra ? `${label} — ${extra}` : label;
}
