import { Types } from 'mongoose';
import { MarketplacePlatform } from '../../marketplace-integration/enums/platform.enum';

/**
 * ===================================================================
 * Ô TÌM "THÔNG MINH" TRANG ĐƠN HÀNG
 * ===================================================================
 * Một ô, gõ gì cũng được; tìm trên MÁY CHỦ (mọi đơn, không chỉ trang đã tải), không phân biệt hoa thường / có dấu.
 * Khớp khi trùng BẤT KỲ:
 *   - tên sàn: "laz", "tiki", "aurelle", "chợ phiên", "cho phien" → đơn của sàn đó;
 *   - mã đơn sàn / số đơn: chứa chuỗi gõ ("KA-MXXG", "720000093", "5335957");
 *   - mã nhóm đơn: "NG-261221-7DEE62AAFA" hoặc một đoạn ("7DEE62AAFA") → mọi đơn trong nhóm (id nhóm do controller tra);
 *   - tên người nhận: chứa chuỗi, bỏ dấu ("thuan tram" khớp "Thuận Trâm");
 *   - SĐT người nhận: từ 3 chữ số trở lên, chứa chuỗi số ("0377111").
 * ===================================================================
 */
const PLATFORM_WORDS: [MarketplacePlatform, string[]][] = [
  [MarketplacePlatform.LAZADA, ['lazada']],
  [MarketplacePlatform.TIKI, ['tiki']],
  [MarketplacePlatform.AURELLE, ['aurelle']],
  [MarketplacePlatform.CHOPHIEN, ['cho phien', 'chophien']],
];

// Chức năng: Bỏ dấu tiếng Việt, chữ thường, gộp khoảng trắng.
/** Bỏ dấu tiếng Việt, đ→d, chữ thường, gộp khoảng trắng. */
export function foldVi(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// Chức năng: Ô tìm: chuỗi gõ là đầu tên sàn nào (laz, tiki, chợ phiên…).
/** Sàn mà chuỗi gõ là (một phần đầu của) tên sàn — từ 2 ký tự. */
export function platformsMatching(q: string): MarketplacePlatform[] {
  const key = foldVi(q);
  if (key.length < 2) return [];
  return PLATFORM_WORDS.filter(([, words]) => words.some((word) => word.startsWith(key))).map(([platform]) => platform);
}

const VI_CLASSES: Record<string, string> = {
  a: 'aàáảãạăằắẳẵặâầấẩẫậ',
  e: 'eèéẻẽẹêềếểễệ',
  i: 'iìíỉĩị',
  o: 'oòóỏõọôồốổỗộơờớởỡợ',
  u: 'uùúủũụưừứửữự',
  y: 'yỳýỷỹỵ',
  d: 'dđ',
};

// Chức năng: Ô tìm: tạo regex khớp tên bất kể dấu («thuan» khớp «Thuận»).
/** Regex khớp chuỗi gõ bất kể dấu: "thuan" khớp "Thuận", "Thuân"… (dùng trên field có dấu trong Mongo). */
export function accentInsensitivePattern(q: string): string {
  return Array.from(foldVi(q))
    .map((ch) => {
      const cls = VI_CLASSES[ch];
      if (cls) return `[${cls}${cls.toUpperCase()}]`;
      if (ch === ' ') return '\\s+';
      return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('');
}

// Chức năng: Ô tìm: chuỗi gõ có thể là mã nhóm hoặc 1 đoạn mã không.
/** Chuỗi gõ có thể là mã nhóm (NG-yymmdd-XXXXXXXXXX hoặc một đoạn ≥ 4 ký tự chữ/số/gạch) — controller tra id nhóm. */
export function groupCodeFragment(q: string): string | null {
  const cleaned = q.trim().toUpperCase().replace(/\s+/g, '');
  return /^[A-Z0-9-]{4,32}$/.test(cleaned) ? cleaned : null;
}

// Chức năng: Ô tìm thông minh trang Đơn hàng: tên sàn, mã đơn, mã nhóm, tên / SĐT người nhận.
/** Điều kiện Mongo cho ô tìm; null = chuỗi rỗng (không lọc). */
export function buildOrderSearchFilter(q: string | undefined, groupIds: Types.ObjectId[] = []): Record<string, unknown> | null {
  const text = q?.trim();
  if (!text) return null;
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const contains = new RegExp(escaped, 'i');
  const branches: Record<string, unknown>[] = [
    { platform_order_id: contains },
    { platform_order_number: contains },
    { 'recipient.full_name': new RegExp(accentInsensitivePattern(text), 'i') },
  ];
  const digits = text.replace(/\D/g, '');
  if (digits.length >= 3 && digits.length === text.replace(/[\s.-]/g, '').length) {
    branches.push({ 'recipient.phone': new RegExp(digits) });
  }
  const platforms = platformsMatching(text);
  if (platforms.length > 0) branches.push({ platform: { $in: platforms } });
  if (groupIds.length > 0) branches.push({ consolidated_group_id: { $in: groupIds } });
  return { $or: branches };
}
