import type { CarrierPickShift } from '../carrier.types';

const DAY_MS = 24 * 60 * 60 * 1000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** 00:00 giờ Việt Nam của ngày chứa `now` (không phụ thuộc múi giờ máy chủ). */
export function vnStartOfDay(now: Date): Date {
  return new Date(Math.floor((now.getTime() + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS);
}

/** GHN trả giờ ca bằng số giây tính từ 00:00 hôm nay; giá trị > 86400 rơi sang ngày sau. */
export function pickShiftFromSeconds(
  row: { id: number; title: string; from_time: number; to_time: number },
  now: Date,
): CarrierPickShift {
  const start = vnStartOfDay(now).getTime();
  return {
    id: row.id,
    title: row.title,
    from: new Date(start + row.from_time * 1000),
    to: new Date(start + row.to_time * 1000),
  };
}

/** Tên ca theo kiểu GHN, dùng khi hãng báo một ca không còn trong danh sách nhận. */
export function pickShiftTitle(from: Date, to: Date): string {
  const vn = (at: Date): Date => new Date(at.getTime() + VN_OFFSET_MS);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const start = vn(from);
  const day = `${pad(start.getUTCDate())}-${pad(start.getUTCMonth() + 1)}-${String(start.getUTCFullYear())}`;
  return `Ca lấy ${day} (${String(start.getUTCHours())}h00 - ${String(vn(to).getUTCHours())}h00)`;
}

/** Ca còn nhận được (chưa hết giờ), sớm nhất đứng đầu. Ca đang diễn ra vẫn tính. */
export function openPickShifts(shifts: CarrierPickShift[], now: Date): CarrierPickShift[] {
  return shifts
    .filter((shift) => shift.to.getTime() > now.getTime())
    .sort((a, b) => a.from.getTime() - b.from.getTime());
}
