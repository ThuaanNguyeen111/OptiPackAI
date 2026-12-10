import { UserRole } from '../types/auth'

/** Chỉ Admin được đổi người lấy hàng. Nhân viên kho chỉ nhận việc cho mình. */
export function canReassignPicker(role: UserRole | undefined | null): boolean {
  return role === UserRole.ADMIN
}

export function canClaimUnassignedPick(role: UserRole | undefined | null): boolean {
  return role === UserRole.WAREHOUSE_STAFF
}
