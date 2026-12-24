import { UserRole } from '../enums/user-role.enum';

/** 25/12/2026 — tiền lỗ, phí ship hoàn, tiền bồi thường: chỉ Admin và Chủ cửa hàng được nhận từ API. */
export function canSeeMoney(role: UserRole | null | undefined): boolean {
  return role === UserRole.ADMIN || role === UserRole.STORE_OWNER;
}
