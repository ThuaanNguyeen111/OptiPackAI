import { HttpStatus, Injectable } from '@nestjs/common';
import { randomBytes } from 'crypto';
import QRCode from 'qrcode';
import { AppException } from '../../common/exceptions/app-exception';
import { RedisCacheService } from '../../common/redis/redis-cache.service';
import { PROOF_PHOTO_ERROR_CODES as E } from './proof-photos.errors';
import { ProofPhotosService, type ProofPhotoFile } from './proof-photos.service';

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
  expires_at: string;
}

export interface HandoffItems {
  urls: string[];
  codes: string[];
  expires_at: string;
}

interface Handoff {
  user_id: string;
  kind?: HandoffKind; // mã tạo trước AOFP-526 không có → 'photo'
  label: string;
  urls: string[];
  codes?: string[];
  expires_at: string;
}

const keyOf = (token: string): string => `photo-handoff:${token}`;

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

  async create(userId: string, label: string, webOrigin: string, kind: HandoffKind = 'photo'): Promise<CreatedHandoff> {
    const token = randomBytes(18).toString('base64url');
    const ttl = kind === 'scan' ? SCAN_TTL_SECONDS : HANDOFF_TTL_SECONDS;
    const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
    await this.save(token, { user_id: userId, kind, label: label.trim().slice(0, 80), urls: [], codes: [], expires_at: expiresAt });
    const link = `${webOrigin.replace(/\/+$/, '')}${PATHS[kind]}${token}`;
    return { token, link, qr: await QRCode.toDataURL(link, { margin: 1, width: 220 }), expires_at: expiresAt };
  }

  /** Web của chính người tạo mã đọc ảnh điện thoại đã gửi. */
  async photosFor(userId: string, token: string): Promise<HandoffItems> {
    const handoff = await this.read(token);
    if (handoff.user_id !== userId) throw this.expired();
    return { urls: handoff.urls, codes: handoff.codes ?? [], expires_at: handoff.expires_at };
  }

  /** Điện thoại xem mã còn dùng được không (không lộ ảnh, không lộ người tạo). */
  async info(token: string): Promise<HandoffInfo> {
    const handoff = await this.read(token);
    const kind = handoff.kind ?? 'photo';
    return kind === 'scan'
      ? { kind, label: handoff.label, count: (handoff.codes ?? []).length, max: SCAN_MAX_CODES, expires_at: handoff.expires_at }
      : { kind, label: handoff.label, count: handoff.urls.length, max: HANDOFF_MAX_PHOTOS, expires_at: handoff.expires_at };
  }

  async add(token: string, files: ProofPhotoFile[]): Promise<{ count: number; max: number }> {
    const before = await this.read(token, 'photo');
    if (before.urls.length + files.length > HANDOFF_MAX_PHOTOS) {
      throw new AppException(E.TOO_MANY, `Mã này nhận tối đa ${String(HANDOFF_MAX_PHOTOS)} ảnh.`, HttpStatus.BAD_REQUEST, { max: HANDOFF_MAX_PHOTOS });
    }
    const uploaded = await this.photos.upload(files);
    // shortcut: đọc-ghi không nguyên tử; 2 máy gửi cùng lúc vào 1 mã có thể mất 1 ảnh — đổi sang Redis list nếu cần.
    const latest = await this.read(token, 'photo');
    latest.urls = [...latest.urls, ...uploaded.map((p) => p.url)].slice(0, HANDOFF_MAX_PHOTOS);
    await this.save(token, latest);
    return { count: latest.urls.length, max: HANDOFF_MAX_PHOTOS };
  }

  /** AOFP-526 — điện thoại quét được 1 mã vạch; web của người tạo mã ghi nhận như bắn súng quét. */
  async addCode(token: string, code: string): Promise<{ count: number; max: number }> {
    const value = code.trim();
    if (!value) throw new AppException(E.HANDOFF_EMPTY_CODE, 'Mã vạch trống.', HttpStatus.BAD_REQUEST);
    const handoff = await this.read(token, 'scan');
    const codes = handoff.codes ?? [];
    if (codes.length >= SCAN_MAX_CODES) {
      throw new AppException(E.TOO_MANY, `Mã nối này nhận tối đa ${String(SCAN_MAX_CODES)} lần quét. Tạo mã mới trên máy tính.`, HttpStatus.BAD_REQUEST, { max: SCAN_MAX_CODES });
    }
    // shortcut: đọc-ghi không nguyên tử như add(); trang điện thoại gửi lần lượt từng mã nên không chồng nhau.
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
    const ttl = Math.ceil((Date.parse(handoff.expires_at) - Date.now()) / 1000);
    if (ttl <= 0) throw this.expired();
    await this.redis.setTemp(keyOf(token), JSON.stringify(handoff), ttl);
  }

  private expired(): AppException {
    return new AppException(E.HANDOFF_EXPIRED, 'Mã nối điện thoại đã hết hạn hoặc không đúng. Tạo mã mới trên máy tính.', HttpStatus.NOT_FOUND);
  }
}
