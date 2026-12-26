import { HttpStatus } from '@nestjs/common';
import type { Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { RECEIPT_OCR_ERROR_CODES } from './receipt-ocr.errors';
import type { OcrStatus, ReceiptOcrCheck, ReceiptOcrLine, ReceiptOcrSnapshot } from './schemas/receipt-ocr-scan.schema';
import { normalizeDocumentToken, supplierDocumentKey } from '../warehouse/supplier-document.util';
import { cleanLotCode } from './receipt-sku-match.util';
import { MAX_UNIT_COST_VND } from '../warehouse/dto/stock-receipt.dto';

export const MAX_OCR_LINES = 200;

export interface ParsedOcrResult {
  supplier: string | null;
  document_date: string | null;
  document_no: string | null; // 06/12/2026 — số phiếu NCC
  lot_code: string | null; // 11/12/2026 — mã lô in trên phiếu (1 mã cho cả phiếu), đã chuẩn khuôn
  lines: ReceiptOcrLine[];
  /** 09/12/2026 — AI phân loại ảnh có phải phiếu giao hàng / phiếu nhập không. null = AI không trả trường này. */
  is_delivery_slip: boolean | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const t = value.trim().slice(0, max);
  return t.length > 0 ? t : null;
}

/** Thấp hơn mức này thì gần như chắc là đọc nhầm ("90.000" thành 90): để trống cho người nhập gõ. */
const MIN_PRINTED_PRICE_VND = 1_000;

/** Đơn giá in trên phiếu: "90.000", "90,000 đ", "90.000,00", "90k" → 90000. Không chắc thì null, không đoán. */
export function parseUnitPrice(raw: unknown): number | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const value = String(raw).trim().toLowerCase().replace(/(vnđ|vnd|đồng|đ|₫)\.?$/, '').replace(/\s/g, '');
  const short = /^(\d{1,5})k$/.exec(value);
  if (!short && !/^\d+([.,]\d+)*$/.test(value)) return null;
  const price = short ? Number(short[1]) * 1_000 : Number(value.replace(/[.,]\d{1,2}$/, '').replace(/[.,]/g, ''));
  return Number.isInteger(price) && price >= MIN_PRINTED_PRICE_VND && price <= MAX_UNIT_COST_VND ? price : null;
}

/** Kiểm output AI. Sai khuôn → null. Dòng thiếu tên hoặc số lượng không phải số nguyên ≥ 0 → bỏ dòng đó. */
export function parseOcrResult(raw: unknown): ParsedOcrResult | null {
  if (!isRecord(raw) || !Array.isArray(raw.lines)) return null;
  const lines: ReceiptOcrLine[] = [];
  for (const item of raw.lines.slice(0, MAX_OCR_LINES)) {
    if (!isRecord(item)) continue;
    const name = text(item.text, 200);
    // "1.000" / "1,000" trên phiếu VN là một nghìn.
    const qty = typeof item.quantity === 'string' && item.quantity.trim() !== '' ? Number(item.quantity.replace(/[.,\s]/g, '')) : item.quantity;
    if (!name || typeof qty !== 'number' || !Number.isInteger(qty) || qty < 0) continue;
    const price = parseUnitPrice(item.unit_price);
    lines.push({ text: name, code: text(item.code, 80), quantity: qty, unit: text(item.unit, 20), ...(price === null ? {} : { unit_price_vnd: price }) });
  }
  return {
    supplier: text(raw.supplier, 120),
    document_date: text(raw.document_date, 40),
    document_no: text(raw.document_no, 60),
    lot_code: cleanLotCode(text(raw.lot_code, 60)),
    lines,
    is_delivery_slip: typeof raw.is_delivery_slip === 'boolean' ? raw.is_delivery_slip : null,
  };
}

/**
 * 11/12/2026 — AI đọc RIÊNG từng ảnh rồi ghép. Ảnh có phần đầu phiếu (NCC / số phiếu / ngày / mã lô) mà khác nhau giữa các
 * ảnh → là nhiều tờ phiếu khác nhau (trả `conflict`). Ảnh không có phần đầu phiếu = trang tiếp theo, chỉ góp dòng hàng.
 * VD ảnh 1 "Xưởng A, PX-01, 01/12", ảnh 2 không có đầu phiếu → 1 phiếu. Ảnh 2 "Xưởng B, PX-77" → conflict (supplier, document_no).
 */
export function mergeSlipPages(
  pages: ParsedOcrResult[],
): { ok: true; merged: ParsedOcrResult } | { ok: false; conflict: { field: 'supplier' | 'document_no' | 'document_date' | 'lot_code'; values: string[]; photoIndexes: number[] }[] } {
  const fields = ['supplier', 'document_no', 'document_date', 'lot_code'] as const;
  const conflict: { field: (typeof fields)[number]; values: string[]; photoIndexes: number[] }[] = [];
  for (const field of fields) {
    const seen = new Map<string, { value: string; photoIndexes: number[] }>();
    pages.forEach((p, i) => {
      const value = p[field];
      if (!value) return;
      const key = normalizeDocumentToken(value);
      if (!key) return;
      const entry = seen.get(key) ?? { value, photoIndexes: [] };
      entry.photoIndexes.push(i);
      seen.set(key, entry);
    });
    if (seen.size > 1) {
      const entries = [...seen.values()];
      conflict.push({ field, values: entries.map((e) => e.value), photoIndexes: [...new Set(entries.flatMap((e) => e.photoIndexes))].sort((a, b) => a - b) });
    }
  }
  if (conflict.length > 0) return { ok: false, conflict };
  const first = (field: (typeof fields)[number]): string | null => pages.map((p) => p[field]).find((v) => v !== null) ?? null;
  const flags = pages.map((p) => p.is_delivery_slip);
  return {
    ok: true,
    merged: {
      supplier: first('supplier'),
      document_date: first('document_date'),
      document_no: first('document_no'),
      lot_code: first('lot_code'),
      lines: pages.flatMap((p) => p.lines).slice(0, MAX_OCR_LINES),
      is_delivery_slip: flags.some((f) => f === false) ? false : flags.every((f) => f === true) ? true : null,
    },
  };
}

/** 1 dòng nhân viên nhập, kèm dòng phiếu (OCR) mà nó ứng với. */
export interface OcrCheckInput {
  lineIndex: number;
  label: string;
  quantity: number;
  ocrLineIndex?: number;
  mismatchReason?: string;
}

export type OcrCheckProblem =
  | { kind: 'no_scan'; lineIndex: number }
  | { kind: 'out_of_range'; lineIndex: number; ocrLineIndex: number }
  | { kind: 'duplicate'; lineIndex: number; ocrLineIndex: number }
  | { kind: 'reason_required'; lineIndex: number; label: string; ocrQuantity: number; quantity: number }
  | { kind: 'partial_reason_required'; extraOcrLines: number[]; unlinkedLines: number[] }
  // 11/12/2026 — phiếu nhập kho: số đếm phải khớp đúng phiếu (strictCount). Lệch → không lưu, chỉ còn "Từ chối lô" hoặc "AI đọc sai".
  | { kind: 'count_mismatch'; lineIndex: number; label: string; ocrQuantity: number; quantity: number }
  | { kind: 'count_mismatch_lines'; extraOcrLines: number[]; unlinkedLines: number[] };

export type OcrCheckResult =
  | { ok: true; checks: ReceiptOcrCheck[]; status: OcrStatus; extraOcrLines: number[]; unlinkedLines: number[] }
  | { ok: false; problem: OcrCheckProblem };

/** So mã trên phiếu với SKU đã nhập, bỏ qua hoa/thường và ký tự ngăn cách. */
function sameCode(a: string, b: string): boolean {
  const norm = (v: string): string => v.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return norm(a) === norm(b);
}

/**
 * AOFP-328 — `fullCoverage` (phiếu nhập kho): phiếu có dòng chưa gắn dòng nhập, hoặc dòng nhập
 * không gắn dòng phiếu → `partial`, bắt `partialReason`. Nhập vật tư (1 mã / lần) không bật.
 */
export interface OcrCheckOptions {
  fullCoverage?: boolean;
  partialReason?: string;
  /**
   * 11/12/2026 — phiếu nhập kho (Thuận chốt): số đếm phải khớp ĐÚNG số in trên phiếu, phiếu phải đủ dòng.
   * Lệch (thiếu hoặc dư, dòng phiếu chưa gắn, dòng nhập không có trên phiếu) → không lưu, không còn "lý do lệch".
   */
  strictCount?: boolean;
  /** 11/12/2026 — nhân viên bấm "AI đọc sai": nhận theo số đếm, bỏ mọi luật khớp số; phiếu gắn cờ, báo Admin. */
  aiMisread?: boolean;
}

/** 11/12/2026 — ghi vào `mismatch_reason` / `ocr_partial_reason` khi nhân viên bấm "AI đọc sai". */
export const AI_MISREAD_REASON = 'AI đọc sai — nhận theo số đếm';

/**
 * Đối chiếu số đã nhập với số AI đọc trên phiếu. Lệch không chặn nhưng bắt lý do (Q2).
 * Không dòng nào gắn với phiếu → `not_checked` (chưa đối chiếu).
 */
export function checkAgainstScan(scanLines: ReceiptOcrLine[] | null, inputs: OcrCheckInput[], options: OcrCheckOptions = {}): OcrCheckResult {
  const checks: ReceiptOcrCheck[] = [];
  const used = new Set<number>();
  // 07/12/2026 — 1 dòng phiếu có thể chia ra NHIỀU ô (nhiều dòng nhập cùng mã gắn cùng 1 dòng phiếu) → so theo TỔNG.
  // VD phiếu "Áo thun đen S — 45", cất 3 ô 20/20/5 → 45 khớp, không hỏi gì; 20/15/5 = 40 → lệch 5, bắt 1 lý do cho cả nhóm.
  // Các dòng trong nhóm phải CÙNG mã (khác mã → lỗi như trước: dòng phiếu đã gắn với dòng khác).
  const groups = new Map<number, OcrCheckInput[]>();
  for (const input of inputs) {
    if (input.ocrLineIndex === undefined) continue;
    if (!scanLines) return { ok: false, problem: { kind: 'no_scan', lineIndex: input.lineIndex } };
    if (!scanLines[input.ocrLineIndex]) return { ok: false, problem: { kind: 'out_of_range', lineIndex: input.lineIndex, ocrLineIndex: input.ocrLineIndex } };
    const group = groups.get(input.ocrLineIndex);
    if (group && !sameCode(group[0]?.label ?? '', input.label)) {
      return { ok: false, problem: { kind: 'duplicate', lineIndex: input.lineIndex, ocrLineIndex: input.ocrLineIndex } };
    }
    if (group) group.push(input);
    else groups.set(input.ocrLineIndex, [input]);
  }
  for (const [ocrLineIndex, group] of groups) {
    const first = group[0];
    const ocr = scanLines?.[ocrLineIndex];
    if (!first || !ocr) continue;
    used.add(ocrLineIndex);
    const quantity = group.reduce((sum, g) => sum + g.quantity, 0);
    const reason = group.map((g) => g.mismatchReason?.trim() ?? '').find((r) => r.length > 0) ?? null;
    const differs = ocr.quantity !== quantity;
    const misread = options.aiMisread === true;
    if (differs && options.strictCount && !misread) {
      return { ok: false, problem: { kind: 'count_mismatch', lineIndex: first.lineIndex, label: first.label, ocrQuantity: ocr.quantity, quantity } };
    }
    if (differs && !reason && !misread) {
      return { ok: false, problem: { kind: 'reason_required', lineIndex: first.lineIndex, label: first.label, ocrQuantity: ocr.quantity, quantity } };
    }
    checks.push({
      line_index: first.lineIndex,
      line_indexes: group.map((g) => g.lineIndex),
      label: first.label,
      ocr_line_index: ocrLineIndex,
      ocr_text: ocr.text,
      ocr_quantity: ocr.quantity,
      quantity,
      mismatch_reason: differs ? (misread ? AI_MISREAD_REASON : reason) : null,
      code_mismatch: ocr.code !== null && !sameCode(ocr.code, first.label),
    });
  }
  const extraOcrLines = options.fullCoverage && scanLines ? scanLines.map((_, i) => i).filter((i) => !used.has(i)) : [];
  const unlinkedLines = options.fullCoverage && scanLines ? inputs.filter((i) => i.ocrLineIndex === undefined).map((i) => i.lineIndex) : [];
  const partial = extraOcrLines.length + unlinkedLines.length > 0;
  if (partial && options.strictCount && options.aiMisread !== true) {
    return { ok: false, problem: { kind: 'count_mismatch_lines', extraOcrLines, unlinkedLines } };
  }
  if (partial && options.aiMisread !== true && (options.partialReason?.trim() ?? '') === '') {
    return { ok: false, problem: { kind: 'partial_reason_required', extraOcrLines, unlinkedLines } };
  }
  const status: OcrStatus = checks.some((c) => c.ocr_quantity !== c.quantity)
    ? 'mismatch'
    : partial
      ? 'partial'
      : checks.length === 0
        ? 'not_checked'
        : 'matched';
  return { ok: true, checks, status, extraOcrLines, unlinkedLines };
}

/** Kết quả đối chiếu dùng chung cho phiếu nhập kho và nhập vật tư. */
export interface ResolvedOcrChecks {
  scanId: Types.ObjectId | null;
  snapshot: ReceiptOcrSnapshot | null;
  checks: ReceiptOcrCheck[];
  status: OcrStatus;
  extraOcrLines?: number[]; // AOFP-328 — dòng phiếu (OCR) không gắn dòng nhập nào
  partialReason?: string | null;
}

export const NOT_CHECKED: ResolvedOcrChecks = { scanId: null, snapshot: null, checks: [], status: 'not_checked' };

/**
 * 07/12/2026 (10.6) — trần số lượng MỖI LẦN nhập vật tư từ NCC (chặn gõ thừa nhiều số 0).
 * Thùng 2.000; túi (mailer / túi niêm phong) 5.000; vật tư chèn (góc xốp, gối hơi, giấy…) 10.000.
 * VD phiếu 100 thùng, gõ 10000 → chặn. Gõ thừa 1 số 0 (1000) thì lọt trần — bước "lệch với phiếu → chọn lý do" bắt.
 */
export const MATERIAL_INTAKE_CAPS = { box: 2_000, mailer: 5_000, cushioning: 10_000 } as const;

/** Các field ghi vào 1 dòng sổ `packaging_movements` loại purchase. */
export interface MaterialIntakeFields {
  document_photo_urls: string[];
  supplier: string | null;
  ocr_status: OcrStatus;
  ocr_scan_id: Types.ObjectId | null;
  ocr_text: string | null;
  ocr_quantity: number | null;
  mismatch_reason: string | null;
  photo_suspect: boolean; // (AOFP-311) ảnh phiếu nghi chụp lại phiếu đã dùng
  // 07/12/2026 (10.6) — số phiếu NCC nhân viên GÕ (không bắt buộc, không lấy số AI đọc) + khoá chống trùng NCC|số.
  supplier_document_no: string | null;
  supplier_document_key: string | null;
}

/** Nhập vật tư từ NCC phải kèm ảnh phiếu (Q3). Trả mảng ảnh đã kiểm. */
export function requireMaterialPhotos(urls: string[] | undefined): string[] {
  if (!urls || urls.length === 0) {
    throw new AppException(RECEIPT_OCR_ERROR_CODES.PURCHASE_PHOTO_REQUIRED, 'Tải ảnh phiếu giao hàng / hoá đơn của nhà cung cấp trước khi lưu.', HttpStatus.BAD_REQUEST);
  }
  return urls;
}

export function materialIntakeFields(
  photoUrls: string[], supplier: string | undefined, ocr: ResolvedOcrChecks, photoSuspect = false, documentNo?: string,
): MaterialIntakeFields {
  const check = ocr.checks[0];
  const typed = supplier?.trim() ?? '';
  const resolvedSupplier = typed.length > 0 ? typed : (ocr.snapshot?.supplier ?? null);
  const no = documentNo?.trim() ? documentNo.trim() : null;
  return {
    supplier_document_no: no,
    supplier_document_key: supplierDocumentKey(resolvedSupplier, no),
    document_photo_urls: photoUrls,
    supplier: resolvedSupplier,
    ocr_status: ocr.status,
    ocr_scan_id: ocr.scanId,
    ocr_text: check?.ocr_text ?? null,
    ocr_quantity: check?.ocr_quantity ?? null,
    mismatch_reason: check?.mismatch_reason ?? null,
    photo_suspect: photoSuspect,
  };
}

/** Phần "phiếu NCC" của 1 dòng sổ vật tư trả cho FE (dòng cũ trước 11/11/2026 đọc `.lean()` có thể thiếu field). */
export interface IntakeEvidenceResponse {
  documentPhotoUrls: string[];
  supplier: string | null;
  ocrStatus: OcrStatus | null;
  ocrText: string | null;
  ocrQuantity: number | null;
  mismatchReason: string | null;
  photoSuspect: boolean;
}

export function toIntakeEvidenceResponse(m: { [K in keyof MaterialIntakeFields]?: MaterialIntakeFields[K] | null }): IntakeEvidenceResponse {
  return {
    documentPhotoUrls: m.document_photo_urls ?? [],
    supplier: m.supplier ?? null,
    ocrStatus: m.ocr_status ?? null,
    ocrText: m.ocr_text ?? null,
    ocrQuantity: m.ocr_quantity ?? null,
    mismatchReason: m.mismatch_reason ?? null,
    photoSuspect: m.photo_suspect ?? false,
  };
}
