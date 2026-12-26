import { apiRequest } from '../lib/api'
import { uploadProofPhotos } from './proof-photos.api'

/**
 * 11/11/2026 — Ảnh phiếu nhà cung cấp + đọc phiếu bằng AI (OCR) để đối chiếu số lượng
 * khi nhập kho (phiếu nhập) và nhập vật tư (thùng / túi / vật tư chèn / mua vật liệu).
 */

export type OcrStatus = 'matched' | 'mismatch' | 'partial' | 'not_checked'

/** SKU backend dò được cho một dòng phiếu (BE AOFP-525): theo mã in, không có thì theo tên. */
export type ReceiptSkuMatch = {
  masterSku: string | null
  sellerSku: string | null
  platform: string | null
  shopId: string | null
  name: string
  matchedBy: 'code' | 'name'
  score: number
  /** Ô đang chứa mã này ở kho đã gửi (rỗng nếu chưa gán ô). */
  bins: { assignmentId: string; binLocationId: string; binCode: string; quantityOnHand: number }[]
}

export type ReceiptScanLine = {
  index: number
  text: string
  code: string | null
  quantity: number
  unit: string | null
  /** Đơn giá in trên phiếu; null = phiếu không in hoặc đọc không rõ. */
  unitPriceVnd?: number | null
  match?: ReceiptSkuMatch | null
}

export type ReceiptScan = {
  scanId: string
  model: string
  supplier: string | null
  documentDate: string | null
  /** Số phiếu AI đọc trên ảnh. */
  documentNo?: string | null
  /** Mã lô in trên phiếu (AI đọc, 1 mã cho cả phiếu). */
  lotCode?: string | null
  lines: ReceiptScanLine[]
}

/** Phần gửi kèm body khi lưu (tên field theo BE). */
export type ReceiptEvidencePayload = {
  document_photo_urls: string[]
  ocr_scan_id?: string
  ocr_line_index?: number
  mismatch_reason_code?: string
  mismatch_reason_note?: string
  /** Số phiếu NCC khi nhập vật tư (không bắt buộc). */
  supplier_document_no?: string
}

/** Phần "phiếu NCC" BE trả trong lịch sử nhập vật tư. */
export type IntakeEvidence = {
  documentPhotoUrls: string[]
  /** AOFP-311: ảnh phiếu rất giống ảnh đã dùng cho lần nhập trước (BE không chặn, chỉ gắn cờ). */
  photoSuspect: boolean
  supplier: string | null
  ocrStatus: OcrStatus | null
  ocrText: string | null
  ocrQuantity: number | null
  mismatchReason: string | null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function mapSkuMatch(raw: unknown): ReceiptSkuMatch | null {
  const m = asRecord(raw)
  if (!m) return null
  const masterSku = str(m.masterSku)
  const sellerSku = str(m.sellerSku)
  if (!masterSku && !sellerSku) return null
  const bins = Array.isArray(m.bins) ? m.bins : []
  return {
    masterSku,
    sellerSku,
    platform: str(m.platform),
    shopId: str(m.shopId),
    name: str(m.name) ?? '',
    matchedBy: m.matchedBy === 'name' ? 'name' : 'code',
    score: num(m.score) ?? 0,
    bins: bins.flatMap((b) => {
      const bin = asRecord(b)
      const assignmentId = str(bin?.assignmentId)
      if (!bin || !assignmentId) return []
      return [{ assignmentId, binLocationId: str(bin.binLocationId) ?? '', binCode: str(bin.binCode) ?? '', quantityOnHand: num(bin.quantityOnHand) ?? 0 }]
    }),
  }
}

export function toOcrStatus(value: unknown): OcrStatus | null {
  return value === 'matched' || value === 'mismatch' || value === 'partial' || value === 'not_checked' ? value : null
}

export function mapIntakeEvidence(raw: Record<string, unknown>): IntakeEvidence {
  const urls = raw.documentPhotoUrls ?? raw.document_photo_urls
  return {
    documentPhotoUrls: Array.isArray(urls) ? urls.filter((u): u is string => typeof u === 'string') : [],
    photoSuspect: raw.photoSuspect === true || raw.photo_suspect === true,
    supplier: str(raw.supplier),
    ocrStatus: toOcrStatus(raw.ocrStatus ?? raw.ocr_status),
    ocrText: str(raw.ocrText ?? raw.ocr_text),
    ocrQuantity: num(raw.ocrQuantity ?? raw.ocr_quantity),
    mismatchReason: str(raw.mismatchReason ?? raw.mismatch_reason),
  }
}

/** POST /proof-photos?purpose=receipt — 1–3 ảnh, mỗi ảnh ≤ 10 MB. Trả URL theo thứ tự gửi. */
export function uploadReceiptPhotos(files: File[]): Promise<string[]> {
  return uploadProofPhotos(files, 'receipt')
}

/** POST /receipt-ocr — AI đọc phiếu. Lỗi 503 (WH_RECEIPT_OCR_FAILED) → FE cho nhập tay ("chưa đối chiếu"). */
export async function scanReceipt(photoUrls: string[], warehouseId?: string): Promise<ReceiptScan> {
  const res = asRecord(
    await apiRequest<unknown>('/receipt-ocr', {
      method: 'POST',
      auth: true,
      body: { photo_urls: photoUrls, ...(warehouseId ? { warehouse_id: warehouseId } : {}) },
      timeoutMs: 90_000,
    }),
  )
  const scanId = str(res?.scanId)
  if (!res || !scanId) throw new Error('Kết quả đọc phiếu không đúng định dạng.')
  const lines = Array.isArray(res.lines) ? res.lines : []
  return {
    scanId,
    model: str(res.model) ?? '',
    supplier: str(res.supplier),
    documentDate: str(res.documentDate),
    documentNo: str(res.documentNo),
    lotCode: str(res.lotCode),
    lines: lines.flatMap((raw, i) => {
      const line = asRecord(raw)
      const quantity = num(line?.quantity)
      const text = str(line?.text)
      if (!line || quantity === null || !text) return []
      return [{ index: num(line.index) ?? i, text, code: str(line.code), quantity, unit: str(line.unit), unitPriceVnd: num(line.unitPriceVnd), match: mapSkuMatch(line.match) }]
    }),
  }
}

export type StoredReceiptPhoto = { url: string; createdAt: string | null }

/** GET /receipt-ocr/photos — 16/11/2026: ảnh phiếu đã tải lên trước đó, mới nhất trước (24 ảnh/trang). */
export async function listReceiptPhotos(cursor?: string): Promise<{ photos: StoredReceiptPhoto[]; nextCursor: string | null }> {
  const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''
  const res = asRecord(await apiRequest<unknown>(`/receipt-ocr/photos${q}`, { auth: true }))
  const photos = Array.isArray(res?.photos) ? res.photos : []
  return {
    photos: photos.flatMap((raw) => {
      const p = asRecord(raw)
      const url = str(p?.url)
      return url ? [{ url, createdAt: str(p?.createdAt) }] : []
    }),
    nextCursor: str(res?.nextCursor),
  }
}
