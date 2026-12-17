import { ApiError } from '@/lib/api/api-error';
import type { InspectReturnLineInput, ReturnRequest } from '@optipack/ops-core/returns';

/**
 * Nhận hàng hoàn khi mất mạng: xếp hàng rồi gửi sau. `groupId` = id vận đơn/phiếu (khoá chung của Outbox).
 * Gửi trùng thì BE trả 409 vì `expected_version` đã cũ, nên không ghi hai lần.
 */
export type ReceiveWrite = { groupId: string; kind: 'shipment' | 'return'; version: number; label: string };

export const receiveKey = (write: ReceiveWrite) => `${write.kind}:${write.groupId}:${String(write.version)}`;

export type InspectResult = InspectReturnLineInput['result'];
export type BinPick = { warehouseId: string; id: string; code: string };
export type InspectDraft = { sellerSku: string; quantity: number; result: InspectResult; bin: BinPick | null };

export const INSPECT_OPTIONS: { value: InspectResult; label: string }[] = [
  { value: 'restock', label: 'Nhập lại ô' },
  { value: 'quarantine', label: 'Cách ly' },
  { value: 'discard', label: 'Loại bỏ' },
];

/** Mặc định mọi dòng "Nhập lại ô" (việc hay gặp nhất), chưa chọn ô. */
export function draftFor(slip: ReturnRequest): InspectDraft[] {
  return slip.items.map((item) => ({ sellerSku: item.sellerSku, quantity: item.quantity, result: 'restock', bin: null }));
}

/** Dòng nhập lại thiếu ô thì chưa gửi được (BE trả RMA_BIN_REQUIRED). */
export function missingBins(lines: InspectDraft[]): string[] {
  return lines.filter((line) => line.result === 'restock' && !line.bin).map((line) => line.sellerSku);
}

export function inspectLines(lines: InspectDraft[], confirmOtherBin: boolean): InspectReturnLineInput[] {
  return lines.map((line) => ({
    seller_sku: line.sellerSku,
    quantity: line.quantity,
    result: line.result,
    ...(line.result === 'restock' && line.bin
      ? { warehouse_id: line.bin.warehouseId, bin_location_id: line.bin.id, ...(confirmOtherBin ? { confirm_other_bin: true } : {}) }
      : {}),
  }));
}

/** SKU đã nằm ở ô khác (WH_SKU_IN_OTHER_BIN): câu hỏi xác nhận, như web (WarehouseReturnsPanel). Lỗi khác → null. */
export function otherBinMessage(err: unknown): string | null {
  if (!(err instanceof ApiError) || err.errorCode !== 'WH_SKU_IN_OTHER_BIN') return null;
  const details = (err.details ?? {}) as { binCodes?: unknown; bin_codes?: unknown };
  const raw = Array.isArray(details.binCodes) ? details.binCodes : Array.isArray(details.bin_codes) ? details.bin_codes : [];
  const codes = raw.filter((code): code is string => typeof code === 'string');
  return `SKU này đã nằm ở ô khác${codes.length ? ` (${codes.join(', ')})` : ''}. Vẫn nhập vào ô đã chọn?`;
}
