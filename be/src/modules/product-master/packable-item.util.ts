import type { PackableItem } from '../../common/interfaces/packaging.interface';
import type { ProductMaster } from './schemas/product-master.schema';

/** Phần hồ sơ đóng gói của SKU mà bộ giải cần. */
export type PackagingProfileFields = Pick<
  ProductMaster,
  | 'packaging_profile_status'
  | 'is_fragile'
  | 'dimension'
  | 'orientation_rule'
  | 'max_stack_load_kg'
  | 'product_category'
  | 'model_id'
  | 'zip_bag_code'
  | 'zip_bag_folded'
  | 'can_fold_in_half'
  | 'outer_requirement'
  | 'has_brand_box'
  | 'compressible_pct'
  | 'has_sharp_edges'
>;

/**
 * Hồ sơ đóng gói của 1 SKU → món đầu vào của bộ giải. Trả null khi hồ sơ chưa được kho xác nhận hoặc thiếu số đo / độ nhạy:
 * KHÔNG thay số đo thiếu bằng số mặc định. Dùng chung cho kế hoạch thật (order-groups) và ước tính chạy thử (AOFP-763).
 */
export function packableItemOf(sku: string, quantity: number, product: Partial<PackagingProfileFields> | null | undefined): PackableItem | null {
  const dimension = product?.dimension;
  if (
    product?.packaging_profile_status !== 'ready' ||
    product.is_fragile === undefined ||
    dimension?.package_length_cm === undefined ||
    dimension.package_width_cm === undefined ||
    dimension.package_height_cm === undefined ||
    dimension.package_weight_kg === undefined
  ) {
    return null;
  }
  return {
    sku,
    quantity,
    length_cm: dimension.package_length_cm,
    width_cm: dimension.package_width_cm,
    height_cm: dimension.package_height_cm,
    weight_kg: dimension.package_weight_kg,
    is_fragile: product.is_fragile,
    orientation_rule: product.orientation_rule ?? 'any',
    max_stack_load_kg: product.max_stack_load_kg ?? null,
    product_category: product.product_category ?? null,
    model_id: product.model_id ?? null,
    zip_bag_code: product.zip_bag_code ?? null,
    zip_bag_folded: product.zip_bag_folded ?? false,
    can_fold_in_half: product.can_fold_in_half ?? false,
    outer_requirement: product.outer_requirement ?? null,
    ...(product.has_brand_box ? { has_brand_box: true } : {}),
    ...(product.compressible_pct ? { compressible_pct: product.compressible_pct } : {}),
    ...(product.has_sharp_edges ? { has_sharp_edges: true } : {}),
  };
}
