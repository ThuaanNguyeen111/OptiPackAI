import { Controller, Sse, UseGuards, type MessageEvent } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Observable } from 'rxjs';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Features } from '../role-permissions/feature-scope';
import { GroupEventsService } from './group-events.service';

@ApiTags('Order Groups')
@ApiBearerAuth()
@Features('order_groups', 'picking', 'packing', 'shipping')
@Controller('realtime')
@UseGuards(JwtAuthGuard)
export class GroupEventsController {
  constructor(private readonly events: GroupEventsService) {}

  // Chức năng: API SSE /realtime/order-groups: đẩy tin «nhóm đơn vừa đổi» cho web / app đang mở.
  @Sse('order-groups')
  @SkipThrottle()
  @ApiOperation({
    summary:
      'Luồng sự kiện (text/event-stream): `event: group` mỗi khi một nhóm đơn vừa đổi (data JSON `{ group_id, at }`), `event: ping` mỗi 25 s. Màn đang mở nhóm đó tự tải lại nhóm.',
  })
  orderGroups(): Observable<MessageEvent> {
    return this.events.stream();
  }
}
