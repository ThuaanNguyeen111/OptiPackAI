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
export const HANDOFF_PATH = '/chup-anh/';

export interface CreatedHandoff {
  token: string;
  link: string;
  qr: string;
  expires_at: string;
}

export interface HandoffInfo {
  label: string;
  count: number;
  max: number;
  expires_at: string;
}

interface Handoff {
  user_id: string;
  label: string;
  urls: string[];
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

  async create(userId: string, label: string, webOrigin: string): Promise<CreatedHandoff> {
    const token = randomBytes(18).toString('base64url');
    const expiresAt = new Date(Date.now() + HANDOFF_TTL_SECONDS * 1000).toISOString();
    await this.save(token, { user_id: userId, label: label.trim().slice(0, 80), urls: [], expires_at: expiresAt });
    const link = `${webOrigin.replace(/\/+$/, '')}${HANDOFF_PATH}${token}`;
    return { token, link, qr: await QRCode.toDataURL(link, { margin: 1, width: 220 }), expires_at: expiresAt };
  }

  /** Web của chính người tạo mã đọc ảnh điện thoại đã gửi. */
  async photosFor(userId: string, token: string): Promise<{ urls: string[]; expires_at: string }> {
    const handoff = await this.read(token);
    if (handoff.user_id !== userId) throw this.expired();
    return { urls: handoff.urls, expires_at: handoff.expires_at };
  }

  /** Điện thoại xem mã còn dùng được không (không lộ ảnh, không lộ người tạo). */
  async info(token: string): Promise<HandoffInfo> {
    const handoff = await this.read(token);
    return { label: handoff.label, count: handoff.urls.length, max: HANDOFF_MAX_PHOTOS, expires_at: handoff.expires_at };
  }

  async add(token: string, files: ProofPhotoFile[]): Promise<{ count: number; max: number }> {
    const before = await this.read(token);
    if (before.urls.length + files.length > HANDOFF_MAX_PHOTOS) {
      throw new AppException(E.TOO_MANY, `Mã này nhận tối đa ${String(HANDOFF_MAX_PHOTOS)} ảnh.`, HttpStatus.BAD_REQUEST, { max: HANDOFF_MAX_PHOTOS });
    }
    const uploaded = await this.photos.upload(files);
    // shortcut: đọc-ghi không nguyên tử; 2 máy gửi cùng lúc vào 1 mã có thể mất 1 ảnh — đổi sang Redis list nếu cần.
    const latest = await this.read(token);
    latest.urls = [...latest.urls, ...uploaded.map((p) => p.url)].slice(0, HANDOFF_MAX_PHOTOS);
    await this.save(token, latest);
    return { count: latest.urls.length, max: HANDOFF_MAX_PHOTOS };
  }

  private async read(token: string): Promise<Handoff> {
    const raw = /^[\w-]{20,40}$/.test(token) ? await this.redis.getTemp(keyOf(token)) : null;
    if (!raw) throw this.expired();
    try {
      return JSON.parse(raw) as Handoff;
    } catch {
      throw this.expired();
    }
  }

  private async save(token: string, handoff: Handoff): Promise<void> {
    const ttl = Math.ceil((Date.parse(handoff.expires_at) - Date.now()) / 1000);
    if (ttl <= 0) throw this.expired();
    await this.redis.setTemp(keyOf(token), JSON.stringify(handoff), ttl);
  }

  private expired(): AppException {
    return new AppException(E.HANDOFF_EXPIRED, 'Mã chụp ảnh đã hết hạn hoặc không đúng. Tạo mã mới trên máy tính.', HttpStatus.NOT_FOUND);
  }
}
