import { UserRole } from '../enums/user-role.enum';

/** 25/12/2026 — tiền lỗ, phí ship hoàn, tiền bồi thường, giá nhập: chỉ Admin và Chủ cửa hàng được nhận từ API. */
export const MONEY_ROLES: readonly UserRole[] = [UserRole.ADMIN, UserRole.STORE_OWNER];

export function canSeeMoney(role: UserRole | null | undefined): boolean {
  return role !== null && role !== undefined && MONEY_ROLES.includes(role);
}
