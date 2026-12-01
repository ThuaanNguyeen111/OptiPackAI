/** `role` BE là **số** (be/src/common/enums/user-role.enum.ts). */
export const UserRole = {
  STORE_OWNER: 0,
  WAREHOUSE_STAFF: 1,
  PACKAGING_STAFF: 2,
  SHIPPING_COORDINATOR: 3,
  ADMIN: 4,
} as const;
// Cùng tên giá trị + kiểu (thay cho enum): `UserRole.ADMIN` và `role: UserRole`.
// eslint-disable-next-line @typescript-eslint/no-redeclare
export type UserRole = (typeof UserRole)[keyof typeof UserRole];

export const ROLE_LABELS: Record<UserRole, string> = {
  0: 'Chủ shop',
  1: 'Nhân viên kho',
  2: 'Nhân viên đóng gói',
  3: 'Điều phối giao hàng',
  4: 'Quản trị viên',
};

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  onLeave: boolean;
};

function isRole(v: unknown): v is UserRole {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 4;
}

/** Đọc `GET /users/me`. Thiếu role → ném lỗi (không đoán quyền). */
export function parseUser(json: unknown): CurrentUser {
  const d = (json ?? {}) as Record<string, unknown>;
  if (!isRole(d.role)) throw new Error('Thiếu role trong hồ sơ người dùng');
  const str = (...keys: string[]): string => {
    for (const k of keys) if (typeof d[k] === 'string') return d[k];
    return '';
  };
  return {
    id: str('id', '_id'),
    name: str('name') || 'Người dùng',
    email: str('email'),
    role: d.role,
    onLeave: d.on_leave === true || d.onLeave === true,
  };
}

export function tryParseUser(raw: string | null): CurrentUser | null {
  if (!raw) return null;
  try {
    return parseUser(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Kết quả đăng nhập: thành công, hoặc cần thêm mã MFA. */
export type LoginOutcome =
  | { kind: 'success'; mustChangePassword: boolean }
  /** `challenge` chỉ có khi đăng nhập bằng Google (gửi kèm mã ở `POST /auth/google/mfa`). */
  | { kind: 'mfa'; challenge: string | null };
