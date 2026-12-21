import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { OrderGroup, OrderGroupDocument } from './schemas/order-group.schema';
import { User, UserDocument } from '../users/schemas/user.schema';
import { UserRole } from '../../common/enums/user-role.enum';
import { GroupFulfillmentStatus } from './enums/group-fulfillment-status.enum';
import { STAFF_ASSIGNMENT_ERROR_CODES } from './staff-assignment.errors';
import { AppException } from '../../common/exceptions/app-exception';
import { isOnLeave, notOnLeaveFilter } from '../users/utils/on-leave.util';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/enums/notification-type.enum';

/**
 * "việc" của người LẤY HÀNG = nhóm còn ở bước lấy hàng.
 * Không đếm nhóm đã qua bước lấy (picked / chờ chấp nhận / đang đóng / packed / shipped),
 * nên người lấy nhanh không bị coi là bận nhất khi đã rảnh tay. Nhóm bị trả
 * về lấy hàng (`back-to-picking` → `picking`) tự được tính lại cho đúng người.
 */
export const PICKING_WORKLOAD_STATUSES: GroupFulfillmentStatus[] = [
  GroupFulfillmentStatus.AWAITING_PACKAGING,
  GroupFulfillmentStatus.PICKING,
  GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
];

/**
 * ===================================================================
 * staff-assignment.service.ts
 * ===================================================================
 * Thuật toán AUTO = Least-Busy (ít việc nhất), có tie-break theo
 * assigned_at cũ nhất — ĐÃ NGHIÊN CỨU so sánh với round-robin/random,
 * chọn Least-Busy vì công bằng thực tế hơn (không phụ thuộc thứ tự
 * cố định, tính tới khối lượng công việc THẬT đang có).
 *
 * Đổi người (gán tay / auto đè người cũ) chỉ Admin.
 * Warehouse Staff chỉ nhận việc cho chính mình khi nhóm chưa có người.
 * assignment_type vẫn phân biệt 'auto' vs 'manual'.
 * ===================================================================
 */
@Injectable()
export class StaffAssignmentService {
  private readonly logger = new Logger(StaffAssignmentService.name);

  constructor(
    @InjectModel(OrderGroup.name) private readonly orderGroupModel: Model<OrderGroupDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly notificationsService: NotificationsService,
  ) {}

  // Chức năng: Danh sách Warehouse Staff kèm số việc đang giữ và trạng thái nghỉ phép (menu chọn người).
  async listStaffWithWorkload(
    role: UserRole = UserRole.WAREHOUSE_STAFF,
    search?: string,
  ): Promise<{ staffId: string; fullName: string; email: string; activeWorkload: number; onLeave: boolean; onLeaveUntil: Date | null }[]> {
    const filter: Record<string, unknown> = { role, is_active: true };
    // Tìm theo tên/email — user yêu cầu "search staff".
    // Regex escape ký tự đặc biệt để tránh lỗi/ReDoS nếu user gõ ký tự lạ.
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { email: { $regex: escaped, $options: 'i' } },
      ];
    }

    const staffList = await this.userModel
      .find(filter)
      .select('_id name email on_leave on_leave_until')
      .lean();

    if (staffList.length === 0) return [];

    const staffIds = staffList.map((s) => s._id);
    const workloads = await this.orderGroupModel.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { assigned_staff_id: { $in: staffIds }, fulfillment_status: { $in: PICKING_WORKLOAD_STATUSES } } },
      { $group: { _id: '$assigned_staff_id', count: { $sum: 1 } } },
    ]);
    const workloadMap = new Map(workloads.map((w) => [w._id.toString(), w.count]));

    return staffList.map((s) => ({
      staffId: s._id.toString(),
      fullName: s.name,
      email: s.email,
      activeWorkload: workloadMap.get(s._id.toString()) ?? 0,
      // Vẫn liệt kê người đang nghỉ (để thấy việc họ đang giữ) nhưng FE phải khoá chọn.
      onLeave: isOnLeave(s),
      onLeaveUntil: isOnLeave(s) ? (s.on_leave_until ?? null) : null,
    }));
  }

  // Chức năng: Tự giao người lấy hàng: người ít việc nhất (nhóm còn ở bước lấy hàng), hòa thì người được giao lâu nhất rồi; bỏ qua người nghỉ phép.
  async autoAssign(groupId: string, role: UserRole = UserRole.WAREHOUSE_STAFF): Promise<OrderGroupDocument> {
    // Bỏ qua người đang nghỉ phép.
    const staffList = await this.userModel
      .find({ role, is_active: true, $and: [notOnLeaveFilter()] })
      .select('_id')
      .lean();
    if (staffList.length === 0) {
      throw new AppException(
        STAFF_ASSIGNMENT_ERROR_CODES.NO_STAFF_AVAILABLE,
        `Không có nhân viên role "${String(role)}" nào đang active (không nghỉ phép) để gán việc.`,
        HttpStatus.CONFLICT,
        { role },
      );
    }

    const staffIds = staffList.map((s) => s._id);
    const workloads = await this.orderGroupModel.aggregate<{
      _id: Types.ObjectId;
      count: number;
      lastAssignedAt: Date;
    }>([
      // Đếm việc = nhóm còn ở bước lấy hàng; nhưng "lần được giao gần nhất" lấy trên MỌI
      // nhóm — để 2 người cùng 0 việc vẫn xoay vòng đúng (người vừa lấy xong không bị chọn lại ngay).
      { $match: { assigned_staff_id: { $in: staffIds } } },
      {
        $group: {
          _id: '$assigned_staff_id',
          count: { $sum: { $cond: [{ $in: ['$fulfillment_status', PICKING_WORKLOAD_STATUSES] }, 1, 0] } },
          lastAssignedAt: { $max: '$assigned_at' },
        },
      },
    ]);
    const workloadMap = new Map(workloads.map((w) => [w._id.toString(), w]));

    const firstId = staffIds[0];
    if (!firstId) {
      throw new AppException(
        STAFF_ASSIGNMENT_ERROR_CODES.NO_STAFF_AVAILABLE,
        `Không có nhân viên role "${String(role)}" nào đang active (không nghỉ phép) để gán việc.`,
        HttpStatus.CONFLICT,
        { role },
      );
    }
    let chosenId = firstId;
    let minCount = Infinity;
    let oldestAssignedAt = new Date(8640000000000000);

    for (const id of staffIds) {
      const w = workloadMap.get(id.toString());
      const count = w?.count ?? 0;
      const lastAt = w?.lastAssignedAt ?? new Date(0);
      if (count < minCount || (count === minCount && lastAt < oldestAssignedAt)) {
        chosenId = id;
        minCount = count;
        oldestAssignedAt = lastAt;
      }
    }

    return this.applyAssignment(groupId, chosenId, 'auto');
  }

  // Chức năng: Giao / nhận việc: Admin giao tay hoặc tự chọn; Warehouse Staff chỉ tự nhận khi nhóm chưa có người.
  /**
   * Admin: body rỗng = Least-Busy; có staff_id = gán tay (đổi người được).
   * Warehouse Staff: chỉ nhận việc cho chính mình khi nhóm chưa có người.
   */
  async assignForCaller(
    groupId: string,
    caller: { userId: string; role: UserRole },
    staffId?: string,
  ): Promise<OrderGroupDocument> {
    if (caller.role === UserRole.ADMIN) {
      return staffId ? this.manualAssign(groupId, staffId) : this.autoAssign(groupId);
    }
    if (staffId && staffId !== caller.userId) {
      throw this.reassignForbidden(groupId);
    }
    const previous = await this.orderGroupModel.findById(groupId).select('assigned_staff_id').lean();
    if (!previous) {
      throw new AppException(
        STAFF_ASSIGNMENT_ERROR_CODES.STAFF_NOT_FOUND,
        `Không tìm thấy Order Group với id "${groupId}".`,
        HttpStatus.NOT_FOUND,
        { groupId },
      );
    }
    if (previous.assigned_staff_id) {
      throw this.reassignForbidden(groupId);
    }
    return this.manualAssign(groupId, caller.userId);
  }

  // Chức năng: Tạo lỗi 403 «Chỉ Admin được đổi người lấy hàng».
  private reassignForbidden(groupId: string): AppException {
    return new AppException(
      STAFF_ASSIGNMENT_ERROR_CODES.STAFF_REASSIGN_FORBIDDEN,
      'Chỉ Admin được đổi người lấy hàng.',
      HttpStatus.FORBIDDEN,
      { groupId },
    );
  }

  // Chức năng: Giao tay người lấy hàng: kiểm người tồn tại, đang hoạt động, không nghỉ phép, đúng vai trò Warehouse Staff.
  async manualAssign(groupId: string, staffId: string): Promise<OrderGroupDocument> {
    if (!Types.ObjectId.isValid(staffId)) {
      throw new AppException(
        STAFF_ASSIGNMENT_ERROR_CODES.STAFF_NOT_FOUND,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { staffId },
      );
    }
    const staff = await this.userModel.findById(staffId);
    if (!staff) {
      throw new AppException(
        STAFF_ASSIGNMENT_ERROR_CODES.STAFF_NOT_FOUND,
        `Không tìm thấy nhân viên với id "${staffId}".`,
        HttpStatus.NOT_FOUND,
        { staffId },
      );
    }
    if (!staff.is_active) {
      throw new AppException(
        STAFF_ASSIGNMENT_ERROR_CODES.STAFF_INACTIVE,
        `Nhân viên "${staffId}" hiện không active, không thể gán việc.`,
        HttpStatus.CONFLICT,
        { staffId },
      );
    }
    // Việc lấy hàng chỉ gán cho Warehouse Staff (không gán Admin, Shipping Coordinator), giống auto-assign.
    if (isOnLeave(staff)) {
      throw new AppException(
        STAFF_ASSIGNMENT_ERROR_CODES.STAFF_ON_LEAVE,
        `Nhân viên "${staff.name}" đang nghỉ phép${staff.on_leave_until ? ` đến ${staff.on_leave_until.toISOString()}` : ''} — chọn người khác.`,
        HttpStatus.CONFLICT,
        { staffId, onLeaveUntil: staff.on_leave_until ?? null },
      );
    }
    if (staff.role !== UserRole.WAREHOUSE_STAFF) {
      throw new AppException(
        STAFF_ASSIGNMENT_ERROR_CODES.STAFF_WRONG_ROLE,
        `Nhân viên "${staffId}" không phải Warehouse Staff — chỉ gán lấy hàng cho Warehouse Staff.`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        { staffId, role: staff.role },
      );
    }
    return this.applyAssignment(groupId, staff._id, 'manual');
  }

  // Chức năng: Ghi người được giao + giờ giao + kiểu auto/manual lên nhóm và báo người đó.
  private async applyAssignment(
    groupId: string,
    staffId: Types.ObjectId,
    type: 'auto' | 'manual',
  ): Promise<OrderGroupDocument> {
    // Đọc người đang nhận việc để gán lại đúng người cũ thì không báo lại.
    const previous = await this.orderGroupModel.findById(groupId).select('assigned_staff_id').lean();
    const updated = await this.orderGroupModel.findByIdAndUpdate(
      groupId,
      { $set: { assigned_staff_id: staffId, assigned_at: new Date(), assignment_type: type } },
      { returnDocument: 'after' },
    );
    if (!updated) {
      throw new AppException(
        STAFF_ASSIGNMENT_ERROR_CODES.STAFF_NOT_FOUND,
        `Không tìm thấy Order Group với id "${groupId}".`,
        HttpStatus.NOT_FOUND,
        { groupId },
      );
    }
    this.logger.log(`Order Group ${groupId} được gán cho nhân viên ${staffId.toString()} (${type}).`);
    if (previous?.assigned_staff_id?.toString() !== staffId.toString()) await this.notifyPickingAssigned(updated, staffId);
    return updated;
  }

  // Chức năng: Gửi thông báo cho nhân viên kho vừa được giao lấy hàng.
  /**
   * Báo nhân viên kho được giao lấy hàng (push đích danh), giống
   * `packing_assigned` bên đóng gói. Lỗi gửi thông báo không làm hỏng việc gán.
   */
  private async notifyPickingAssigned(group: OrderGroupDocument, staffId: Types.ObjectId): Promise<void> {
    const express = group.order_priority === 'express';
    const deadline = express && group.packaging_deadline
      ? ` Hạn đóng gói ${group.packaging_deadline.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}.`
      : '';
    try {
      await this.notificationsService.notify({
        recipientUserId: staffId.toString(),
        type: NotificationType.PICKING_ASSIGNED,
        severity: express ? 'warning' : 'info',
        title: express ? 'Đơn Hỏa Tốc: bạn được giao lấy hàng' : 'Bạn được giao lấy hàng một nhóm đơn',
        message: `Nhóm gồm ${String(group.order_count)} đơn đang chờ bạn lấy hàng.${deadline}`,
        relatedEntityType: 'order_group',
        relatedEntityId: group._id.toString(),
      });
    } catch (error: unknown) {
      this.logger.warn(`Gửi thông báo giao việc lấy hàng thất bại: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
