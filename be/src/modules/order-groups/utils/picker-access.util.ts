import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../common/exceptions/app-exception';
import { ORD_GROUP_ERROR_CODES } from '../order-groups.errors';
import type { OrderGroup } from '../schemas/order-group.schema';
import { PICKING_WORKLOAD_STATUSES } from '../staff-assignment.service';

/**
 * Nhân viên kho chỉ xem / làm nhóm giao cho mình.
 * `view`: thêm nhóm còn ở bước lấy hàng mà chưa có người (để «Nhận việc»). `act`: phải nhận việc trước.
 */
export function assertPickerOwnsGroup(
  group: Pick<OrderGroup, 'assigned_staff_id' | 'fulfillment_status'> & { _id: { toString(): string } },
  pickerId: string,
  mode: 'view' | 'act',
): void {
  const ownerId = group.assigned_staff_id?.toString();
  if (ownerId === pickerId) return;
  const groupId = group._id.toString();
  if (!ownerId && PICKING_WORKLOAD_STATUSES.includes(group.fulfillment_status)) {
    if (mode === 'view') return;
    throw new AppException(
      ORD_GROUP_ERROR_CODES.CLAIM_REQUIRED,
      'Nhóm đơn này chưa có người lấy. Bấm «Nhận việc» trước khi lấy hàng.',
      HttpStatus.FORBIDDEN,
      { groupId },
    );
  }
  throw new AppException(ORD_GROUP_ERROR_CODES.NOT_ASSIGNED_TO_YOU, 'Nhóm đơn này không giao cho bạn.', HttpStatus.FORBIDDEN, {
    groupId,
  });
}
