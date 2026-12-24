import { UserRole } from '@/features/auth/auth-models';
import { parcelKey, searchKey, type ParcelRef, type PickupSchedule, type ScheduleParcel, type ScheduleRow } from '@optipack/ops-core/pickup-schedule';
import { ApiError } from '@/lib/api/api-error';

/** AOFP-771 — bàn giao và ghi thiếu là việc của Điều phối; Nhân viên kho chỉ xem lịch (khớp `@Roles` của BE). */
export const canHandOver = (role: UserRole | undefined): boolean => role === UserRole.SHIPPING_COORDINATOR || role === UserRole.ADMIN;

/** BE nhận tối đa 100 kiện một lượt. */
export const MAX_HANDOVER = 100;

export type ScannedParcel = { row: ScheduleRow; parcel: ScheduleParcel };

export type HandoverScan =
  | ({ kind: 'add' } & ScannedParcel)
  | { kind: 'reject'; text: string };

/** QR trên nhãn là `mã hãng|mã vận đơn|chuyến`; mã vạch chỉ có mã hãng. */
export const labelCodes = (raw: string): string[] => raw.split('|').map(searchKey).filter(Boolean);

export function readSchedule(value: unknown): PickupSchedule {
  const schedule = value as PickupSchedule | null;
  if (!schedule || !Array.isArray(schedule.rows) || !Array.isArray(schedule.unbooked)) {
    throw new ApiError('Máy chủ trả lịch không hợp lệ.', { status: 422 });
  }
  return schedule;
}

/** Kiện đã quét mà vẫn còn chờ bàn giao trên lịch mới nhất (người khác bàn giao trước thì tự rơi ra). */
export function scannedParcels(rows: ScheduleRow[], keys: string[]): ScannedParcel[] {
  return keys.flatMap((key) => {
    for (const row of rows) {
      const parcel = row.parcels.find((p) => p.waiting && parcelKey(row.shipmentId, p.parcelNo) === key);
      if (parcel) return [{ row, parcel }];
    }
    return [];
  });
}

export const refOf = ({ row, parcel }: ScannedParcel): ParcelRef => ({ shipmentId: row.shipmentId, parcelNo: parcel.parcelNo });

/** Một lần quét khớp kiện nào. Mỗi lượt chỉ một hãng: tài xế hãng nào chỉ nhận kiện của hãng đó. */
export function matchHandover(rows: ScheduleRow[], raw: string, scanned: ScannedParcel[]): HandoverScan {
  const codes = labelCodes(raw);
  const reject = (text: string): HandoverScan => ({ kind: 'reject', text });
  for (const row of rows) {
    const parcel = row.parcels.find((p) => p.carrierOrderCode !== null && codes[0] === searchKey(p.carrierOrderCode));
    if (!parcel) continue;
    const name = `Kiện ${parcel.parcelNo} của ${row.shipmentCode}`;
    if (parcel.handedOverAt) return reject(`${name} đã bàn giao rồi.`);
    if (!parcel.waiting) return reject(`${name} không còn chờ bàn giao.`);
    if (scanned.some((item) => item.row.shipmentId === row.shipmentId && item.parcel.parcelNo === parcel.parcelNo)) return reject('Kiện này đã quét rồi.');
    const carrier = scanned[0]?.row;
    if (carrier && carrier.carrierCode !== row.carrierCode) {
      return reject(`Kiện này của ${row.carrierName ?? row.carrierCode ?? 'hãng khác'}, lượt này đang bàn giao cho ${carrier.carrierName ?? carrier.carrierCode ?? 'hãng khác'}.`);
    }
    if (scanned.length >= MAX_HANDOVER) return reject(`Đủ ${MAX_HANDOVER} kiện một lượt. Bàn giao lượt này rồi quét tiếp.`);
    return { kind: 'add', row, parcel };
  }
  // Kiện nào cũng dán phiếu có mã nhóm: quét nhầm phiếu thì chỉ đúng chỗ cần quét.
  if (rows.some((row) => codes.includes(searchKey(row.shipmentCode)) || codes.includes(searchKey(row.groupCode)))) {
    return reject('Đây là mã nhóm hoặc mã vận đơn nội bộ. Quét mã của hãng trên nhãn vận chuyển.');
  }
  return reject('Mã này không có trong lịch đang xem.');
}
