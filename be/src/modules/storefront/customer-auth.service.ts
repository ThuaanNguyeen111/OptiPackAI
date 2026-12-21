import { SF_ERROR_CODES, sfError } from './storefront.errors';
import { ConflictException, Injectable, Logger, Optional, UnauthorizedException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { InjectModel } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { Model } from 'mongoose';
import { requireEnv } from '../../common/utils/env.util';
import { Customer, CustomerDocument } from './schemas/storefront.schema';
import { InjectStoreCode } from './store-collections';
import { LoginCustomerDto, RegisterCustomerDto } from './dto/storefront.dto';
import { hashToken } from '../../common/utils/hash.util';
import { MailService } from '../mail/mail.service';
import { storefrontIdentity } from './storefront-identity';
import { buildCustomerPasswordResetEmail } from './storefront-customer-mail';

/** 16/12/2026 — hạn link đặt lại mật khẩu, bằng OptiPack (auth.service.ts PASSWORD_RESET_WINDOW_MINUTES). */
export const CUSTOMER_PASSWORD_RESET_MINUTES = 30;

@Injectable()
export class CustomerAuthService {
  private readonly logger = new Logger(CustomerAuthService.name);
  constructor(@InjectModel(Customer.name) private readonly customerModel: Model<CustomerDocument>, private readonly jwt: JwtService, private readonly config: ConfigService, @InjectStoreCode() private readonly store: string, @Optional() private readonly mail?: MailService) {}
  private profile(customer: CustomerDocument) { return { id: customer.id, name: customer.name, email: customer.email, phone: customer.phone }; }
  private token(customer: CustomerDocument) { return this.jwt.sign({ sub: customer.id, email: customer.email, type: 'customer', store: this.store }, { secret: requireEnv(this.config.get<string>('jwt.accessSecret'), 'JWT_ACCESS_SECRET'), expiresIn: '30d' /* 21/12/2026 — Thuận chốt giữ đăng nhập khách 30 ngày (trước 7 ngày) */ }); }
  async register(dto: RegisterCustomerDto) { const email = dto.email.toLowerCase().trim(); if (await this.customerModel.exists({ email })) throw new ConflictException(sfError(SF_ERROR_CODES.EMAIL_IN_USE, 'Email đã được đăng ký')); const customer = await this.customerModel.create({ name: dto.name.trim(), email, password_hash: await bcrypt.hash(dto.password, 12), phone: dto.phone ?? '' }); return { customer: this.profile(customer), access_token: this.token(customer) }; }
  async login(dto: LoginCustomerDto) { const customer = await this.customerModel.findOne({ email: dto.email.toLowerCase().trim(), is_active: true }); if (!customer || !(await bcrypt.compare(dto.password, customer.password_hash))) throw new UnauthorizedException(sfError(SF_ERROR_CODES.INVALID_CREDENTIALS, 'Email hoặc mật khẩu không đúng')); customer.last_login_at = new Date(); await customer.save(); return { customer: this.profile(customer), access_token: this.token(customer) }; }
  async profileById(id: string) { return this.profile(await this.findById(id)); }
  async findById(id: string) { const customer = await this.customerModel.findOne({ _id: id, is_active: true }); if (!customer) throw new UnauthorizedException(sfError(SF_ERROR_CODES.ACCOUNT_INACTIVE, 'Tài khoản không còn hoạt động')); return customer; }

  //!=============================================
  // 16/12/2026 — QUÊN / ĐẶT LẠI / ĐỔI MẬT KHẨU, cùng cách OptiPack (auth.service.ts):
  //  - quên: luôn trả CÙNG một câu dù email có hay không (chống dò email); token ngẫu nhiên 32 byte,
  //    DB chỉ giữ hash, hạn 30 phút, dùng 1 lần; email gửi link <website>/auth/reset-password?token=…
  //  - đặt lại / đổi: ghi `password_changed_at` → mọi phiên cũ (cookie JWT 7 ngày) bị từ chối ở
  //    customer-jwt.strategy.ts = đăng xuất mọi nơi. Đổi mật khẩu cấp cookie mới cho phiên đang dùng.
  //!=============================================
  async forgotPassword(email: string): Promise<{ message: string }> {
    const genericMessage = { message: 'Nếu email đã đăng ký, hướng dẫn đặt lại mật khẩu đã được gửi tới hộp thư của bạn.' };
    const customer = await this.customerModel.findOne({ email: email.toLowerCase().trim(), is_active: true });
    if (!customer) return genericMessage;
    const rawToken = randomBytes(32).toString('hex');
    await this.customerModel.updateOne(
      { _id: customer._id },
      { $set: { password_reset_token_hash: hashToken(rawToken), password_reset_expires_at: new Date(Date.now() + CUSTOMER_PASSWORD_RESET_MINUTES * 60_000) } },
    );
    const identity = storefrontIdentity(this.store);
    const mail = buildCustomerPasswordResetEmail({
      storeCode: this.store,
      storeName: identity.name,
      customerName: customer.name,
      resetUrl: `${identity.url}/auth/reset-password?token=${rawToken}`,
      expiresInMinutes: CUSTOMER_PASSWORD_RESET_MINUTES,
    });
    if (this.mail) void this.mail.sendStorefrontEmail({ to: customer.email, storeName: identity.name, ...mail });
    else this.logger.warn('Chưa có MailService — không gửi được email đặt lại mật khẩu.');
    return genericMessage;
  }

  async resetPassword(token: string, newPassword: string): Promise<{ message: string }> {
    const now = new Date();
    // Lùi về đầu giây như changePassword: đăng nhập lại ngay trong cùng giây vẫn hợp lệ.
    const changedAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
    const updated = await this.customerModel.findOneAndUpdate(
      { password_reset_token_hash: hashToken(token), password_reset_expires_at: { $gt: now }, is_active: true },
      { $set: { password_hash: await bcrypt.hash(newPassword, 12), password_changed_at: changedAt, password_reset_token_hash: null, password_reset_expires_at: null } },
    );
    if (!updated) throw new UnauthorizedException(sfError(SF_ERROR_CODES.RESET_TOKEN_INVALID, 'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.'));
    return { message: 'Đặt lại mật khẩu thành công. Vui lòng đăng nhập lại.' };
  }

  /** Trả token mới cho phiên đang dùng (controller đặt lại cookie); mọi phiên khác bị đăng xuất. */
  async changePassword(customerId: string, currentPassword: string, newPassword: string): Promise<{ access_token: string }> {
    const customer = await this.findById(customerId);
    if (!(await bcrypt.compare(currentPassword, customer.password_hash))) {
      throw new UnauthorizedException(sfError(SF_ERROR_CODES.CURRENT_PASSWORD_INVALID, 'Mật khẩu hiện tại không đúng'));
    }
    customer.password_hash = await bcrypt.hash(newPassword, 12);
    // Lùi về đầu giây: token mới cấp ngay sau đây có `iat` (tính theo giây) không nhỏ hơn mốc này.
    customer.password_changed_at = new Date(Math.floor(Date.now() / 1000) * 1000);
    customer.password_reset_token_hash = null;
    customer.password_reset_expires_at = null;
    await customer.save();
    return { access_token: this.token(customer) };
  }
}
