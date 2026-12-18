import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import type { GroupEventsService } from './group-events.service';
import { NotifyGroupChangedInterceptor } from './notify-group-changed.interceptor';

function setup(method: string, params: Record<string, string>): {
  notify: jest.Mock;
  interceptor: NotifyGroupChangedInterceptor;
  context: ExecutionContext;
} {
  const notify = jest.fn();
  const interceptor = new NotifyGroupChangedInterceptor({ notify } as unknown as GroupEventsService);
  const context = {
    switchToHttp: () => ({ getRequest: () => ({ method, params }) }),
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

  it('ghi lỗi (409…) thì không báo', async () => {
    const { notify, interceptor, context } = setup('POST', { id: 'g1' });
    const failing: CallHandler = { handle: () => throwError(() => new Error('409')) };
    await expect(lastValueFrom(interceptor.intercept(context, failing))).rejects.toThrow('409');
    expect(notify).not.toHaveBeenCalled();
  });
});
