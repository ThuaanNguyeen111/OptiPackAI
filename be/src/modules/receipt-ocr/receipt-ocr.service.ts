import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import axios from 'axios';
import { type ClientSession, Model, Types } from 'mongoose';
import type { AiProviderConfig } from '../../config/ai.config';
import { AiSettingsService } from '../ai-settings/ai-settings.service';
import { AppException } from '../../common/exceptions/app-exception';
import { UserRole } from '../../common/enums/user-role.enum';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { extractJsonContent } from '../orders/consolidation-rule-ai.service';
import { ProofPhotosService, type ReceiptPhotoCheck } from '../proof-photos/proof-photos.service';
import { WAREHOUSE_ERROR_CODES } from '../warehouse/warehouse.errors';
import { supplierDocumentKey } from '../warehouse/supplier-document.util';
import { StockReceipt, type StockReceiptDocument } from '../warehouse/schemas/stock-receipt.schema';
import { RECEIPT_OCR_ERROR_CODES as E } from './receipt-ocr.errors';
import {
  AI_MISREAD_REASON,
  checkAgainstScan,
  materialIntakeFields,
  mergeSlipPages,
  parseOcrResult,
  type ParsedOcrResult,
  requireMaterialPhotos,
  type MaterialIntakeFields,
  type OcrCheckInput,
  type OcrCheckOptions,
  type ResolvedOcrChecks,
} from './receipt-ocr.util';
import type { SupplierReceiptEvidenceDto } from './dto/supplier-receipt-evidence.dto';
import { ReceiptSkuMatchService, type ReceiptLineSkuMatch } from './receipt-sku-match.service';
import { ReceiptOcrScan, type ReceiptOcrCheck, type ReceiptOcrLine, type ReceiptOcrScanDocument } from './schemas/receipt-ocr-scan.schema';
import { MISMATCH_REASONS, reasonText } from '../../common/reasons/reason-codes';
import { PackagingMovement, type PackagingMovementDocument } from '../packaging-materials/schemas/packaging-movement.schema';
import { RECEIPT_OCR_ATTEMPT_VALID_MS, ReceiptOcrAttempt, type ReceiptOcrAttemptDocument } from './schemas/receipt-ocr-attempt.schema';

export interface ReceiptOcrScanView {
  scanId: string;
  model: string;
  supplier: string | null;
  documentDate: string | null;
  /** 06/12/2026 — số phiếu / số chứng từ in trên phiếu NCC (FE điền sẵn ô "Số phiếu NCC"). */
  documentNo: string | null;
  /** 11/12/2026 — mã lô in trên phiếu (FE điền sẵn ô "Mã lô"); không có → null, hệ thống tự sinh như cũ. */
  lotCode: string | null;
  /**
   * 11/12/2026 — `match`: SKU khớp nhất của dòng (dò mã, không có / không khớp mã thì dò tên) trên mọi SKU của hệ thống,
   * kèm ô đang chứa mã đó ở kho gửi lên. null = không tìm thấy, nhân viên tự chọn. Chỉ để điền sẵn, nhân viên xem lại và sửa.
   */
  /** AOFP-845 — `unitPriceVnd`: đơn giá in trên phiếu, null = phiếu không in hoặc đọc không rõ. Chỉ để điền sẵn ô giá nhập. */
  lines: { index: number; text: string; code: string | null; quantity: number; unit: string | null; unitPriceVnd: number | null; match: ReceiptLineSkuMatch | null }[];
}

export type { ResolvedOcrChecks } from './receipt-ocr.util';

const MIN_VISION_TIMEOUT_MS = 60_000;
/**
 * Groq Free Tier (`on_demand`) áp trần OTPM = 1.000 output tokens/phút cho `qwen/qwen3.8-27b`.
 * Không gửi `max_tokens` thì Groq ước lượng mặc định 2048 > 1000 → chặn ngay HTTP 429 (`Request too large`, `x-should-retry: false`).
 * 1 trang phiếu ~10 dòng chỉ tốn ~520 output tokens; đặt 950 vừa đủ ~18–20 dòng/trang vừa nằm dưới trần 1000.
 * Các provider khác (VD Gemini 2.5 Flash tính chung thinking tokens vào `max_tokens`) không bị ép trần này.
 */
export const GROQ_VISION_MAX_TOKENS = 950;
const MAX_RATE_LIMIT_RETRY_MS = 10_000;

const SYSTEM_PROMPT = [
  'Bạn đọc ảnh phiếu nhập kho / phiếu giao hàng của nhà cung cấp (tiếng Việt) và trả về JSON.',
  // 09/12/2026 — phân loại trước: ảnh selfie, phong cảnh, màn hình, sản phẩm... không phải phiếu → chặn.
  '"is_delivery_slip" = true nếu ảnh là phiếu giao hàng / phiếu xuất / phiếu nhập kho / hoá đơn giao hàng của nhà cung cấp (giấy in hoặc viết tay có danh sách hàng),',
  'false nếu là ảnh khác (người, selfie, phong cảnh, sản phẩm, ảnh chụp màn hình, giấy tờ không liên quan). Chữ mờ / đọc không hết vẫn là phiếu.',
  'Mỗi mặt hàng trên phiếu là 1 phần tử của "lines": "text" = tên hàng đúng như in, "code" = mã hàng / SKU in trên phiếu (không có thì ""),',
  '"quantity" = số lượng THỰC GIAO dạng số nguyên (không phải đơn giá, không phải thành tiền),',
  // AOFP-845 — chuỗi đúng như in: để kiểu số thì "90.000" thành 90. Đơn vị tính không còn hỏi, vì phiếu dài sẽ vượt giới hạn trả lời.
  '"unit_price" = ĐƠN GIÁ của 1 cái, là chuỗi đúng như in (VD "90.000"); phiếu không có cột đơn giá hoặc không đọc rõ thì "", không lấy thành tiền, không tự tính.',
  '"supplier" = tên nhà cung cấp, "document_date" = ngày trên phiếu dạng YYYY-MM-DD,',
  '"document_no" = số phiếu / số chứng từ / số hoá đơn in trên phiếu (VD "PX-0012", "No. 000123"); không đọc được thì "".',
  '"lot_code" = mã lô / số lô in trên phiếu (VD "Lô: LO-2611-A"), chỉ khi phiếu có ghi; không có thì "".',
  'Không bịa dòng không có trên ảnh. Bỏ dòng tổng cộng.',
  // 11/12/2026 — mỗi lần gọi chỉ 1 ảnh; hệ thống tự ghép các ảnh và tự phát hiện nhiều tờ khác nhau.
  'Mỗi lần gọi là ĐÚNG 1 ảnh. Ảnh có thể là trang tiếp theo của phiếu (không có phần đầu phiếu):',
  'khi đó "supplier", "document_no", "document_date", "lot_code" để "" và chỉ đọc các dòng hàng có trên ảnh.',
  'Nếu một ảnh vô tình có nhiều tờ, "document_no" chỉ lấy số phiếu của tờ rõ nhất; không ghép nhiều số bằng dấu phẩy.',
].join(' ');

const RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['is_delivery_slip', 'supplier', 'document_date', 'document_no', 'lot_code', 'lines'],
  properties: {
    is_delivery_slip: { type: 'boolean' },
    supplier: { type: 'string' },
    document_date: { type: 'string' },
    document_no: { type: 'string' },
    lot_code: { type: 'string' },
    lines: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['text', 'code', 'quantity', 'unit_price'],
        properties: { text: { type: 'string' }, code: { type: 'string' }, quantity: { type: 'integer' }, unit_price: { type: 'string' } },
      },
    },
  },
} as const;

/**
 * ===================================================================
 * 11/11/2026 — OCR phiếu NCC (STOCK_RECEIPT_OCR_HANDOFF)
 * ===================================================================
 * Groq vision (cùng `AI_API_KEY`, model `AI_VISION_MODEL`). Chỉ gửi URL ảnh phiếu,
 * 11/12/2026 — kết quả đọc (mã SKU dò được, số lượng, NCC, ngày, số phiếu, mã lô) được FE ĐIỀN SẴN, nhân viên xem lại và sửa.
 * không gửi dữ liệu kho. OCR chỉ ĐỌC — không cộng tồn; số cộng tồn luôn là số nhân
 * viên đếm. Lỗi → 503, FE cho nhập tay, phiếu ghi "chưa đối chiếu".
 * ===================================================================
 */
@Injectable()
export class ReceiptOcrService {
  private readonly logger = new Logger(ReceiptOcrService.name);

  constructor(
    private readonly aiSettings: AiSettingsService,
    @InjectModel(ReceiptOcrScan.name) private readonly scanModel: Model<ReceiptOcrScanDocument>,
    @Optional() private readonly notificationsService?: NotificationsService,
    @Optional() private readonly proofPhotos?: ProofPhotosService,
    // 07/12/2026 (10.6) — tra số phiếu NCC vật tư đã nhập chưa. @Optional: spec cũ không có → không kiểm trùng.
    @Optional() @InjectModel(PackagingMovement.name) private readonly materialMovementModel?: Model<PackagingMovementDocument>,
    // 07/12/2026 (10.4) — lần thử đọc thất bại. @Optional: spec cũ không có → không ghi lần thử.
    @Optional() @InjectModel(ReceiptOcrAttempt.name) private readonly attemptModel?: Model<ReceiptOcrAttemptDocument>,
    // 11/12/2026 — dò SKU cho từng dòng phiếu. @Optional: spec cũ không có → mọi dòng match null.
    @Optional() private readonly skuMatch?: ReceiptSkuMatchService,
    // 11/12/2026 — trùng số phiếu NCC báo lúc đọc ảnh, không đợi lưu. @Optional: spec cũ không có.
    @Optional() @InjectModel(StockReceipt.name) private readonly stockReceiptModel?: Model<StockReceiptDocument>,
  ) {}

  /**
   * 07/12/2026 (10.4) — đọc phiếu; AI không đọc được (503 UNAVAILABLE chưa cấu hình / 503 FAILED lỗi) thì GHI LẠI lần thử và trả
   * `details.ocrAttemptId` để nhân viên nhập tay rồi lưu phiếu kèm mã này (khi công tắc bắt buộc đang bật).
   * 09/12/2026 — AI nói ảnh KHÔNG phải phiếu (422 NOT_A_SLIP) thì KHÔNG ghi lần thử: không lưu phiếu bằng ảnh đó được.
   * 10/12/2026 — chưa cấu hình AI (503 UNAVAILABLE) cũng KHÔNG ghi: không ai kiểm được ảnh có phải phiếu không,
   * nên chặn lưu tới khi Admin nhập API key. Chỉ lỗi tạm thời của nhà cung cấp AI (FAILED) mới cho nhập tay.
   * 11/12/2026 (AOFP-539) — FAILED trả 503 thay 502: Cloudflare thay 502 của origin bằng trang lỗi không có
   * header CORS → trình duyệt báo "blocked by CORS", FE mất cả câu báo lẫn ocrAttemptId.
   */
  async scan(photoUrls: string[], actorId: string, warehouseId?: string): Promise<ReceiptOcrScanView> {
    try {
      return await this.scanOnce(photoUrls, actorId, warehouseId);
    } catch (error: unknown) {
      const failed = error instanceof AppException && error.errorCode === E.OCR_FAILED;
      if (!failed || !this.attemptModel) throw error;
      const attempt = await this.attemptModel.create({ photo_urls: photoUrls, created_by: actorId, error_code: error.errorCode, created_at: new Date() });
      throw new AppException(error.errorCode, error.message, error.getStatus(), { ...(error.details ?? {}), ocrAttemptId: attempt._id.toString() });
    }
  }

  /**
   * 07/12/2026 (10.4) — lưu phiếu không có scan khi AI không đọc được: mã lần thử phải là của ĐÚNG người lưu,
   * còn trong 30 phút, và mọi ảnh phiếu gửi kèm phải nằm trong ảnh đã đem đi đọc.
   * VD Lan đọc ảnh X lỗi → Lan lưu với ảnh X: được. Lan đổi ảnh Y, hoặc Minh dùng mã của Lan: bị chặn.
   */
  async assertFailedAttempt(attemptId: string, actorId: string, photoUrls: string[]): Promise<void> {
    const invalid = (message: string): never => {
      throw new AppException(E.OCR_ATTEMPT_INVALID, message, HttpStatus.BAD_REQUEST, { ocrAttemptId: attemptId });
    };
    if (!this.attemptModel) return;
    if (!Types.ObjectId.isValid(attemptId)) invalid('Mã lần đọc phiếu không hợp lệ — bấm "Đọc phiếu" lại.');
    const attempt = await this.attemptModel.findById(attemptId).lean();
    if (!attempt) return invalid('Không tìm thấy lần đọc phiếu này — bấm "Đọc phiếu" lại.');
    if (attempt.error_code === E.OCR_UNAVAILABLE) invalid('Lúc đọc phiếu AI chưa được cấu hình — nhờ Admin nhập API key rồi bấm "Đọc phiếu" lại.');
    if (attempt.created_by !== actorId) invalid('Lần đọc phiếu này của người khác — bạn cần tự bấm "Đọc phiếu".');
    if (Date.now() - attempt.created_at.getTime() > RECEIPT_OCR_ATTEMPT_VALID_MS) invalid('Lần đọc phiếu đã quá 30 phút — bấm "Đọc phiếu" lại.');
    const read = new Set(attempt.photo_urls);
    if (photoUrls.some((u) => !read.has(u))) invalid('Ảnh phiếu khác ảnh đã đem đi đọc — bấm "Đọc phiếu" với ảnh này.');
  }

  /** 07/12/2026 (10.4) — công tắc "bắt buộc thử đọc AI" (Cài đặt AI). */
  async isOcrRequired(): Promise<boolean> {
    return this.aiSettings.isReceiptOcrRequired();
  }

  private async scanOnce(photoUrls: string[], actorId: string, warehouseId?: string): Promise<ReceiptOcrScanView> {
    // 11/12/2026 — ảnh đã gắn phiếu khác: báo ngay, không tốn lượt AI, không đợi nút Lưu.
    await this.checkPhotos(photoUrls);
    const provider = await this.aiSettings.getProvider();
    if (!provider) {
      throw new AppException(E.OCR_UNAVAILABLE, 'Chưa cấu hình AI đọc phiếu — nhờ Admin nhập API key ở Cài đặt đóng gói & AI rồi đọc lại.', HttpStatus.SERVICE_UNAVAILABLE);
    }
    const model = (await this.aiSettings.getVisionModel()) || provider.model;
    // 11/12/2026 — đọc RIÊNG từng ảnh (tuần tự, tối đa 3 ảnh) rồi ghép; ảnh là các tờ phiếu khác nhau → 422 MIXED_SLIPS.
    const pages: ParsedOcrResult[] = [];
    for (const url of photoUrls) {
      let raw: unknown;
      try {
        raw = await this.callProvider(provider, model, [url]);
      } catch (error: unknown) {
        this.logger.warn(`AI "${provider.name}/${model}" lỗi khi đọc phiếu: ${describeAiError(error)}`);
        throw new AppException(E.OCR_FAILED, 'Không đọc được phiếu lúc này — hãy nhập số tay, phiếu sẽ ghi "chưa đối chiếu".', HttpStatus.SERVICE_UNAVAILABLE);
      }
      const page = parseOcrResult(raw);
      if (!page) {
        this.logger.warn(`AI "${provider.name}/${model}" trả kết quả đọc phiếu sai định dạng.`);
        throw new AppException(E.OCR_FAILED, 'Không đọc được phiếu lúc này — hãy nhập số tay, phiếu sẽ ghi "chưa đối chiếu".', HttpStatus.SERVICE_UNAVAILABLE);
      }
      pages.push(page);
    }
    const merged = mergeSlipPages(pages);
    if (!merged.ok) {
      const labels = { supplier: 'nhà cung cấp', document_no: 'số phiếu', document_date: 'ngày', lot_code: 'mã lô' } as const;
      const what = merged.conflict.map((c) => `${labels[c.field]} (${c.values.join(' / ')})`).join(', ');
      throw new AppException(
        E.MIXED_SLIPS,
        `Các ảnh là nhiều phiếu khác nhau — khác ${what}. Nhập từng phiếu riêng: mỗi lần chỉ chụp các trang của 1 tờ phiếu.`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        { conflicts: merged.conflict },
      );
    }
    const parsed = merged.merged;
    // 09/12/2026 — AI phân loại: false → không phải phiếu (chặn). true → là phiếu, đọc thiếu / 0 dòng vẫn cho nhân viên nhập tay.
    // AI không trả trường này (model cũ, chế độ json_object) → giữ luật cũ R1 (AOFP-311): 0 dòng, hoặc không có cả NCC lẫn ngày.
    const notASlip =
      parsed.is_delivery_slip === null ? parsed.lines.length === 0 || (!parsed.supplier && !parsed.document_date) : !parsed.is_delivery_slip;
    if (notASlip) {
      throw new AppException(E.NOT_A_SLIP, 'Ảnh không giống phiếu giao hàng — chụp lại rõ cả phiếu.', HttpStatus.UNPROCESSABLE_ENTITY, {
        lines: parsed.lines.length,
        isDeliverySlip: parsed.is_delivery_slip,
        supplier: parsed.supplier !== null,
        documentDate: parsed.document_date !== null,
      });
    }
    await this.assertStockDocumentUnused(parsed.supplier, parsed.document_no);
    const doc = await this.scanModel.create({
      photo_urls: photoUrls,
      ai_model: `${provider.name}/${model}`,
      supplier: parsed.supplier,
      document_date: parsed.document_date,
      document_no: parsed.document_no,
      lot_code: parsed.lot_code,
      lines: parsed.lines,
      created_by: actorId,
      created_at: new Date(),
    });
    const matches = this.skuMatch ? await this.skuMatch.matchLines(parsed.lines, warehouseId) : [];
    return {
      scanId: doc._id.toString(),
      model: doc.ai_model,
      supplier: doc.supplier,
      documentDate: doc.document_date,
      documentNo: doc.document_no ?? null,
      lotCode: parsed.lot_code,
      lines: parsed.lines.map((l, index) => ({ index, text: l.text, code: l.code, quantity: l.quantity, unit: l.unit, unitPriceVnd: l.unit_price_vnd ?? null, match: matches[index] ?? null })),
    };
  }

  /**
   * Lấy số trên phiếu từ scan (không tin số client gửi), đối chiếu từng dòng.
   * Ảnh đã OCR phải nằm trong ảnh minh chứng của phiếu — không mượn kết quả đọc của phiếu khác.
   */
  async resolveChecks(scanId: string | undefined, photoUrls: string[], inputs: OcrCheckInput[], options: OcrCheckOptions = {}): Promise<ResolvedOcrChecks> {
    let scan: { _id: Types.ObjectId; photo_urls: string[]; ai_model: string; supplier: string | null; document_date: string | null; document_no?: string | null; lines: ReceiptOcrLine[]; created_at: Date } | null = null;
    if (scanId) {
      scan = Types.ObjectId.isValid(scanId) ? await this.scanModel.findById(new Types.ObjectId(scanId)).lean() : null;
      if (!scan) {
        throw new AppException(E.OCR_SCAN_INVALID, 'Kết quả đọc phiếu không còn (quá 7 ngày hoặc sai mã) — hãy đọc lại phiếu.', HttpStatus.BAD_REQUEST, { scanId });
      }
      const missing = scan.photo_urls.filter((u) => !photoUrls.includes(u));
      if (missing.length > 0) {
        throw new AppException(E.OCR_SCAN_INVALID, 'Ảnh đã đọc không nằm trong ảnh phiếu gửi kèm.', HttpStatus.BAD_REQUEST, { scanId, missingPhotoUrls: missing });
      }
    }
    const result = checkAgainstScan(scan?.lines ?? null, inputs, options);
    if (!result.ok) {
      const p = result.problem;
      if (p.kind === 'count_mismatch') {
        throw new AppException(
          E.COUNT_MISMATCH,
          `Dòng ${String(p.lineIndex + 1)} (${p.label}): phiếu ghi ${String(p.ocrQuantity)}, đếm được ${String(p.quantity)} — số đếm phải khớp phiếu. Đếm lại; NCC giao sai thì bấm "Từ chối lô"; AI đọc sai số thì bấm "AI đọc sai".`,
          HttpStatus.CONFLICT,
          { index: p.lineIndex, label: p.label, ocrQuantity: p.ocrQuantity, quantity: p.quantity },
        );
      }
      if (p.kind === 'count_mismatch_lines') {
        const parts = [
          p.extraOcrLines.length > 0 ? `phiếu có dòng ${p.extraOcrLines.map((i) => String(i + 1)).join(', ')} chưa có hàng đếm` : null,
          p.unlinkedLines.length > 0 ? `dòng nhập ${p.unlinkedLines.map((i) => String(i + 1)).join(', ')} không có trên phiếu` : null,
        ].filter(Boolean);
        throw new AppException(
          E.COUNT_MISMATCH,
          `Hàng giao không khớp phiếu (${parts.join('; ')}). NCC giao sai thì bấm "Từ chối lô"; AI đọc sai dòng thì bấm "AI đọc sai".`,
          HttpStatus.CONFLICT,
          { extraOcrLines: p.extraOcrLines, unlinkedLines: p.unlinkedLines },
        );
      }
      if (p.kind === 'partial_reason_required') {
        const parts = [
          p.extraOcrLines.length > 0 ? `phiếu có dòng ${p.extraOcrLines.map((i) => String(i + 1)).join(', ')} chưa gắn` : null,
          p.unlinkedLines.length > 0 ? `dòng nhập ${p.unlinkedLines.map((i) => String(i + 1)).join(', ')} không có trên phiếu` : null,
        ].filter(Boolean);
        throw new AppException(E.PARTIAL_REASON_REQUIRED, `Phiếu chỉ khớp một phần (${parts.join('; ')}) — chọn lý do (partial_reason_code).`, HttpStatus.BAD_REQUEST, { ...p });
      }
      const line = String(p.lineIndex + 1);
      if (p.kind === 'reason_required') {
        throw new AppException(
          E.MISMATCH_REASON_REQUIRED,
          `Dòng ${line} (${p.label}): phiếu ghi ${String(p.ocrQuantity)}, nhập ${String(p.quantity)} — chọn lý do lệch (mismatch_reason_code).`,
          HttpStatus.BAD_REQUEST,
          { index: p.lineIndex, ocrQuantity: p.ocrQuantity, quantity: p.quantity },
        );
      }
      const message =
        p.kind === 'no_scan'
          ? `Dòng ${line}: có ocr_line_index nhưng thiếu ocr_scan_id.`
          : p.kind === 'out_of_range'
            ? `Dòng ${line}: phiếu không có dòng số ${String(p.ocrLineIndex + 1)}.`
            : `Dòng ${line}: dòng phiếu số ${String(p.ocrLineIndex + 1)} đã gắn với dòng của mã khác — chỉ các dòng cùng mã (chia ra nhiều ô) mới gắn chung 1 dòng phiếu.`;
      throw new AppException(E.OCR_LINE_INVALID, message, HttpStatus.BAD_REQUEST, { ...p });
    }
    return {
      scanId: scan?._id ?? null,
      snapshot: scan ? { ai_model: scan.ai_model, read_at: scan.created_at, supplier: scan.supplier, document_date: scan.document_date, document_no: scan.document_no ?? null, lines: scan.lines } : null,
      checks: result.checks,
      status: result.status,
      extraOcrLines: result.extraOcrLines,
      partialReason: result.status === 'partial' ? (options.aiMisread === true ? AI_MISREAD_REASON : (options.partialReason?.trim() ?? null)) : null,
    };
  }

  /** 09/12/2026 — huỷ phiếu nhập: trả ảnh phiếu về trạng thái chưa dùng để nhân viên lập lại phiếu bằng chính ảnh đó. */
  async releasePhotos(usage: { kind: 'stock_receipt' | 'material_intake'; ref: string }, session?: ClientSession): Promise<void> {
    await this.proofPhotos?.releaseReceiptPhotos(usage, session);
  }

  /** (AOFP-311) Ảnh phiếu đã dùng cho lần nhập khác → 409; ảnh nghi chụp lại → `suspect`. */
  async checkPhotos(photoUrls: string[]): Promise<ReceiptPhotoCheck> {
    return this.proofPhotos ? this.proofPhotos.checkReceiptPhotos(photoUrls) : { suspect: false, similarTo: [] };
  }

  /**
   * 11/12/2026 — cùng NCC + cùng số phiếu đã nhập (phiếu chưa huỷ) → 409 lúc đọc ảnh.
   * Số AI ghép bằng dấu phẩy thì chỉ lấy số đầu (một lần đọc = một tờ).
   */
  private async assertStockDocumentUnused(supplier: string | null, documentNo: string | null): Promise<void> {
    const no = firstDocumentNo(documentNo);
    const key = supplierDocumentKey(supplier, no);
    if (!key || !this.stockReceiptModel) return;
    const existing = await this.stockReceiptModel.findOne({ supplier_document_key: key }).select('receipt_code received_at').lean();
    if (!existing) return;
    const at = new Date(existing.received_at).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
    throw new AppException(
      WAREHOUSE_ERROR_CODES.RECEIPT_DOCUMENT_REUSED,
      `Ảnh này là phiếu ${no ?? ''}${supplier ? ` của ${supplier}` : ''}, đã nhập ở phiếu ${existing.receipt_code} ngày ${at} — mỗi tờ phiếu chỉ nhập 1 lần.`,
      HttpStatus.CONFLICT,
      { documentNo: no, supplier, existingReceiptCode: existing.receipt_code, existingReceivedAt: existing.received_at, fromPhoto: true },
    );
  }

  /** Gắn ảnh vào phiếu vừa lưu (trong transaction của phiếu nếu có). Trùng với phiếu khác → 409. */
  async markPhotosUsed(photoUrls: string[], usage: { kind: 'stock_receipt' | 'material_intake'; ref: string }, session?: ClientSession): Promise<void> {
    await this.proofPhotos?.markReceiptPhotosUsed(photoUrls, usage, session);
  }

  /** Nhập vật tư từ NCC (1 mã = 1 dòng phiếu): bắt ảnh, kiểm ảnh dùng lại, đối chiếu, trả field ghi sổ + dòng lệch (nếu có). */
  async prepareMaterialIntake(
    code: string,
    quantity: number,
    ev: SupplierReceiptEvidenceDto,
  ): Promise<{ fields: MaterialIntakeFields; mismatch: ReceiptOcrCheck | null }> {
    const photos = requireMaterialPhotos(ev.document_photo_urls);
    const ocr = await this.resolveChecks(ev.ocr_scan_id, photos, [
      { lineIndex: 0, label: code, quantity, ocrLineIndex: ev.ocr_line_index, mismatchReason: reasonText(MISMATCH_REASONS, ev.mismatch_reason_code, ev.mismatch_reason_note) ?? undefined },
    ]);
    const base = materialIntakeFields(photos, ev.supplier, ocr, false, ev.supplier_document_no);
    await this.assertMaterialDocumentUnused(base, code);
    // 07/12/2026 — phiếu NCC nhiều dòng, vật tư nhập TỪNG mã: ảnh của cùng phiếu (cùng NCC + số) đã dùng cho mã KHÁC
    // thì dùng lại được, không bị chặn "ảnh đã dùng". VD PX-0456 có thùng M + thùng L: nhập M rồi nhập L với cùng ảnh → được.
    const shared = new Set(await this.sameSlipPhotos(base, code, photos));
    const photoCheck = await this.checkPhotos(photos.filter((u) => !shared.has(u)));
    const fields = { ...base, photo_suspect: photoCheck.suspect };
    return { fields, mismatch: ocr.status === 'mismatch' ? (ocr.checks[0] ?? null) : null };
  }

  /**
   * 07/12/2026 (10.6, sửa 07/12 chiều) — số phiếu NCC vật tư (gõ tay, không bắt buộc): cùng NCC + cùng số + CÙNG MÃ vật tư
   * đã nhập → 409. Cùng phiếu nhưng mã khác (phiếu nhiều dòng, nhập từng mã) thì cho.
   * Chỉ so trong các lần nhập vật tư (không chung với phiếu nhập hàng bán); không kiểm số AI đọc.
   * VD phiếu PX-0456 của Bao Bì SG có thùng M + thùng L: nhập M, nhập L → được; nhập M lần 2 → "Phiếu này đã nhập ngày …".
   * shortcut: không có unique index — 2 lần lưu cùng phiếu trong cùng tích tắc có thể cùng qua (giống kiểm ảnh).
   */
  private async assertMaterialDocumentUnused(fields: MaterialIntakeFields, code: string): Promise<void> {
    if (!fields.supplier_document_key || !this.materialMovementModel) return;
    const existing = await this.materialMovementModel
      .findOne({ type: 'purchase', supplier_document_key: fields.supplier_document_key, material_code: code })
      .select('material_code created_at')
      .lean();
    if (!existing) return;
    const at = new Date(existing.created_at).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
    throw new AppException(
      E.MATERIAL_DOCUMENT_REUSED,
      `Phiếu ${fields.supplier_document_no ?? ''}${fields.supplier ? ` của ${fields.supplier}` : ''} đã nhập ${existing.material_code} ngày ${at} — mỗi mã trên 1 phiếu chỉ nhập 1 lần.`,
      HttpStatus.CONFLICT,
      { documentNo: fields.supplier_document_no, supplier: fields.supplier, existingMaterialCode: existing.material_code, existingAt: existing.created_at },
    );
  }

  /** Ảnh (trong `photos`) đã dùng cho lần nhập vật tư MÃ KHÁC của cùng phiếu (cùng NCC + số phiếu). */
  private async sameSlipPhotos(fields: MaterialIntakeFields, code: string, photos: string[]): Promise<string[]> {
    if (!fields.supplier_document_key || !this.materialMovementModel || photos.length === 0) return [];
    const rows = await this.materialMovementModel
      .find({ type: 'purchase', supplier_document_key: fields.supplier_document_key, material_code: { $ne: code }, document_photo_urls: { $in: photos } })
      .select('document_photo_urls')
      .lean();
    const used = new Set(rows.flatMap((r) => r.document_photo_urls));
    return photos.filter((u) => used.has(u));
  }

  /**
   * Gọi SAU khi ghi sổ vật tư: gắn ảnh vào lần nhập và báo nếu ảnh nghi trùng. Sổ đã ghi nên lỗi chỉ log.
   * shortcut: kiểm (prepareMaterialIntake) và gắn tách nhau, 2 lần nhập cùng ảnh trong cùng tích tắc có thể cùng qua;
   * muốn kín thì truyền session của transaction ghi sổ vào markPhotosUsed như phiếu nhập kho.
   */
  async afterMaterialIntake(code: string, fields: MaterialIntakeFields): Promise<void> {
    try {
      // ảnh đã gắn cho mã khác của cùng phiếu thì giữ nguyên lần gắn cũ, chỉ gắn ảnh mới
      const shared = new Set(await this.sameSlipPhotos(fields, code, fields.document_photo_urls));
      await this.markPhotosUsed(fields.document_photo_urls.filter((u) => !shared.has(u)), { kind: 'material_intake', ref: code });
    } catch (error: unknown) {
      this.logger.warn(`Ảnh phiếu nhập vật tư ${code} trùng lần nhập khác (lưu cùng lúc): ${error instanceof Error ? error.message : String(error)}`);
    }
    if (fields.photo_suspect) await this.notifyPhotoSuspect(`nhập vật tư ${code}`, 'packaging_material', code);
  }

  /** Báo Store Owner + Admin: ảnh phiếu rất giống ảnh đã dùng (pHash gần). */
  async notifyPhotoSuspect(what: string, entityType: string, entityId: string): Promise<void> {
    await this.notifyMismatch({
      title: `Ảnh phiếu ${what} nghi dùng lại`,
      message: `Ảnh phiếu của ${what} rất giống ảnh đã dùng cho lần nhập trước — kiểm tra lại phiếu gốc.`,
      entityType,
      entityId,
    });
  }

  async notifyMaterialMismatch(code: string, check: ReceiptOcrCheck): Promise<void> {
    await this.notifyMismatch({
      title: `Nhập vật tư ${code} lệch số với phiếu NCC`,
      message: `${code}: phiếu ghi ${String(check.ocr_quantity)}, nhập ${String(check.quantity)} (${check.mismatch_reason ?? ''}).`,
      entityType: 'packaging_material',
      entityId: code,
    });
  }

  /** Gọi SAU khi ghi xong — lỗi thông báo chỉ log, không làm hỏng phiếu đã lưu. */
  async notifyMismatch(input: { title: string; message: string; entityType: string; entityId: string }): Promise<void> {
    if (!this.notificationsService) return;
    for (const role of [UserRole.STORE_OWNER, UserRole.ADMIN]) {
      try {
        await this.notificationsService.notify({
          recipientRole: role,
          type: NotificationType.STOCK_RECEIPT_MISMATCH,
          severity: 'warning',
          title: input.title,
          message: input.message,
          relatedEntityType: input.entityType,
          relatedEntityId: input.entityId,
        });
      } catch (error: unknown) {
        this.logger.warn(`Không gửi được thông báo lệch phiếu: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  private async callProvider(provider: AiProviderConfig, model: string, photoUrls: string[]): Promise<unknown> {
    // AOFP-765 — max_tokens Admin đặt cho việc đọc phiếu; Groq vẫn kẹp dưới trần OTPM.
    // AOFP-791 — temperature cũng theo số Admin đặt (mặc định 0).
    const { maxTokens: configured, temperature } = await this.aiSettings.getTaskParams('receipt_ocr');
    const initialMaxTokens = isGroqProvider(provider)
      ? Math.min(configured ?? GROQ_VISION_MAX_TOKENS, GROQ_VISION_MAX_TOKENS)
      : (configured ?? undefined);
    const messages = [
      { role: 'system', content: SYSTEM_PROMPT },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Đọc phiếu trong ảnh và trả JSON theo khuôn đã nêu.' },
          ...photoUrls.map((url) => ({ type: 'image_url', image_url: { url } })),
        ],
      },
    ];
    const postOnce = async (responseFormat: object, maxTokens: number | undefined): Promise<unknown> => {
      const response = await axios.post<unknown>(
        `${provider.baseUrl}/chat/completions`,
        {
          model,
          temperature,
          ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
          messages,
          response_format: responseFormat,
        },
        { headers: { Authorization: `Bearer ${provider.apiKey}` }, timeout: Math.max(provider.timeoutMs, MIN_VISION_TIMEOUT_MS) },
      );
      return extractJsonContent(response.data);
    };
    const post = async (responseFormat: object): Promise<unknown> => {
      try {
        return await postOnce(responseFormat, initialMaxTokens);
      } catch (error: unknown) {
        const cap = initialMaxTokens === undefined ? parseMaxTokensCap(error) : null;
        if (cap !== null) {
          this.logger.warn(`AI "${provider.name}/${model}" chặn trần OTPM, hạ max_tokens=${String(cap)} và thử lại: ${describeAiError(error)}`);
          return postOnce(responseFormat, cap);
        }
        const waitMs = rateLimitRetryDelayMs(error);
        if (waitMs !== null) {
          this.logger.warn(`AI "${provider.name}/${model}" chạm giới hạn tốc độ, chờ ${String(waitMs)}ms thử lại: ${describeAiError(error)}`);
          await this.sleep(waitMs);
          return postOnce(responseFormat, initialMaxTokens);
        }
        throw error;
      }
    };
    try {
      return await post({ type: 'json_schema', json_schema: { name: 'stock_receipt_ocr', strict: true, schema: RESPONSE_SCHEMA } });
    } catch (error: unknown) {
      // Model không hỗ trợ json_schema → thử json_object (prompt đã nói "JSON").
      if (axios.isAxiosError(error) && error.response?.status === 400) return post({ type: 'json_object' });
      throw error;
    }
  }

  protected async sleep(ms: number): Promise<void> {
    await new Promise<void>((resolve) => setTimeout(resolve, ms));
  }
}

function isGroqProvider(provider: AiProviderConfig): boolean {
  return provider.name === 'groq' || provider.baseUrl.toLowerCase().includes('groq.com');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function headerValue(headers: unknown, name: string): string | null {
  if (!isRecord(headers)) return null;
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target && (typeof v === 'string' || typeof v === 'number')) {
      const trimmed = String(v).trim();
      return trimmed.length > 0 ? trimmed : null;
    }
  }
  return null;
}

/** Đổi chuỗi thời gian kiểu header rate-limit ("4", "3.5", "850ms", "15.6s", "1m2s") ra mili-giây. */
function parseDurationHeaderMs(raw: string | null): number | null {
  if (!raw) return null;
  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    const sec = Number(raw);
    return Number.isFinite(sec) ? sec * 1000 : null;
  }
  const msOnly = /^(\d+(?:\.\d+)?)ms$/i.exec(raw);
  if (msOnly) return Number(msOnly[1]);
  const minSec = /^(?:(\d+)m)?(\d+(?:\.\d+)?)s$/i.exec(raw);
  if (minSec) return Number(minSec[1] ?? '0') * 60_000 + Number(minSec[2]) * 1000;
  return null;
}

function extractProviderErrorMessage(data: unknown): string | null {
  if (!isRecord(data)) return null;
  const nested = isRecord(data.error) ? data.error : null;
  const msg = nested?.message ?? data.message;
  return typeof msg === 'string' && msg.trim().length > 0 ? msg.replace(/\s+/g, ' ').trim() : null;
}

/** Provider custom có trần OTPM thấp và báo "Limit N ... reduce max_tokens" → hạ max_tokens dưới trần N. */
function parseMaxTokensCap(error: unknown): number | null {
  if (!axios.isAxiosError(error) || error.response?.status !== 429) return null;
  const msg = extractProviderErrorMessage(error.response.data);
  if (!msg || !/reduce max_tokens|OTPM/i.test(msg)) return null;
  const match = /Limit\s+(\d+)/i.exec(msg);
  if (!match) return GROQ_VISION_MAX_TOKENS;
  const limit = Number(match[1]);
  return Number.isFinite(limit) && limit >= 300 ? Math.min(GROQ_VISION_MAX_TOKENS, limit - 50) : null;
}

/** Chạm trần TPM/OTPM theo phút (có retry-after ngắn ≤ 10s, không phải lỗi hết quota ngày hay x-should-retry=false) → chờ rồi thử lại 1 lần. */
function rateLimitRetryDelayMs(error: unknown): number | null {
  if (!axios.isAxiosError(error) || error.response?.status !== 429) return null;
  const headers: unknown = error.response.headers;
  if (headerValue(headers, 'x-should-retry') === 'false') return null;
  const rawWait = headerValue(headers, 'retry-after') ?? headerValue(headers, 'x-ratelimit-reset-tokens');
  const waitMs = parseDurationHeaderMs(rawWait);
  if (waitMs === null || waitMs <= 0 || waitMs > MAX_RATE_LIMIT_RETRY_MS) return null;
  return Math.min(MAX_RATE_LIMIT_RETRY_MS, Math.ceil(waitMs) + 150);
}

function firstDocumentNo(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const first = raw
    .split(/[,;]/)
    .map((part) => part.trim())
    .find((part) => part.length >= 3);
  return first ?? null;
}

/** Mô tả lỗi AI 1 dòng cho log server (kèm code/type/message của provider và retry header), tuyệt đối không log header Authorization. */
export function describeAiError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (status === undefined) {
      return error.code ? `${error.code} — ${error.message}` : error.message;
    }
    const data: unknown = error.response?.data;
    const nested = isRecord(data) && isRecord(data.error) ? data.error : isRecord(data) ? data : null;
    const meta: string[] = [];
    const code = nested?.code;
    const type = nested?.type;
    if (typeof code === 'string' || typeof code === 'number') meta.push(`code=${String(code)}`);
    if (typeof type === 'string') meta.push(`type=${type}`);
    const retry = headerValue(error.response?.headers, 'retry-after') ?? headerValue(error.response?.headers, 'x-ratelimit-reset-tokens');
    if (retry) meta.push(`retry=${retry}`);
    const providerMsg = extractProviderErrorMessage(data);
    const detail = providerMsg ? providerMsg.slice(0, 300) : error.message;
    const suffix = meta.length > 0 ? ` (${meta.join(', ')})` : '';
    return `HTTP ${String(status)}${suffix} — ${detail}`;
  }
  return error instanceof Error ? error.message : String(error);
}
