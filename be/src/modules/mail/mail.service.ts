import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { requireEnv } from '../../common/utils/env.util';
import {
  accountLockedTemplate,
  mfaDisabledTemplate,
  mfaEnabledTemplate,
  passwordResetTemplate,
  welcomeTempPasswordTemplate,
} from './mail.templates';
import { DEFAULT_MAIL_LOGO_URL } from './mail-layout';
import { notificationDigestTemplate, notificationEmailTemplate, type DigestItem, type NotificationEmailDetails } from './notification-email';
import type { UserRole } from '../../common/enums/user-role.enum';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter;
  private readonly fromName: string;
  private readonly fromAddress: string;
  private readonly frontendUrl: string;
  private readonly logoUrl: string;

 
  constructor(private readonly configService: ConfigService) {
    this.fromName = this.configService.get<string>('mail.fromName', 'OptiPackAI');
    this.frontendUrl = this.configService.get<string>('mail.frontendUrl', 'http://localhost:5173');
    this.logoUrl = this.configService.get<string>('mail.logoUrl', DEFAULT_MAIL_LOGO_URL);

    const host = requireEnv(this.configService.get<string>('mail.host'), 'MAIL_HOST');
    const port = this.configService.get<number>('mail.port', 587);
    const secure = this.configService.get<boolean>('mail.secure', false);
    const user = requireEnv(this.configService.get<string>('mail.user'), 'MAIL_USER');
    const password = requireEnv(this.configService.get<string>('mail.password'), 'MAIL_PASSWORD');

    this.fromAddress = this.configService.get<string>('mail.fromAddress') ?? user;

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass: password },
    });
  }

  //!=============================================
  // KHÔNG throw lỗi ra ngoài nếu gửi mail thất bại — nghiệp vụ chính
  // (tạo tài khoản, đổi mật khẩu...) KHÔNG được phép fail chỉ vì SMTP server
  // tạm thời lag/down. Chỉ log lại để Admin biết mà kiểm tra thêm.
  //!=============================================
  private async send(to: string, subject: string, html: string, fromName: string = this.fromName): Promise<void> {
    try {
      await this.transporter.sendMail({
        from: `"${fromName.replace(/"/g, '')}" <${this.fromAddress}>`,
        to,
        subject,
        html,
      });
    } catch (err: unknown) {

      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Gửi email thất bại tới ${to}: ${message}`);
    }
  }

  /**
   * 16/12/2026 — email gửi khách website (AURELLE, Chợ Phiên…): cùng hộp thư gửi, tên người gửi = tên shop.
   * Nội dung dựng sẵn ở storefront-customer-mail.ts. Lỗi chỉ log như các email khác.
   */
  async sendStorefrontEmail(params: { to: string; storeName: string; subject: string; html: string }): Promise<void> {
    await this.send(params.to, params.subject, params.html, params.storeName);
  }

  async sendWelcomeTempPassword(params: {
    to: string;
    name: string;
    temporaryPassword: string;
    /** created = tài khoản mới (mặc định); reset = Admin cấp lại mật khẩu tạm. */
    reason?: 'created' | 'reset';
  }): Promise<void> {
    const { subject, html } = welcomeTempPasswordTemplate({
      name: params.name,
      email: params.to,
      temporaryPassword: params.temporaryPassword,
      loginUrl: `${this.frontendUrl}/login`,
      reason: params.reason,
      logoUrl: this.logoUrl,
    });
    await this.send(params.to, subject, html);
  }

  async sendPasswordReset(params: {
    to: string;
    name: string;
    resetToken: string;
    expiresInMinutes: number;
  }): Promise<void> {
    const { subject, html } = passwordResetTemplate({
      name: params.name,
      resetUrl: `${this.frontendUrl}/reset-password?token=${params.resetToken}`,
      expiresInMinutes: params.expiresInMinutes,
      logoUrl: this.logoUrl,
    });
    await this.send(params.to, subject, html);
  }

  async sendAccountLocked(params: { to: string; name: string }): Promise<void> {
    const { subject, html } = accountLockedTemplate({ name: params.name, logoUrl: this.logoUrl });
    await this.send(params.to, subject, html);
  }

  async sendMfaEnabled(params: { to: string; name: string }): Promise<void> {
    const { subject, html } = mfaEnabledTemplate({ name: params.name, logoUrl: this.logoUrl });
    await this.send(params.to, subject, html);
  }

  async sendMfaDisabled(params: { to: string; name: string }): Promise<void> {
    const { subject, html } = mfaDisabledTemplate({ name: params.name, logoUrl: this.logoUrl });
    await this.send(params.to, subject, html);
  }

  /**
   * Email cho hệ thống thông báo (notifications/).
   * 16/12/2026 — dựng theo khung chung (notification-email.ts): nhãn mức độ, tiêu đề, thông tin chính,
   * bảng chi tiết, việc cần làm, nút mở đúng trang web nhân viên (cùng đường dẫn với chuông thông báo).
   */
  async sendNotificationEmail(params: {
    to: string;
    type: string;
    severity: string;
    title: string;
    message: string;
    relatedEntityType?: string | null;
    relatedEntityId?: string | null;
    details?: NotificationEmailDetails;
    recipientRole?: UserRole | null;
    occurredAt?: Date;
  }): Promise<void> {
    const { subject, html } = notificationEmailTemplate({
      type: params.type,
      severity: params.severity,
      title: params.title,
      message: params.message,
      relatedEntityType: params.relatedEntityType,
      relatedEntityId: params.relatedEntityId,
      details: params.details,
      recipientRole: params.recipientRole,
      frontendUrl: this.frontendUrl,
      occurredAt: params.occurredAt ?? new Date(),
      logoUrl: this.logoUrl,
    });
    await this.send(params.to, subject, html);
  }

  /** 16/12/2026 — email tổng hợp 08:00 (NotificationDigestScheduler). */
  async sendNotificationDigest(params: { to: string; name: string; role?: UserRole | null; items: DigestItem[] }): Promise<void> {
    const { subject, html } = notificationDigestTemplate({
      name: params.name,
      recipientRole: params.role,
      items: params.items,
      frontendUrl: this.frontendUrl,
      sentAt: new Date(),
      logoUrl: this.logoUrl,
    });
    await this.send(params.to, subject, html);
  }
}
