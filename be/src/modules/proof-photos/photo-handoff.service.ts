import { HttpStatus, Injectable } from '@nestjs/common';
import { randomBytes } from 'crypto';
import QRCode from 'qrcode';
import { AppException } from '../../common/exceptions/app-exception';
import { RedisCacheService } from '../../common/redis/redis-cache.service';
import { PROOF_PHOTO_ERROR_CODES as E } from './proof-photos.errors';
import { ProofPhotosService, type ProofPhotoFile } from './proof-photos.service';
import type { HandoffBoardDto } from './dto/handoff-board.dto';

/** AOFP-525 — mã chụp bằng điện thoại sống 10 phút, tối đa 10 ảnh mỗi mã. */
export const HANDOFF_TTL_SECONDS = 10 * 60;
export const HANDOFF_MAX_PHOTOS = 10;
/** AOFP-526 — nối điện thoại làm máy quét: sống 60 phút (cả buổi đóng một nhóm), tối đa 500 mã. */
export const SCAN_TTL_SECONDS = 60 * 60;
export const SCAN_MAX_CODES = 500;
export const HANDOFF_KINDS = ['photo', 'scan'] as const;
export type HandoffKind = (typeof HANDOFF_KINDS)[number];
const PATHS: Record<HandoffKind, string> = { photo: '/chup-anh/', scan: '/quet-ma/' };

export interface CreatedHandoff {
  token: string;
  link: string;
  qr: string;
  expires_at: string;
}

export interface HandoffInfo {
  kind: HandoffKind;
  label: string;
  count: number;
  max: number;
  /** AOFP-527 — số ảnh máy tính đã nhận về (điện thoại hiện ✓✓). */
  received: number;
  expires_at: string;
  /** AOFP-534 — mã loại `scan`: danh sách cần quét + kết quả gần nhất do web gửi; null = web chưa gửi. */
  board?: HandoffBoardDto | null;
}

export interface HandoffItems {
  urls: string[];
  codes: string[];
  /** AOFP-527 — đã có điện thoại mở link (giữ mã). */
  phone_connected: boolean;
  expires_at: string;
}

interface Handoff {
  user_id: string;
  kind?: HandoffKind; // mã tạo trước AOFP-526 không có → 'photo'
  label: string;
  urls: string[];
  codes?: string[];
  /** AOFP-527 — số ảnh tối đa (= số chỗ ảnh còn trống của kiện lúc tạo mã). */
  max?: number;
  expires_at: string;
}

const keyOf = (token: string): string => `photo-handoff:${token}`;
// AOFP-527 — khoá riêng, không ghi đè bản ghi chính khi điện thoại đang gửi ảnh.
const deviceKeyOf = (token: string): string => `photo-handoff-device:${token}`;
const seenKeyOf = (token: string): string => `photo-handoff-seen:${token}`;
// AOFP-534 — khoá riêng: web ghi bảng liên tục, không đè danh sách mã điện thoại đang thêm vào bản ghi chính.
const boardKeyOf = (token: string): string => `photo-handoff-board:${token}`;
const DEVICE_RE = /^[\w-]{8,64}$/;

/**
 * AOFP-525 — đang làm trên web, chụp bằng điện thoại: web xin mã → hiện QR → điện thoại mở trang
 * /chup-anh/<mã> (không cần đăng nhập, mã là chìa khoá) tải ảnh lên → web hỏi lại vài giây một lần.
 */
@Injectable()
export class PhotoHandoffService {
  constructor(
    private readonly redis: RedisCacheService,
    private readonly photos: ProofPhotosService,
  ) {}

  async create(userId: string, label: string, webOrigin: string, kind: HandoffKind = 'photo', max?: number): Promise<CreatedHandoff> {
    const token = randomBytes(18).toString('base64url');
    const ttl = kind === 'scan' ? SCAN_TTL_SECONDS : HANDOFF_TTL_SECONDS;
    const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
    const limit = kind === 'scan' ? SCAN_MAX_CODES : Math.min(Math.max(Math.trunc(max ?? HANDOFF_MAX_PHOTOS), 1), HANDOFF_MAX_PHOTOS);
    await this.save(token, { user_id: userId, kind, label: label.trim().slice(0, 80), urls: [], codes: [], max: limit, expires_at: expiresAt });
    const link = `${webOrigin.replace(/\/+$/, '')}${PATHS[kind]}${token}`;
    return { token, link, qr: await QRCode.toDataURL(link, { margin: 1, width: 220 }), expires_at: expiresAt };
  }

  /** Web của chính người tạo mã đọc ảnh điện thoại đã gửi. */
  async photosFor(userId: string, token: string): Promise<HandoffItems> {
    const handoff = await this.read(token);
    if (handoff.user_id !== userId) throw this.expired();
    // Ghi số ảnh máy tính đã nhận để điện thoại hiện ✓✓ (khoá riêng, không đụng bản ghi chính).
    await this.redis.setTemp(seenKeyOf(token), String(handoff.urls.length), this.ttlOf(handoff));
    const device = await this.redis.getTemp(deviceKeyOf(token));
    return { urls: handoff.urls, codes: handoff.codes ?? [], phone_connected: device !== null, expires_at: handoff.expires_at };
  }

  /** AOFP-527 — web bấm Xong / Ngắt: huỷ mã, điện thoại đang mở trang thấy "máy tính đã đóng". */
  async revoke(userId: string, token: string): Promise<void> {
    const handoff = await this.read(token).catch(() => null);
    if (handoff?.user_id !== userId) return;
    await this.redis.takeTemp(keyOf(token));
    await this.redis.takeTemp(deviceKeyOf(token));
    await this.redis.takeTemp(seenKeyOf(token));
    await this.redis.takeTemp(boardKeyOf(token));
  }

  /** AOFP-534 — web của người tạo mã gửi danh sách cần quét + kết quả lần quét gần nhất cho điện thoại. */
  async setBoard(userId: string, token: string, board: HandoffBoardDto): Promise<void> {
    const handoff = await this.read(token, 'scan');
    if (handoff.user_id !== userId) throw this.expired();
    await this.redis.setTemp(boardKeyOf(token), JSON.stringify(board), this.ttlOf(handoff));
  }

  /**
   * Điện thoại mở link: điện thoại đầu tiên giữ mã (AOFP-527 — 1 mã 1 điện thoại); máy khác nhận 409.
   * Không lộ ảnh, không lộ người tạo.
   */
  async info(token: string, device: string | undefined): Promise<HandoffInfo> {
    const handoff = await this.read(token);
    await this.claim(token, device, handoff);
    const kind = handoff.kind ?? 'photo';
    const received = Number((await this.redis.getTemp(seenKeyOf(token))) ?? 0);
    if (kind === 'scan') {
      const board = await this.redis.getTemp(boardKeyOf(token));
      return {
        kind,
        label: handoff.label,
        count: (handoff.codes ?? []).length,
        max: SCAN_MAX_CODES,
        received: 0,
        expires_at: handoff.expires_at,
        board: board ? (JSON.parse(board) as HandoffBoardDto) : null,
      };
    }
    return { kind, label: handoff.label, count: handoff.urls.length, max: this.maxOf(handoff), received, expires_at: handoff.expires_at };
  }

  async add(token: string, device: string | undefined, files: ProofPhotoFile[]): Promise<{ count: number; max: number }> {
    const before = await this.read(token, 'photo');
    await this.claim(token, device, before);
    const max = this.maxOf(before);
    if (before.urls.length + files.length > max) {
      throw new AppException(E.TOO_MANY, `Kiện này chỉ nhận thêm ${String(max)} ảnh.`, HttpStatus.BAD_REQUEST, { max });
    }
    const uploaded = await this.photos.upload(files);
    // Chỉ 1 điện thoại giữ mã và trang gửi lần lượt từng ảnh → đọc-ghi không chồng nhau.
    const latest = await this.read(token, 'photo');
    latest.urls = [...latest.urls, ...uploaded.map((p) => p.url)].slice(0, max);
    await this.save(token, latest);
    return { count: latest.urls.length, max };
  }

  /** AOFP-526 — điện thoại quét được 1 mã vạch; web của người tạo mã ghi nhận như bắn súng quét. */
  async addCode(token: string, device: string | undefined, code: string): Promise<{ count: number; max: number }> {
    const value = code.trim();
    if (!value) throw new AppException(E.HANDOFF_EMPTY_CODE, 'Mã vạch trống.', HttpStatus.BAD_REQUEST);
    const handoff = await this.read(token, 'scan');
    await this.claim(token, device, handoff);
    const codes = handoff.codes ?? [];
    if (codes.length >= SCAN_MAX_CODES) {
      throw new AppException(E.TOO_MANY, `Mã nối này nhận tối đa ${String(SCAN_MAX_CODES)} lần quét. Tạo mã mới trên máy tính.`, HttpStatus.BAD_REQUEST, { max: SCAN_MAX_CODES });
    }
    // Chỉ 1 điện thoại giữ mã và trang gửi lần lượt từng mã → đọc-ghi không chồng nhau.
    handoff.codes = [...codes, value];
    await this.save(token, handoff);
    return { count: handoff.codes.length, max: SCAN_MAX_CODES };
  }

  private async read(token: string, kind?: HandoffKind): Promise<Handoff> {
    const raw = /^[\w-]{20,40}$/.test(token) ? await this.redis.getTemp(keyOf(token)) : null;
    if (!raw) throw this.expired();
    let handoff: Handoff;
    try {
      handoff = JSON.parse(raw) as Handoff;
    } catch {
      throw this.expired();
    }
    if (kind && (handoff.kind ?? 'photo') !== kind) throw this.expired();
    return handoff;
  }

  private async save(token: string, handoff: Handoff): Promise<void> {
    await this.redis.setTemp(keyOf(token), JSON.stringify(handoff), this.ttlOf(handoff));
  }

  private ttlOf(handoff: Handoff): number {
    const ttl = Math.ceil((Date.parse(handoff.expires_at) - Date.now()) / 1000);
    if (ttl <= 0) throw this.expired();
    return ttl;
  }

  private maxOf(handoff: Handoff): number {
    return handoff.max ?? HANDOFF_MAX_PHOTOS;
  }

  /** Giữ mã cho điện thoại đầu tiên (SET NX, nguyên tử khi 2 máy mở cùng lúc); máy khác → 409. */
  private async claim(token: string, device: string | undefined, handoff: Handoff): Promise<void> {
    if (!device || !DEVICE_RE.test(device)) {
      throw new AppException(E.HANDOFF_NO_DEVICE, 'Trang chụp đã cũ. Tải lại trang rồi thử lại.', HttpStatus.BAD_REQUEST);
    }
    if (await this.redis.setTempIfAbsent(deviceKeyOf(token), device, this.ttlOf(handoff))) return;
    if ((await this.redis.getTemp(deviceKeyOf(token))) === device) return;
    throw new AppException(
      E.HANDOFF_TAKEN,
      'Mã này đang dùng trên một điện thoại khác. Muốn chụp bằng máy này, trên máy tính bấm lại «Chụp bằng điện thoại» để lấy mã mới.',
      HttpStatus.CONFLICT,
    );
  }

  private expired(): AppException {
    return new AppException(E.HANDOFF_EXPIRED, 'Mã nối điện thoại đã hết hạn hoặc không đúng. Tạo mã mới trên máy tính.', HttpStatus.NOT_FOUND);
  }
}
