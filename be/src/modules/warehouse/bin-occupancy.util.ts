/**
 * AOFP-359 (29/11/2026) — tình trạng chứa hàng của 1 ô kệ (định nghĩa chốt ở AOFP-355 / #242):
 * - empty  : tổng tồn mọi SKU trong ô = 0 (gồm ô chưa gán SKU nào, và ô có gán nhưng tồn 0)
 * - in_use : tổng tồn > 0 và (ô không khai sức chứa, hoặc tổng < sức chứa)
 * - full   : ô có sức chứa và tổng ≥ sức chứa
 * Giữ chỗ (stock_reservations) tính theo kho → không ảnh hưởng tình trạng ô.
 */
export const BIN_OCCUPANCY_VALUES = ['empty', 'in_use', 'full'] as const;
export type BinOccupancy = (typeof BIN_OCCUPANCY_VALUES)[number];

export function isBinOccupancy(value: unknown): value is BinOccupancy {
  return typeof value === 'string' && (BIN_OCCUPANCY_VALUES as readonly string[]).includes(value);
}

export function binOccupancy(quantityOnHand: number, capacity: number | null | undefined): BinOccupancy {
  const qty = Number.isFinite(quantityOnHand) ? quantityOnHand : 0;
  if (qty <= 0) return 'empty';
  if (capacity !== null && capacity !== undefined && capacity > 0 && qty >= capacity) return 'full';
  return 'in_use';
}
