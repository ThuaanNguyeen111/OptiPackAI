import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import axios, { type AxiosResponse } from 'axios';
import { createHash, randomBytes } from 'crypto';
import type { ClientSession, Model } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { RECEIPT_OCR_ERROR_CODES } from '../receipt-ocr/receipt-ocr.errors';
import { PROOF_PHOTO_ERROR_CODES as E } from './proof-photos.errors';
import { ReceiptPhoto, type ReceiptPhotoDocument, type ReceiptPhotoUsage } from './schemas/receipt-photo.schema';
import { ProofPhotoUpload, type ProofPhotoUploadDocument } from './schemas/proof-photo-upload.schema';
import {
  MAX_PROOF_PHOTO_BYTES,
  MAX_PROOF_PHOTOS,
  PHASH_SUSPECT_DISTANCE,
  PROOF_PHOTO_FOLDER,
  PROOF_PHOTO_TRANSFORMATION,
  RECEIPT_PHOTO_FOLDER,
  type PhotoFolder,
  cloudinaryUploadForm,
  isOwnProofPhotoUrl,
  isPdf,
  phashDistance,
  proofPhotoFormat,
  publicIdFromUrl,
  readCloudinaryConfig,
  signCloudinaryParams,
} from './proof-photo.util';

export interface ProofPhotoFile {
  buffer: Buffer;
  size: number;
}

export interface UploadedProofPhoto {
  url: string;
  publicId: string;
  width: number | null;
  height: number | null;
  bytes: number | null;
}

interface CloudinaryUploadResponse {
  secure_url?: unknown;
  public_id?: unknown;
  width?: unknown;
  height?: unknown;
  bytes?: unknown;
  phash?: unknown;
}

/** Ảnh phiếu nghi chụp lại một phiếu đã dùng (pHash gần), không chặn. */
export interface ReceiptPhotoCheck {
  suspect: boolean;
  similarTo: { url: string; usedBy: ReceiptPhotoUsage; distance: number }[];
}

/** shortcut: so pHash với N ảnh đã dùng gần nhất trong RAM; kho lớn hơn thì cần chỉ mục BK-tree / LSH. */
const PHASH_SCAN_LIMIT = 2000;

/** Bình thường 2–5 giây, thỉnh thoảng Cloudinary treo: chờ ngắn rồi gửi lại 1 lần. Tổng phải dưới 60 giây FE chờ. */
const UPLOAD_TIMEOUTS_MS = [12_000, 30_000] as const;
const LIST_TIMEOUT_MS = 15_000;
export const RECENT_PHOTOS_PAGE = 24;

/** 05/12/2026 — ảnh phiếu tải lên mà quá số ngày này vẫn chưa gắn phiếu nào → ảnh rác, xoá khỏi Cloudinary. */
export const UNUSED_RECEIPT_PHOTO_DAYS = 7;
/** Mỗi lượt dọn tối đa N ảnh (lượt sau dọn tiếp) — tránh gọi Cloudinary dồn dập. */
export const RECEIPT_PHOTO_CLEANUP_BATCH = 200;
const DESTROY_TIMEOUT_MS = 15_000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ReceiptPhotoCleanupResult {
  checked: number;
  deleted: number;
  skippedReferenced: number;
  failed: number;
}

export interface StoredPhoto {
  url: string;
  createdAt: string | null;
  width: number | null;
  height: number | null;
}

interface CloudinarySearchResponse {
  resources?: { secure_url?: unknown; created_at?: unknown; width?: unknown; height?: unknown }[];
  next_cursor?: unknown;
}

/** 10/11/2026 — Gửi ảnh bằng chứng lên Cloudinary (BE_MOBILE_CHECKLIST mục 4). */
@Injectable()
export class ProofPhotosService {
  private readonly logger = new Logger(ProofPhotosService.name);

  constructor(
    @Optional() @InjectModel(ReceiptPhoto.name) private readonly receiptPhotoModel?: Model<ReceiptPhotoDocument>,
    // 06/12/2026 — ảnh minh chứng (optipack/proof) đã tải, để dọn ảnh rác.
    @Optional() @InjectModel(ProofPhotoUpload.name) private readonly proofUploadModel?: Model<ProofPhotoUploadDocument>,
  ) {}

  async upload(files: ProofPhotoFile[], folder: PhotoFolder = PROOF_PHOTO_FOLDER): Promise<UploadedProofPhoto[]> {
    const config = readCloudinaryConfig(process.env);
    if (!config) {
      throw new AppException(
        E.NOT_CONFIGURED,
        'Chưa cấu hình nơi lưu ảnh (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET trong be/.env).',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    if (files.length === 0) throw new AppException(E.NO_FILE, 'Chọn ít nhất 1 ảnh (field "files").');
    if (files.length > MAX_PROOF_PHOTOS) {
      throw new AppException(E.TOO_MANY, `Tối đa ${String(MAX_PROOF_PHOTOS)} ảnh mỗi lần.`, HttpStatus.BAD_REQUEST, { max: MAX_PROOF_PHOTOS });
    }
    const prepared = files.map((file, index) => {
      if (file.size === 0 || file.size > MAX_PROOF_PHOTO_BYTES) {
        throw new AppException(E.TOO_LARGE, 'Mỗi ảnh tối đa 10 MB.', HttpStatus.BAD_REQUEST, { index, maxBytes: MAX_PROOF_PHOTO_BYTES });
      }
      // Phiếu NCC nhận cả PDF (hoá đơn điện tử, phiếu qua email): Cloudinary đổi trang đầu sang JPG như ảnh.
      const pdfAllowed = folder === RECEIPT_PHOTO_FOLDER;
      const format = proofPhotoFormat(file.buffer) ?? (pdfAllowed && isPdf(file.buffer) ? 'pdf' : null);
      if (!format) {
        const message = pdfAllowed ? 'Chỉ nhận ảnh JPG, PNG, WebP, HEIC hoặc file PDF.' : 'Chỉ nhận ảnh JPG, PNG, WebP hoặc HEIC.';
        throw new AppException(E.INVALID_TYPE, message, HttpStatus.BAD_REQUEST, { index });
      }
      return { file, format };
    });

    return Promise.all(
      prepared.map(async ({ file, format }) => {
        const params: Record<string, string> = {
          folder,
          format: 'jpg',
          // Tự đặt tên để lần gửi lại ghi đè, không để lại ảnh thừa trên Cloudinary.
          public_id: randomBytes(10).toString('hex'),
          timestamp: String(Math.floor(Date.now() / 1000)),
          transformation: PROOF_PHOTO_TRANSFORMATION,
          ...(folder === RECEIPT_PHOTO_FOLDER ? { phash: 'true' } : {}),
        };
        // shortcut: PDF chỉ lấy trang đầu (mặc định Cloudinary); phiếu nhiều trang thì tải thêm ảnh trang sau.
        const body = cloudinaryUploadForm(params, config, file.buffer, format === 'pdf' ? 'application/pdf' : `image/${format}`);
        try {
          const send = (timeout: number): Promise<AxiosResponse<CloudinaryUploadResponse>> =>
            axios.post<CloudinaryUploadResponse>(
              `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/image/upload`,
              body,
              { timeout, maxBodyLength: Infinity },
            );
          const res = await send(UPLOAD_TIMEOUTS_MS[0]).catch((error: unknown) => {
            // Cloudinary đã trả lời (ảnh hỏng, sai khoá…) thì gửi lại cũng vậy.
            if (axios.isAxiosError(error) && error.response) throw error;
            this.logger.warn(`Gửi ảnh lên Cloudinary chưa được, thử lại: ${error instanceof Error ? error.message : String(error)}`);
            return send(UPLOAD_TIMEOUTS_MS[1]);
          });
          const { secure_url: url, public_id: publicId, width, height, bytes, phash } = res.data;
          if (typeof url !== 'string' || typeof publicId !== 'string') throw new Error('Cloudinary không trả secure_url');
          if (folder === RECEIPT_PHOTO_FOLDER) {
            await this.recordReceiptPhoto(url, createHash('md5').update(file.buffer).digest('hex'), typeof phash === 'string' ? phash : null, publicId);
          } else {
            await this.recordProofUpload(url, publicId);
          }
          return {
            url,
            publicId,
            width: typeof width === 'number' ? width : null,
            height: typeof height === 'number' ? height : null,
            bytes: typeof bytes === 'number' ? bytes : null,
          };
        } catch (error: unknown) {
          // Không log body/secret — chỉ mã HTTP và thông điệp lỗi của Cloudinary.
          const status = axios.isAxiosError(error) ? error.response?.status : undefined;
          const detail = axios.isAxiosError(error) ? (error.response?.data as { error?: { message?: string } } | undefined)?.error?.message : undefined;
          this.logger.warn(`Gửi ảnh lên Cloudinary thất bại: ${String(status ?? '')} ${detail ?? (error instanceof Error ? error.message : String(error))}`);
          // 503, không 502: Cloudflare thay trang 502 nên trình duyệt báo lỗi CORS (AOFP-539).
          throw new AppException(E.UPLOAD_FAILED, 'Không gửi được ảnh lên nơi lưu trữ, thử lại sau.', HttpStatus.SERVICE_UNAVAILABLE);
        }
      }),
    );
  }

  /** Lỗi ghi dấu vân tay không làm hỏng lần tải (ảnh vẫn dùng được, chỉ mất khả năng bắt trùng file). */
  private async recordReceiptPhoto(url: string, md5: string, phash: string | null, publicId: string): Promise<void> {
    if (!this.receiptPhotoModel) return;
    try {
      await this.receiptPhotoModel.updateOne(
        { url },
        { $setOnInsert: { url, md5, phash, public_id: publicId, used_by: null, created_at: new Date() } },
        { upsert: true },
      );
    } catch (error: unknown) {
      this.logger.warn(`Không ghi được dấu vân tay ảnh phiếu: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** 06/12/2026 — ghi ảnh minh chứng vừa tải (để dọn nếu không dùng). Lỗi chỉ log, ảnh vẫn dùng được. */
  private async recordProofUpload(url: string, publicId: string): Promise<void> {
    if (!this.proofUploadModel) return;
    try {
      await this.proofUploadModel.updateOne({ url }, { $setOnInsert: { url, public_id: publicId, created_at: new Date() } }, { upsert: true });
    } catch (error: unknown) {
      this.logger.warn(`Không ghi được ảnh minh chứng vừa tải: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * (AOFP-311) Kiểm ảnh phiếu TRƯỚC khi lưu phiếu: cùng URL hoặc cùng file (md5) với ảnh đã dùng → 409
   * WH_RECEIPT_PHOTO_REUSED. pHash cách ≤ PHASH_SUSPECT_DISTANCE bit với ảnh đã dùng → `suspect`, không chặn.
   */
  async checkReceiptPhotos(urls: string[]): Promise<ReceiptPhotoCheck> {
    const none: ReceiptPhotoCheck = { suspect: false, similarTo: [] };
    if (!this.receiptPhotoModel || urls.length === 0) return none;
    const mine = await this.receiptPhotoModel.find({ url: { $in: urls } }).select({ url: 1, md5: 1, phash: 1, used_by: 1 }).lean();
    const md5s = mine.flatMap((p) => (p.md5 ? [p.md5] : []));
    const reused =
      mine.find((p) => p.used_by) ??
      (md5s.length > 0
        ? await this.receiptPhotoModel.findOne({ md5: { $in: md5s }, used_by: { $ne: null } }).select({ url: 1, used_by: 1 }).lean()
        : null);
    if (reused?.used_by) throw this.reusedError(reused.url, reused.used_by);

    const phashes = mine.flatMap((p) => (p.phash ? [p.phash] : []));
    if (phashes.length === 0) return none;
    const used = await this.receiptPhotoModel
      .find({ phash: { $type: 'string' }, used_by: { $ne: null } })
      .sort({ 'used_by.at': -1 })
      .limit(PHASH_SCAN_LIMIT)
      .select({ url: 1, phash: 1, used_by: 1 })
      .lean();
    const similarTo = used.flatMap((u) => {
      const usedBy = u.used_by;
      if (!u.phash || !usedBy) return [];
      const distances = phashes.map((h) => phashDistance(h, u.phash ?? '')).filter((d): d is number => d !== null);
      if (distances.length === 0) return [];
      const distance = Math.min(...distances);
      return distance <= PHASH_SUSPECT_DISTANCE ? [{ url: u.url, usedBy, distance }] : [];
    });
    return { suspect: similarTo.length > 0, similarTo };
  }

  /**
   * Gắn ảnh vào phiếu vừa lưu. Có điều kiện `used_by: null` nên 2 phiếu lưu cùng lúc chỉ 1 phiếu thắng
   * (phiếu kia: E11000 trên `url` → 409). Ảnh không có bản ghi (tải trước AOFP-311) được tạo bản ghi md5 = null.
   */
  async markReceiptPhotosUsed(urls: string[], usage: { kind: ReceiptPhotoUsage['kind']; ref: string }, session?: ClientSession): Promise<void> {
    if (!this.receiptPhotoModel) return;
    const usedBy: ReceiptPhotoUsage = { ...usage, at: new Date() };
    for (const url of urls) {
      try {
        await this.receiptPhotoModel.updateOne(
          { url, used_by: null },
          { $set: { used_by: usedBy }, $setOnInsert: { url, md5: null, phash: null, created_at: new Date() } },
          { upsert: true, session },
        );
      } catch (error: unknown) {
        if (!isDuplicateKey(error)) throw error;
        const other = await this.receiptPhotoModel.findOne({ url }).select({ used_by: 1 }).session(session ?? null).lean();
        throw this.reusedError(url, other?.used_by ?? usedBy);
      }
    }
  }

  /** 09/12/2026 — phiếu bị huỷ: gỡ dấu "đã dùng" khỏi ảnh của phiếu đó (ảnh vẫn giữ trên Cloudinary). */
  async releaseReceiptPhotos(usage: { kind: ReceiptPhotoUsage['kind']; ref: string }, session?: ClientSession): Promise<void> {
    if (!this.receiptPhotoModel) return;
    await this.receiptPhotoModel.updateMany({ 'used_by.kind': usage.kind, 'used_by.ref': usage.ref }, { $set: { used_by: null } }, { session });
  }

  private reusedError(url: string, usedBy: ReceiptPhotoUsage): AppException {
    const where = usedBy.kind === 'stock_receipt' ? 'phiếu nhập kho khác' : `lần nhập vật tư ${usedBy.ref}`;
    return new AppException(
      RECEIPT_OCR_ERROR_CODES.PHOTO_REUSED,
      `Ảnh phiếu đã được sử dụng trên ${where} — chụp phiếu của lần nhập này.`,
      HttpStatus.CONFLICT,
      { url, usedBy: { kind: usedBy.kind, ref: usedBy.ref, at: usedBy.at } },
    );
  }

  /**
   * 05/12/2026 — DỌN ẢNH RÁC: ảnh phiếu NCC tải lên (có bản ghi lúc tải: md5 khác null) nhưng sau
   * UNUSED_RECEIPT_PHOTO_DAYS ngày vẫn chưa gắn phiếu nào (bấm "Đổi ảnh", "Bỏ ảnh", thoát giữa chừng)
   * → xoá file trên Cloudinary + xoá bản ghi. Ảnh đã làm chứng từ (used_by khác null) GIỮ NGUYÊN.
   * Chốt an toàn: URL còn nằm trong phiếu nhập kho / sổ vật tư / nháp đọc phiếu thì không xoá.
   * Ảnh tải trước AOFP-311 (không có bản ghi) và thư mục ảnh minh chứng khác (optipack/proof) không đụng tới.
   */
  async cleanupUnusedReceiptPhotos(now: Date = new Date()): Promise<ReceiptPhotoCleanupResult> {
    const result: ReceiptPhotoCleanupResult = { checked: 0, deleted: 0, skippedReferenced: 0, failed: 0 };
    const config = readCloudinaryConfig(process.env);
    if (!this.receiptPhotoModel || !config) return result;
    const cutoff = new Date(now.getTime() - UNUSED_RECEIPT_PHOTO_DAYS * DAY_MS);
    const candidates = await this.receiptPhotoModel
      .find({ used_by: null, md5: { $type: 'string' }, created_at: { $lt: cutoff } })
      .sort({ created_at: 1 })
      .limit(RECEIPT_PHOTO_CLEANUP_BATCH)
      .select({ url: 1, public_id: 1 })
      .lean();
    result.checked = candidates.length;
    if (candidates.length === 0) return result;

    const referenced = await this.referencedReceiptPhotoUrls(candidates.map((c) => c.url));
    for (const photo of candidates) {
      if (referenced.has(photo.url)) {
        result.skippedReferenced += 1;
        continue;
      }
      const publicId = photo.public_id ?? publicIdFromUrl(photo.url, config.cloudName, RECEIPT_PHOTO_FOLDER);
      if (!publicId) {
        result.failed += 1;
        continue;
      }
      // Giành bản ghi trước (chỉ khi vẫn chưa gắn phiếu) — phiếu vừa lưu kịp thì bỏ qua ảnh này.
      const claimed = await this.receiptPhotoModel.findOneAndDelete({ _id: photo._id, used_by: null }).lean();
      if (!claimed) continue;
      try {
        await this.destroyCloudinaryImage(config, publicId);
        result.deleted += 1;
      } catch (error: unknown) {
        result.failed += 1;
        const status = axios.isAxiosError(error) ? error.response?.status : undefined;
        this.logger.warn(`Không xoá được ảnh rác ${publicId} trên Cloudinary (${String(status ?? '')}) — lượt sau thử lại.`);
        // Trả bản ghi lại để lượt sau thử tiếp (url unique: trùng thì thôi).
        await this.receiptPhotoModel
          .updateOne(
            { url: claimed.url },
            { $setOnInsert: { url: claimed.url, md5: claimed.md5, phash: claimed.phash, public_id: claimed.public_id ?? null, used_by: null, created_at: claimed.created_at } },
            { upsert: true },
          )
          .catch(() => undefined);
      }
    }
    return result;
  }

  /** URL ảnh còn được phiếu nhập kho, sổ vật tư hoặc nháp đọc phiếu tham chiếu (chốt an toàn khi dọn). */
  private async referencedReceiptPhotoUrls(urls: string[]): Promise<Set<string>> {
    const found = new Set<string>();
    if (!this.receiptPhotoModel || urls.length === 0) return found;
    const db = this.receiptPhotoModel.db;
    const sources: [string, string][] = [
      ['stock_receipts', 'document_photo_urls'],
      ['packaging_movements', 'document_photo_urls'],
      ['receipt_ocr_scans', 'photo_urls'],
    ];
    for (const [collection, field] of sources) {
      const values = (await db.collection(collection).distinct(field, { [field]: { $in: urls } })) as unknown[];
      for (const v of values) if (typeof v === 'string' && urls.includes(v)) found.add(v);
    }
    return found;
  }

  /**
   * 06/12/2026 — DỌN ẢNH MINH CHỨNG RÁC (thư mục optipack/proof): ảnh tải lên quá UNUSED_RECEIPT_PHOTO_DAYS
   * ngày mà không nằm trong thao tác nào (niêm phong kiện, món lỗi, nhật ký đóng gói, sự kiện vận đơn,
   * kiểm hàng hoàn, báo hàng hỏng) → xoá trên Cloudinary. Ảnh đang được dùng: chỉ xoá bản ghi theo dõi, giữ ảnh.
   */
  async cleanupUnusedProofPhotos(now: Date = new Date()): Promise<ReceiptPhotoCleanupResult> {
    const result: ReceiptPhotoCleanupResult = { checked: 0, deleted: 0, skippedReferenced: 0, failed: 0 };
    const config = readCloudinaryConfig(process.env);
    if (!this.proofUploadModel || !config) return result;
    const cutoff = new Date(now.getTime() - UNUSED_RECEIPT_PHOTO_DAYS * DAY_MS);
    const candidates = await this.proofUploadModel
      .find({ created_at: { $lt: cutoff } })
      .sort({ created_at: 1 })
      .limit(RECEIPT_PHOTO_CLEANUP_BATCH)
      .select({ url: 1, public_id: 1, created_at: 1 })
      .lean();
    result.checked = candidates.length;
    if (candidates.length === 0) return result;

    const referenced = await this.referencedProofPhotoUrls(candidates.map((c) => c.url));
    for (const photo of candidates) {
      if (referenced.has(photo.url)) {
        result.skippedReferenced += 1;
        await this.proofUploadModel.deleteOne({ _id: photo._id }); // đã dùng → thôi theo dõi, giữ ảnh
        continue;
      }
      const claimed = await this.proofUploadModel.findOneAndDelete({ _id: photo._id }).lean();
      if (!claimed) continue;
      try {
        await this.destroyCloudinaryImage(config, claimed.public_id);
        result.deleted += 1;
      } catch (error: unknown) {
        result.failed += 1;
        const status = axios.isAxiosError(error) ? error.response?.status : undefined;
        this.logger.warn(`Không xoá được ảnh minh chứng rác ${claimed.public_id} trên Cloudinary (${String(status ?? '')}) — lượt sau thử lại.`);
        await this.proofUploadModel
          .updateOne({ url: claimed.url }, { $setOnInsert: { url: claimed.url, public_id: claimed.public_id, created_at: claimed.created_at } }, { upsert: true })
          .catch(() => undefined);
      }
    }
    return result;
  }

  /** URL ảnh minh chứng còn được kiện hàng, món lỗi, nhật ký đóng gói, sự kiện vận đơn, phiếu trả hàng hoặc sổ hoạt động (báo hàng hỏng) tham chiếu. */
  private async referencedProofPhotoUrls(urls: string[]): Promise<Set<string>> {
    const found = new Set<string>();
    if (!this.proofUploadModel || urls.length === 0) return found;
    const db = this.proofUploadModel.db;
    const sources: [string, string][] = [
      ['packing_plans', 'parcels.seal_photo_urls'],
      ['packing_plans', 'issues.photo_urls'],
      ['packing_plans', 'activity.photo_urls'],
      ['shipment_events', 'photo_urls'],
      ['return_requests', 'inspection_photo_urls'],
      ['activity_logs', 'photo_urls'], // ảnh báo hàng hỏng khi lấy hàng (trang Sự cố)
    ];
    for (const [collection, field] of sources) {
      const values = (await db.collection(collection).distinct(field, { [field]: { $in: urls } })) as unknown[];
      for (const v of values) if (typeof v === 'string' && urls.includes(v)) found.add(v);
    }
    return found;
  }

  /** Xoá 1 ảnh trên Cloudinary; "not found" (đã xoá tay) coi như xong. Lỗi khác ném ra. */
  private async destroyCloudinaryImage(config: { cloudName: string; apiKey: string; apiSecret: string }, publicId: string): Promise<void> {
    const params = { invalidate: 'true', public_id: publicId, timestamp: String(Math.floor(Date.now() / 1000)) };
    const body = new URLSearchParams({ ...params, api_key: config.apiKey, signature: signCloudinaryParams(params, config.apiSecret) });
    const res = await axios.post<{ result?: unknown }>(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/image/destroy`,
      body.toString(),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: DESTROY_TIMEOUT_MS },
    );
    if (res.data.result !== 'ok' && res.data.result !== 'not found') {
      throw new Error(`Cloudinary trả "${String(res.data.result)}"`);
    }
  }

  /**
   * 16/11/2026 — ảnh đã tải trong 1 thư mục, mới nhất trước (Cloudinary Search API), để chọn lại
   * ảnh phiếu chụp trước đó (VD chụp bằng điện thoại, chọn trên máy tính). Chỉ trả URL đúng cloud + thư mục.
   */
  async listRecent(folder: PhotoFolder, cursor?: string): Promise<{ photos: StoredPhoto[]; nextCursor: string | null }> {
    const config = readCloudinaryConfig(process.env);
    if (!config) {
      throw new AppException(E.NOT_CONFIGURED, 'Chưa cấu hình nơi lưu ảnh (CLOUDINARY_* trong be/.env).', HttpStatus.SERVICE_UNAVAILABLE);
    }
    try {
      const res = await axios.post<CloudinarySearchResponse>(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/resources/search`,
        {
          expression: `resource_type:image AND public_id:${folder}/*`,
          sort_by: [{ created_at: 'desc' }],
          max_results: RECENT_PHOTOS_PAGE,
          ...(cursor ? { next_cursor: cursor } : {}),
        },
        { auth: { username: config.apiKey, password: config.apiSecret }, timeout: LIST_TIMEOUT_MS },
      );
      const photos = (res.data.resources ?? []).flatMap((r): StoredPhoto[] => {
        const url = r.secure_url;
        if (typeof url !== 'string' || !isOwnProofPhotoUrl(url, config.cloudName, folder)) return [];
        return [{
          url,
          createdAt: typeof r.created_at === 'string' ? r.created_at : null,
          width: typeof r.width === 'number' ? r.width : null,
          height: typeof r.height === 'number' ? r.height : null,
        }];
      });
      const next = res.data.next_cursor;
      return { photos, nextCursor: typeof next === 'string' && next.length > 0 ? next : null };
    } catch (error: unknown) {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      this.logger.warn(`Liệt kê ảnh Cloudinary thất bại: ${String(status ?? '')} ${error instanceof Error ? error.message : String(error)}`);
      throw new AppException(E.LIST_FAILED, 'Không tải được danh sách ảnh đã lưu, thử lại sau.', HttpStatus.SERVICE_UNAVAILABLE);
    }
  }
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000;
}
