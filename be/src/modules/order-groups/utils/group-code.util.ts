import { randomBytes } from 'node:crypto';

// Chức năng: Tạo mã nhóm NG-yymmdd-XXXXXXXXXX (ngày giờ Việt Nam + 10 ký tự ngẫu nhiên).
export function generateGroupCode(at: Date = new Date()): string {
  const day = new Date(at.getTime() + 7 * 60 * 60 * 1000)
    .toISOString()
    .slice(2, 10)
    .replaceAll('-', '');
  const suffix = randomBytes(5).toString('hex').toUpperCase();
  return `NG-${day}-${suffix}`;
}

// Chức năng: Kiểm chuỗi có đúng mẫu mã nhóm NG-… không.
export function parseGroupCode(value: string): string | null {
  const code = value.trim().toUpperCase();
  return /^NG-\d{6}-[0-9A-F]{10}$/.test(code) ? code : null;
}

// Chức năng: Nhãn nhóm để hiển thị trong thông báo, phiếu in.
/** Nhãn nhóm cho câu chữ hiển thị (thông báo, phiếu in); nhóm thiếu mã không lộ ID. */
export function groupCodeLabel(code: string | null | undefined): string {
  return code ?? 'chưa có mã';
}
