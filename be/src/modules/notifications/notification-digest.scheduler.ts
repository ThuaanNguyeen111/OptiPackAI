import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { User, type UserDocument } from '../users/schemas/user.schema';
import { MailService } from '../mail/mail.service';
import { NotificationsService } from './notifications.service';

/**
 * 16/12/2026 — 08:00 giờ VN mỗi ngày: mỗi người dùng đang hoạt động nhận MỘT email tổng hợp các thông báo
 * mức Cảnh báo / Thông tin chưa đọc trong 24 giờ qua (các mức này không còn gửi email từng cái).
 * Không có thông báo chưa đọc thì không gửi.
 */
@Injectable()
export class NotificationDigestScheduler {
  private readonly logger = new Logger(NotificationDigestScheduler.name);

  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly notificationsService: NotificationsService,
    private readonly mailService: MailService,
  ) {}

  @Cron('0 8 * * *', { name: 'notification-daily-digest', timeZone: 'Asia/Ho_Chi_Minh' })
  async run(): Promise<number> {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    let sent = 0;
    try {
      const users = await this.userModel.find({ is_active: true }).select('_id email name role').lean();
      for (const user of users) {
        const items = await this.notificationsService.unreadDigestFor(user._id.toString(), user.role, since);
        if (items.length === 0) continue;
        await this.mailService.sendNotificationDigest({
          to: user.email,
          name: user.name,
          role: user.role,
          items: items.map((n) => ({
            type: n.type,
            severity: n.severity,
            title: n.title,
            createdAt: n.created_at ?? new Date(),
          })),
        });
        sent += 1;
      }
      if (sent > 0) this.logger.log(`Đã gửi email tổng hợp thông báo cho ${String(sent)} người.`);
    } catch (error: unknown) {
      this.logger.error(`Gửi email tổng hợp thông báo thất bại: ${error instanceof Error ? error.message : String(error)}`);
    }
    return sent;
  }
}
