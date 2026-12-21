import { Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { Observable, tap } from 'rxjs';
import { GroupEventsService } from './group-events.service';

/** Ghi thành công lên `/order-groups/:id/...` (lấy món, hoàn tất, báo thiếu, phân công…) → báo nhóm đó vừa đổi. */
@Injectable()
export class NotifyGroupChangedInterceptor implements NestInterceptor {
  constructor(private readonly events: GroupEventsService) {}

  // Chức năng: Sau mỗi API ghi trên 1 nhóm (không phải GET) → phát tin nhóm vừa đổi.
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    const id = request.params.id;
    if (request.method === 'GET' || typeof id !== 'string' || id === '') return next.handle();
    return next.handle().pipe(
      tap(() => {
        this.events.notify(id);
      }),
    );
  }
}
