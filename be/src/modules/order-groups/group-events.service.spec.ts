import type { MessageEvent } from '@nestjs/common';
import type { RedisCacheService } from '../../common/redis/redis-cache.service';
import { GROUP_EVENTS_CHANNEL, GROUP_EVENTS_PING_MS, GroupEventsService } from './group-events.service';

describe('GroupEventsService', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('notify đẩy { group_id } lên kênh Redis; stream chuyển tiếp, giữ kết nối bằng ping, ngắt thì thôi nghe', () => {
    jest.useFakeTimers();
    let deliver: (message: string) => void = () => undefined;
    const off = jest.fn();
    const redis = {
      publish: jest.fn().mockResolvedValue(undefined),
      subscribe: jest.fn((_channel: string, handler: (message: string) => void) => {
        deliver = handler;
        return off;
      }),
    };
    const service = new GroupEventsService(redis as unknown as RedisCacheService);

    service.notify('g1');
    const [channel, raw] = redis.publish.mock.calls[0] as [string, string];
    expect(channel).toBe(GROUP_EVENTS_CHANNEL);
    expect(JSON.parse(raw)).toMatchObject({ group_id: 'g1' });

    const seen: MessageEvent[] = [];
    const sub = service.stream().subscribe((event) => seen.push(event));
    deliver(raw);
    jest.advanceTimersByTime(GROUP_EVENTS_PING_MS);
    expect(seen.map((event) => event.type)).toEqual(['group', 'ping']);

    sub.unsubscribe();
    expect(off).toHaveBeenCalled();
    jest.advanceTimersByTime(GROUP_EVENTS_PING_MS);
    expect(seen).toHaveLength(2);
  });

  it('Redis lỗi khi đẩy tin không làm hỏng thao tác', async () => {
    const redis = { publish: jest.fn().mockRejectedValue(new Error('down')) };
    const service = new GroupEventsService(redis as unknown as RedisCacheService);
    expect(() => {
      service.notify('g1');
    }).not.toThrow();
    await Promise.resolve();
  });
});
