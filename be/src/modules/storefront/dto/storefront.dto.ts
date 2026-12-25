import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsEmail, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';

/**
 * 07/12/2026 — chuẩn hoá SĐT VN trước khi kiểm: bỏ dấu cách / chấm / gạch / ngoặc, đổi "+84" / "84" đầu số thành "0".
 * VD "+84 912 345 678" → "0912345678"; "84912345678" → "0912345678"; "0912.345.678" → "0912345678". Không phải chuỗi → giữ nguyên.
 */
export function normalizeVnPhone(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const digits = value.trim().replace(/[\s.\-()]/g, '');
  if (/^\+?84\d{9}$/.test(digits)) return `0${digits.replace(/^\+?84/, '')}`;
  return digits;
}
const NormalizeVnPhone = (): PropertyDecorator => Transform(({ value }: { value: unknown }) => normalizeVnPhone(value));

export class RegisterCustomerDto {
  @IsString() @IsNotEmpty() @MaxLength(100, { message: 'Họ tên tối đa 100 ký tự.' }) name!: string;
  @IsEmail() email!: string;
  @IsString() @MinLength(8) password!: string;
  // 07/12/2026 (rà nhập bậy 10.13) — SĐT vẫn không bắt buộc (bỏ trống / chuỗi rỗng = không có); nhập thì cùng mẫu với địa chỉ giao hàng.
  @NormalizeVnPhone() // 07/12/2026 — nhận cả "+84 912 345 678"
  @ValidateIf((o: { phone?: unknown }) => o.phone !== undefined && o.phone !== null && o.phone !== '')
  @Matches(/^0\d{9}$/, { message: 'Số điện thoại phải gồm 10 số và bắt đầu bằng 0 (VD 0912345678).' })
  phone?: string;
}
export class LoginCustomerDto { @IsEmail() email!: string; @IsString() password!: string; }
// 16/12/2026 — quên / đặt lại / đổi mật khẩu khách. Mật khẩu mới cùng luật lúc đăng ký (tối thiểu 8 ký tự — Thuận chốt).
export class CustomerForgotPasswordDto { @IsEmail({}, { message: 'Email không hợp lệ' }) email!: string; }
export class CustomerResetPasswordDto {
  @IsString() @IsNotEmpty({ message: 'Liên kết đặt lại mật khẩu không hợp lệ' }) token!: string;
  @IsString() @MinLength(8, { message: 'Mật khẩu mới phải từ 8 ký tự trở lên' }) @MaxLength(128) new_password!: string;
}
export class CustomerChangePasswordDto {
  @IsString() @IsNotEmpty({ message: 'Vui lòng nhập mật khẩu hiện tại' }) current_password!: string;
  @IsString() @MinLength(8, { message: 'Mật khẩu mới phải từ 8 ký tự trở lên' }) @MaxLength(128) new_password!: string;
}
export class AddCartItemDto { @IsString() @IsNotEmpty() variant_id!: string; @IsInt() @Min(1) quantity!: number; }
export class SyncCartDto { @ValidateNested({ each: true }) @Type(() => AddCartItemDto) items!: AddCartItemDto[]; }
export class CheckoutItemDto { @IsString() @IsNotEmpty() variant_id!: string; @IsInt() @Min(1) quantity!: number; }
// 22/10/2026 — khớp yêu cầu GHN (tạo vận đơn): tên ≤ 100 ký tự, SĐT di động VN 10 số bắt đầu bằng 0,
// địa chỉ ≤ 255 ký tự. Website chỉ còn địa chỉ MỚI 2 cấp (tỉnh + phường) — GHN nhận `is_new_to_address`.
export class ShippingAddressDto {
  @IsString() @IsNotEmpty() @MaxLength(100) recipient_name!: string;
  @NormalizeVnPhone() @Matches(/^0\d{9}$/, { message: 'Số điện thoại phải gồm 10 số và bắt đầu bằng 0 (VD 0912345678).' }) phone!: string; // 07/12/2026 — nhận cả +84
  @IsString() @IsNotEmpty() @MaxLength(100, { message: 'Tỉnh/thành tối đa 100 ký tự.' }) province!: string; // 07/12/2026 (10.13) khớp DeliveryOptionsQueryDto
  // Hệ thống mới sau sáp nhập bỏ cấp quận/huyện; địa chỉ cũ vẫn gửi field này.
  @IsOptional() @IsString() district?: string;
  @IsString() @IsNotEmpty() @MaxLength(120, { message: 'Phường/xã tối đa 120 ký tự.' }) ward!: string;
  @IsString() @IsNotEmpty() @MaxLength(255) address_line!: string;
}
export class CheckoutDto {
  @ValidateNested({ each: true }) @Type(() => CheckoutItemDto) items!: CheckoutItemDto[];
  @ValidateNested() @Type(() => ShippingAddressDto) shipping_address!: ShippingAddressDto;
  @IsIn(['cod']) payment_method!: 'cod';
  @IsOptional() @IsString() @MaxLength(500, { message: 'Ghi chú giao hàng tối đa 500 ký tự.' }) customer_note?: string; // 07/12/2026 (10.13)
  @IsOptional() @IsString() @IsNotEmpty() client_order_id?: string;
  /** 29/10/2026 — `standard` (mặc định) | `express` (giao hỏa tốc, chỉ khi đủ điều kiện — xem GET /storefront/delivery-options). */
  @IsOptional() @IsIn(['standard', 'express']) delivery_option?: 'standard' | 'express';
  /** 25/12/2026 — phí ship khách đang thấy; khác giá hãng vừa báo → 409 để khách xem lại. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) quoted_shipping_fee?: number;
}

/** 29/10/2026 — hỏi các cách giao + phí cho địa chỉ + giá trị giỏ hiện tại. */
export class DeliveryOptionsQueryDto {
  @IsOptional() @IsString() @MaxLength(100) province?: string;
  @IsOptional() @IsString() @MaxLength(120) ward?: string;
  /** 01/12/2026 — số nhà, tên đường: Ahamove tính phí hỏa tốc theo quãng đường. */
  @IsOptional() @IsString() @MaxLength(255) street?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) subtotal?: number;
  /** 25/12/2026 — giỏ hàng "variantId:số lượng,…" để GHN tính theo cân nặng, kích thước. */
  @IsOptional() @IsString() @MaxLength(4000) items?: string;
}

/** 29/10/2026 — Admin AURELLE lưu danh sách phường được giao hỏa tốc (tên phường kiểu mới, TP.HCM). */
export class UpdateExpressWardsDto {
  @ArrayMinSize(1) @ArrayMaxSize(500) @IsString({ each: true }) @IsNotEmpty({ each: true }) @MaxLength(120, { each: true }) wards!: string[];
}

/** Trả lời về phần hàng bị mất: resend = gửi lại; decline = không nhận nữa. */
export class AnswerLostParcelDto { @IsIn(['resend', 'decline']) decision!: 'resend' | 'decline'; }
export class CancelOrderDto { @IsOptional() @IsString() @MaxLength(300) reason?: string; }

export class StorefrontReturnItemDto {
  @IsString() @IsNotEmpty() sku!: string;
  @IsInt() @Min(1) quantity!: number;
  @IsIn(['defective', 'wrong_item', 'not_as_described', 'size_not_fit', 'changed_mind', 'other']) reason_code!: string;
}
export class CreateStorefrontReturnDto {
  /** `exchange` = đổi lấy đúng sản phẩm đã mua, chỉ khi lỗi thuộc về cửa hàng. */
  @IsIn(['return_refund', 'exchange']) type!: 'return_refund' | 'exchange';
  @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => StorefrontReturnItemDto) items!: StorefrontReturnItemDto[];
  @IsOptional() @IsString() @MaxLength(500) customer_note?: string;
}
