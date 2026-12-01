import { IsOptional, IsString } from 'class-validator';

/**
 * 01/12/2026 — body callback Ahamove (cả đơn hàng, xem developers-stg.ahamove.com/docs/webhook).
 * Chỉ kiểm kiểu các trường OptiPack dùng; Ahamove gửi rất nhiều trường khác nên route dùng pipe
 * riêng không `forbidNonWhitelisted` (như webhook GHN).
 */
export class AhamoveWebhookDto {
  @IsOptional() @IsString({ message: '_id phải là chuỗi' }) _id?: string;
  @IsOptional() @IsString({ message: 'status phải là chuỗi' }) status?: string;
  @IsOptional() @IsString({ message: 'sub_status phải là chuỗi' }) sub_status?: string;
}
