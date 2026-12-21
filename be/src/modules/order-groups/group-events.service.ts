import { Injectable, Logger, type MessageEvent } from '@nestjs/common';
import { Observable } from 'rxjs';
import { RedisCacheService } from '../../common/redis/redis-cache.service';

export const GROUP_EVENTS_CHANNEL = 'order-group-events';
/** Proxy (Cloudflare, nginx) cắt kết nối im lặng lâu: gửi nhịp giữ kết nối. */
export const GROUP_EVENTS_PING_MS = 25_000;

/** Chỉ báo nhóm nào vừa đổi; màn đang mở tự tải lại nhóm đó (không đẩy dữ liệu nghiệp vụ qua kênh này). */
export interface GroupChangedEvent {
  group_id: string;
  at: string;
}

/** Báo «nhóm đơn vừa đổi» cho web/app đang mở, để lấy hàng trên máy này thì máy kia thấy ngay. */
@Injectable()
export class GroupEventsService {
  private readonly logger = new Logger(GroupEventsService.name);

  constructor(private readonly redis: RedisCacheService) {}

  // Chức năng: Phát tin «nhóm X vừa đổi» qua Redis pub/sub.
  notify(groupId: string): void {
    const event: GroupChangedEvent = { group_id: groupId, at: new Date().toISOString() };
    // Tin đẩy là phụ: Redis lỗi thì màn vẫn tự hỏi lại định kỳ, không chặn nghiệp vụ.
    this.redis.publish(GROUP_EVENTS_CHANNEL, JSON.stringify(event)).catch((err: unknown) => {
      this.logger.warn(`Không đẩy được tin nhóm ${groupId}: ${err instanceof Error ? err.message : String(err)}`);
    });
  }

  // Chức năng: Luồng nghe tin nhóm đổi từ Redis cho SSE, kèm nhịp giữ kết nối 25 giây.
  stream(): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      const off = this.redis.subscribe(GROUP_EVENTS_CHANNEL, (raw) => {
        subscriber.next({ type: 'group', data: raw });
      });
      const ping = setInterval(() => {
        subscriber.next({ type: 'ping', data: '' });
      }, GROUP_EVENTS_PING_MS);
      return () => {
        off();
        clearInterval(ping);
      };
    });
  }
}
