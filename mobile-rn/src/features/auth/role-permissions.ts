import { UserRole } from './auth-models';

/** Các trang BE cho bật/tắt theo vai trò (`FEATURE_VALUES` trong be/src/common/enums/feature.enum.ts). */
export const ALL_FEATURES = [
  'dashboard',
  'orders',
  'order_groups',
  'returns',
  'order_sync',
  'picking',
  'inventory',
  'packing',
  'packing_procedure',
  'shipping',
  'packaging_rules',
  'packaging_materials',
  'packaging_costs',
  'staff',
  'analytics',
  'history',
] as const;
export type Feature = (typeof ALL_FEATURES)[number];

/** Bản sao `DEFAULT_ROLE_FEATURES` của BE: dùng khi chưa tải được quyền (mất mạng, BE cũ). */
export function defaultFeaturesFor(role: UserRole): Set<string> {
  switch (role) {
    case UserRole.WAREHOUSE_STAFF:
      return new Set(['picking', 'inventory', 'packaging_materials', 'history']);
    case UserRole.PACKAGING_STAFF:
      return new Set(['packing', 'packing_procedure', 'packaging_materials', 'history']);
    case UserRole.SHIPPING_COORDINATOR:
      return new Set(['shipping', 'history']);
    case UserRole.STORE_OWNER:
      return new Set([
        'dashboard',
        'orders',
        'order_groups',
        'returns',
        'order_sync',
        'packaging_rules',
        'packaging_materials',
        'packaging_costs',
        'staff',
        'analytics',
        'history',
      ]);
    case UserRole.ADMIN:
      return new Set(ALL_FEATURES);
  }
}

/** Đọc `{ role, features: [...] }` của `GET /role-permissions/me`. Sai dạng → null. */
export function parseFeatures(response: unknown): Set<string> | null {
  const list = (response as { features?: unknown } | null)?.features;
  if (!Array.isArray(list)) return null;
  return new Set(list.filter((f): f is string => typeof f === 'string'));
}
