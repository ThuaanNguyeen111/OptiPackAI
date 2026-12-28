import { Injectable, SetMetadata, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { Observable, tap } from 'rxjs';
import { GroupEventsService } from './group-events.service';

const SKIP_GROUP_NOTIFY = 'skipGroupNotify';
/** AOFP-874 — route không phải GET nhưng KHÔNG ghi gì (xem thử, chạy thử): không báo «nhóm vừa đổi». */
export const SkipGroupNotify = (): MethodDecorator => SetMetadata(SKIP_GROUP_NOTIFY, true);

/**
 * Ghi thành công lên `/order-groups/:id/...` (lấy món, hoàn tất, báo thiếu, phân công…) hoặc
 * `/order-groups/:groupId/packing-plan/...` (AOFP-874: tính lại, cấu hình lại, quét, niêm phong…) → báo nhóm đó vừa đổi.
 */
@Injectable()
export class NotifyGroupChangedInterceptor implements NestInterceptor {
  constructor(
    private readonly events: GroupEventsService,
    private readonly reflector: Reflector,
  ) {}

  // Chức năng: Sau mỗi API ghi trên 1 nhóm (không phải GET) → phát tin nhóm vừa đổi.
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    const id = request.params.id ?? request.params.groupId;
    if (request.method === 'GET' || typeof id !== 'string' || id === '') return next.handle();
    if (this.reflector.get<boolean | undefined>(SKIP_GROUP_NOTIFY, context.getHandler())) return next.handle();
    return next.handle().pipe(
      tap(() => {
        this.events.notify(id);
      }),
    );
  }
}
