import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of, throwError } from 'rxjs';
import type { GroupEventsService } from './group-events.service';
import { NotifyGroupChangedInterceptor, SkipGroupNotify } from './notify-group-changed.interceptor';

function setup(method: string, params: Record<string, string>, handler: () => unknown = () => undefined): {
  notify: jest.Mock;
  interceptor: NotifyGroupChangedInterceptor;
  context: ExecutionContext;
} {
  const notify = jest.fn();
  const interceptor = new NotifyGroupChangedInterceptor({ notify } as unknown as GroupEventsService, new Reflector());
  const context = {
    switchToHttp: () => ({ getRequest: () => ({ method, params }) }),
    getHandler: () => handler,
  } as unknown as ExecutionContext;
  return { notify, interceptor, context };
}

const ok: CallHandler = { handle: () => of({ ok: true }) };

describe('NotifyGroupChangedInterceptor', () => {
  it('ghi thành công lên một nhóm → báo nhóm đó vừa đổi', async () => {
    const { notify, interceptor, context } = setup('POST', { id: 'g1' });
    await lastValueFrom(interceptor.intercept(context, ok));
    expect(notify).toHaveBeenCalledWith('g1');
  });

  it('đọc (GET) hoặc route không có :id thì không báo', async () => {
    const get = setup('GET', { id: 'g1' });
    await lastValueFrom(get.interceptor.intercept(get.context, ok));
    const list = setup('POST', {});
    await lastValueFrom(list.interceptor.intercept(list.context, ok));
    expect(get.notify).not.toHaveBeenCalled();
    expect(list.notify).not.toHaveBeenCalled();
  });

  it('AOFP-874 — route kế hoạch đóng gói dùng :groupId cũng báo; route đánh dấu SkipGroupNotify (xem thử) thì không', async () => {
    const plan = setup('POST', { groupId: 'g2' });
    await lastValueFrom(plan.interceptor.intercept(plan.context, ok));
    expect(plan.notify).toHaveBeenCalledWith('g2');

    class Routes {
      @SkipGroupNotify()
      preview(): string {
        return 'xem thử';
      }
    }
    const preview = setup('POST', { groupId: 'g2' }, Object.getOwnPropertyDescriptor(Routes.prototype, 'preview')?.value as () => string);
    await lastValueFrom(preview.interceptor.intercept(preview.context, ok));
    expect(preview.notify).not.toHaveBeenCalled();
  });

  it('ghi lỗi (409…) thì không báo', async () => {
    const { notify, interceptor, context } = setup('POST', { id: 'g1' });
    const failing: CallHandler = { handle: () => throwError(() => new Error('409')) };
    await expect(lastValueFrom(interceptor.intercept(context, failing))).rejects.toThrow('409');
    expect(notify).not.toHaveBeenCalled();
  });
});
