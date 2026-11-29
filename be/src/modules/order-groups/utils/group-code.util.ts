import { randomBytes } from 'node:crypto';

export function generateGroupCode(at: Date = new Date()): string {
  const day = new Date(at.getTime() + 7 * 60 * 60 * 1000)
    .toISOString()
    .slice(2, 10)
    .replaceAll('-', '');
  const suffix = randomBytes(5).toString('hex').toUpperCase();
  return `NG-${day}-${suffix}`;
}

export function parseGroupCode(value: string): string | null {
  const code = value.trim().toUpperCase();
  return /^NG-\d{6}-[0-9A-F]{10}$/.test(code) ? code : null;
}

/** Nhãn nhóm cho câu chữ hiển thị (thông báo, phiếu in); nhóm thiếu mã không lộ ID. */
export function groupCodeLabel(code: string | null | undefined): string {
  return code ?? 'chưa có mã';
}
