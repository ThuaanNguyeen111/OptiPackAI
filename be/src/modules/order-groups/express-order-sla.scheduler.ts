import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { OrderGroup, OrderGroupDocument } from './schemas/order-group.schema';
import { GroupFulfillmentStatus } from './enums/group-fulfillment-status.enum';
import { PackingPlan, PackingPlanDocument } from '../packing/schemas/packing-plan.schema';
import { NotificationsService } from '../notifications/notifications.service';
import type { NotificationEmailDetails } from '../mail/notification-email';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { UserRole } from '../../common/enums/user-role.enum';
import { groupCodeLabel } from './utils/group-code.util';
import { OrderGroupsService, expressHandoverCutoff } from './order-groups.service';

const MINUTE_MS = 60 * 1000;
/** Đơn hỏa tốc AURELLE (có hạn giao): báo trước mỗi mốc 15 phút. */
const EXPRESS_WARN_BEFORE_MS = 15 * MINUTE_MS;
/** Đơn Lazada đánh dấu hỏa tốc tay (chỉ có hạn đóng gói 4 giờ làm việc): giữ báo trước 1 giờ như cũ. */
const MANUAL_WARN_BEFORE_MS = 60 * MINUTE_MS;

/** Chưa đóng gói xong — hạn đóng gói còn tính. */
export const PRE_PACK_STATUSES: GroupFulfillmentStatus[] = [
  GroupFulfillmentStatus.AWAITING_PACKAGING,
  GroupFulfillmentStatus.PENDING_APPROVAL,
  GroupFulfillmentStatus.APPROVED_FOR_PACKING,
  GroupFulfillmentStatus.PICKING,
  GroupFulfillmentStatus.PICKED,
  GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
];
/** Đã kết thúc với khách — hạn giao không còn tính. */
const DELIVERY_DONE_STATUSES: GroupFulfillmentStatus[] = [
  GroupFulfillmentStatus.DELIVERED,
  GroupFulfillmentStatus.RETURNING,
  GroupFulfillmentStatus.RETURNED,
  GroupFulfillmentStatus.CANCELED,
];

type Stamp = 'sla_pack_warned_at' | 'sla_pack_breached_at' | 'sla_delivery_warned_at' | 'sla_delivery_breached_at';

interface SlaGroup {
  _id: Types.ObjectId;
  assigned_staff_id?: Types.ObjectId | null;
  packaging_deadline?: Date | null;
  delivery_deadline?: Date | null;
  requires_express_carrier?: boolean;
  group_code?: string | null;
}

// Chức năng: Định dạng giờ:phút theo giờ Việt Nam cho thông báo.
const timeVn = (d: Date | null | undefined): string =>
  d ? d.toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' }) : '';
// Chức năng: Mã nhóm hiển thị trong thông báo.
const code = (g: SlaGroup): string => groupCodeLabel(g.group_code);

/**
 * ===================================================================
 * SLA đơn HỎA TỐC — chạy MỖI PHÚT, 4 mốc, mỗi mốc báo đúng 1 lần (ghi `sla_*_at` có điều kiện):
 *   1. Sắp hết hạn đóng gói (còn ≤ 15 phút; đơn Lazada đánh dấu tay ≤ 1 giờ) — chỉ nhóm CHƯA đóng
 *      xong → nhân viên lấy hàng + người đóng gói đang phụ trách (chưa giao ai → cả 2 vai trò).
 *   2. Quá hạn đóng gói, chưa đóng xong → Store Owner + Shipping Coordinator; `is_overdue = true`.
 *      Nhóm hỏa tốc WEBSITE (có `delivery_deadline`) thì TỰ HỦY luôn (người bán hủy:
 *      báo website → mail khách, nhả giữ chỗ, hàng đã lấy về kệ); thông báo ghi "đã tự hủy". Đã đóng xong / đã giao
 *      hãng thì không hủy (vẫn giao). Đơn Lazada đánh dấu tay: chỉ báo như cũ (hủy phải làm trên Lazada).
 *   5. nhóm hỏa tốc website ĐÃ ĐÓNG GÓI nhưng chưa bàn giao (chưa tạo vận đơn) quá 4 giờ
 *      kể từ lúc đặt (`expressHandoverCutoff`) → tự hủy; tạo vận đơn sau mốc đó bị chặn (SHP_EXPRESS_HANDOVER_EXPIRED).
 *      Đã tạo vận đơn ("Đã giao vận") = đã bàn giao → không hủy.
 *   3. Sắp hết hạn giao tới khách (≤ 15 phút, chỉ nhóm có `delivery_deadline`), chưa giao xong
 *      → Shipping Coordinator (theo dõi tài xế Ahamove).
 *   4. Quá giờ hẹn giao, chưa giao xong → Store Owner + Admin + Shipping Coordinator; `is_overdue = true`.
 *   Bỏ shop tự giao: không còn báo riêng "shipper của vận đơn" (hỏa tốc đi Ahamove).
 *      Website AURELLE tự hiện "Trễ" theo giờ hẹn đã lưu trên đơn (không cần OptiPack báo).
 * ===================================================================
 */
@Injectable()
export class ExpressOrderSlaScheduler {
  private readonly logger = new Logger(ExpressOrderSlaScheduler.name);
  private isRunning = false;

  constructor(
    @InjectModel(OrderGroup.name) private readonly orderGroupModel: Model<OrderGroupDocument>,
    private readonly notificationsService: NotificationsService,
    @Optional() @InjectModel(PackingPlan.name) private readonly planModel?: Model<PackingPlanDocument>,
    // Tự hủy nhóm hỏa tốc website quá hạn đóng gói. @Optional: test cũ không truyền → chỉ báo như trước.
    @Optional() private readonly orderGroups?: OrderGroupsService,
  ) {}

  // Chức năng: Cron mỗi phút kiểm hạn đơn hỏa tốc: sắp/quá hạn đóng gói, quá 4 giờ chưa bàn giao, sắp/quá hạn giao.
  @Cron('* * * * *', { name: 'express-order-sla-check' })
  async checkSlaDeadlines(now: Date = new Date()): Promise<void> {
    if (this.isRunning) {
      this.logger.warn('Lượt kiểm tra SLA trước chưa xong, bỏ qua lượt này.');
      return;
    }
    this.isRunning = true;
    try {
      const counts = [
        await this.packWarnings(now),
        await this.packBreaches(now),
        await this.deliveryWarnings(now),
        await this.deliveryBreaches(now),
        await this.handoverBreaches(now),
      ];
      if (counts.some((n) => n > 0)) {
        this.logger.log(`SLA hỏa tốc: ${counts.map(String).join(' / ')} (sắp hết hạn đóng / quá hạn đóng / sắp hết hạn giao / trễ giao / hủy vì quá 4 giờ chưa bàn giao).`);
      }
    } finally {
      this.isRunning = false;
    }
  }

  // Chức năng: Tìm các nhóm hỏa tốc theo điều kiện của từng mốc.
  private async find(filter: Record<string, unknown>): Promise<SlaGroup[]> {
    return this.orderGroupModel
      .find({ order_priority: 'express', ...filter })
      .select('_id assigned_staff_id packaging_deadline delivery_deadline requires_express_carrier group_code')
      .lean<SlaGroup[]>();
  }

  // Chức năng: Ghi mốc đã báo (chỉ ghi 1 lần) để mỗi mốc chỉ báo đúng 1 lần.
  /** Ghi mốc chỉ khi chưa ghi — true = lượt này là lượt đầu (được báo). */
  private async stamp(groupId: Types.ObjectId, field: Stamp, now: Date, overdue = false): Promise<boolean> {
    const res = await this.orderGroupModel.updateOne(
      { _id: groupId, [field]: null },
      { $set: { [field]: now, ...(overdue ? { is_overdue: true } : {}) } },
    );
    return res.modifiedCount === 1;
  }

  // Chức năng: Gửi thông báo cho người / vai trò liên quan của nhóm.
  private async notify(
    recipients: { users?: string[]; roles?: UserRole[] },
    n: { type: NotificationType; severity: 'warning' | 'critical'; title: string; message: string; email?: NotificationEmailDetails },
    groupId: Types.ObjectId,
  ): Promise<void> {
    const base = { ...n, relatedEntityType: 'order_group', relatedEntityId: String(groupId) };
    for (const userId of new Set(recipients.users ?? [])) {
      await this.notificationsService.notify({ ...base, recipientUserId: userId }).catch((e: unknown) => { this.logger.warn('Gửi thông báo SLA thất bại', e); });
    }
    for (const role of recipients.roles ?? []) {
      await this.notificationsService.notify({ ...base, recipientRole: role }).catch((e: unknown) => { this.logger.warn('Gửi thông báo SLA thất bại', e); });
    }
  }

  // Chức năng: Mốc 1: sắp hết hạn đóng gói → báo người lấy hàng và người đóng gói.
  private async packWarnings(now: Date): Promise<number> {
    const groups = await this.find({
      fulfillment_status: { $in: PRE_PACK_STATUSES },
      sla_pack_warned_at: null,
      sla_pack_breached_at: null,
      packaging_deadline: { $gt: now, $lte: new Date(now.getTime() + MANUAL_WARN_BEFORE_MS) },
    });
    let sent = 0;
    for (const g of groups) {
      const lead = g.delivery_deadline ? EXPRESS_WARN_BEFORE_MS : MANUAL_WARN_BEFORE_MS;
      if (!g.packaging_deadline || g.packaging_deadline.getTime() - now.getTime() > lead) continue;
      if (!(await this.stamp(g._id, 'sla_pack_warned_at', now))) continue;
      const users = [g.assigned_staff_id ? String(g.assigned_staff_id) : null, await this.packerOf(g._id)].filter((u): u is string => u !== null);
      await this.notify(
        users.length > 0 ? { users } : { roles: [UserRole.WAREHOUSE_STAFF, UserRole.PACKAGING_STAFF] },
        {
          type: NotificationType.SLA_WARNING,
          severity: 'warning',
          title: `Sắp hết hạn đóng gói đơn hỏa tốc ${code(g)}`,
          message: `Nhóm ${code(g)} phải đóng gói xong trước ${timeVn(g.packaging_deadline)}. Ưu tiên lấy hàng và đóng gói ngay.`,
          email: {
            intro: `Nhóm đơn hỏa tốc ${code(g)} sắp hết hạn đóng gói.`,
            facts: [['Nhóm đơn', code(g)], ['Hạn đóng gói', timeVn(g.packaging_deadline)]],
            action: 'Ưu tiên lấy hàng và đóng gói nhóm này ngay.',
          },
        },
        g._id,
      );
      sent += 1;
    }
    return sent;
  }

  // Chức năng: Mốc 2: quá hạn đóng gói mà chưa đóng xong → báo quá hạn; nhóm hỏa tốc website thì tự hủy.
  private async packBreaches(now: Date): Promise<number> {
    const groups = await this.find({
      fulfillment_status: { $in: PRE_PACK_STATUSES },
      sla_pack_breached_at: null,
      packaging_deadline: { $lte: now },
    });
    let sent = 0;
    for (const g of groups) {
      if (!(await this.stamp(g._id, 'sla_pack_breached_at', now, true))) continue;
      const canceled = g.delivery_deadline ? await this.cancelOverdue(g) : 0;
      if (canceled > 0) {
        await this.notify(
          { roles: [UserRole.STORE_OWNER, UserRole.SHIPPING_COORDINATOR] },
          {
            type: NotificationType.SLA_BREACH,
            severity: 'critical',
            title: `Đã tự hủy đơn hỏa tốc ${code(g)} (quá hạn đóng gói)`,
            message: `Nhóm ${code(g)} chưa đóng gói xong khi hết hạn ${timeVn(g.packaging_deadline)} — đã tự hủy ${String(canceled)} đơn, báo website gửi mail cho khách, hàng đã lấy trả về kệ.`,
            email: {
              intro: `Nhóm đơn hỏa tốc ${code(g)} quá hạn đóng gói nên hệ thống đã tự hủy.`,
              facts: [['Nhóm đơn', code(g)], ['Hạn đóng gói', timeVn(g.packaging_deadline)], ['Số đơn đã hủy', String(canceled)]],
              action: 'Kiểm tra hàng đã lấy được trả về kệ; khách đã được báo hủy qua website.',
              actionTone: 'danger',
            },
          },
          g._id,
        );
        sent += 1;
        continue;
      }
      await this.notify(
        { roles: [UserRole.STORE_OWNER, UserRole.SHIPPING_COORDINATOR] },
        {
          type: NotificationType.SLA_BREACH,
          severity: 'critical',
          title: `QUÁ HẠN đóng gói đơn hỏa tốc ${code(g)}`,
          message: g.delivery_deadline
            ? `Nhóm ${code(g)} chưa đóng gói xong (hạn ${timeVn(g.packaging_deadline)}); khách được hẹn giao trước ${timeVn(g.delivery_deadline)}.`
            : `Nhóm ${code(g)} thuộc diện hỏa tốc đã quá hạn đóng gói (${timeVn(g.packaging_deadline)}).`,
          email: {
            intro: `Nhóm đơn hỏa tốc ${code(g)} đã quá hạn đóng gói nhưng chưa đóng gói xong.`,
            facts: [
              ['Nhóm đơn', code(g)],
              ['Hạn đóng gói', timeVn(g.packaging_deadline)],
              ...(g.delivery_deadline ? ([['Hẹn giao khách trước', timeVn(g.delivery_deadline)]] as [string, string][]) : []),
            ],
            action: 'Ưu tiên hoàn tất đóng gói nhóm này ngay.',
            actionTone: 'danger',
          },
        },
        g._id,
      );
      sent += 1;
    }
    return sent;
  }

  // Chức năng: Mốc 5: hỏa tốc website đã đóng gói mà quá 4 giờ từ lúc đặt chưa bàn giao → tự hủy.
  /** Nhóm hỏa tốc website đã đóng gói mà quá 4 giờ từ lúc đặt chưa bàn giao → tự hủy (mốc 5). */
  private async handoverBreaches(now: Date): Promise<number> {
    const groups = await this.find({
      fulfillment_status: GroupFulfillmentStatus.PACKED,
      // giờ hẹn giao ≤ now − 1 giờ ⇔ đã qua mốc 4 giờ kể từ lúc đặt (kiểm lại từng nhóm bằng expressHandoverCutoff bên dưới).
      delivery_deadline: { $ne: null, $lte: new Date(now.getTime() - (expressHandoverCutoff(new Date(0)).getTime())) },
    });
    let sent = 0;
    for (const g of groups) {
      if (!g.delivery_deadline || now.getTime() <= expressHandoverCutoff(g.delivery_deadline).getTime()) continue;
      const canceled = await this.cancelOverdue(g, [GroupFulfillmentStatus.PACKED]);
      if (canceled === 0) continue;
      await this.notify(
        { roles: [UserRole.STORE_OWNER, UserRole.SHIPPING_COORDINATOR] },
        {
          type: NotificationType.SLA_BREACH,
          severity: 'critical',
          title: `Đã tự hủy đơn hỏa tốc ${code(g)} (quá 4 giờ chưa bàn giao)`,
          message: `Nhóm ${code(g)} đã đóng gói nhưng tới ${timeVn(expressHandoverCutoff(g.delivery_deadline))} (4 giờ kể từ lúc đặt) vẫn chưa tạo vận đơn — đã tự hủy ${String(canceled)} đơn, báo website gửi mail cho khách. Kiện đã đóng cần tháo và trả hàng về kệ.`,
          email: {
            intro: `Nhóm đơn hỏa tốc ${code(g)} quá 4 giờ kể từ lúc đặt mà chưa bàn giao nên hệ thống đã tự hủy.`,
            facts: [['Nhóm đơn', code(g)], ['Mốc bàn giao', timeVn(expressHandoverCutoff(g.delivery_deadline))], ['Số đơn đã hủy', String(canceled)]],
            action: 'Tháo kiện đã đóng và trả hàng về kệ; khách đã được báo hủy qua website.',
            actionTone: 'danger',
          },
        },
        g._id,
      );
      sent += 1;
    }
    return sent;
  }

  // Chức năng: Tự hủy nhóm hỏa tốc website quá hạn; lỗi chỉ ghi log.
  /** Tự hủy nhóm hỏa tốc website quá hạn; lỗi chỉ ghi log (vẫn gửi báo quá hạn như cũ). */
  private async cancelOverdue(g: SlaGroup, stillOpen: GroupFulfillmentStatus[] = PRE_PACK_STATUSES): Promise<number> {
    if (!this.orderGroups) return 0;
    try {
      return await this.orderGroups.autoCancelOverdueExpress(g._id, stillOpen);
    } catch (error: unknown) {
      this.logger.error(`Tự hủy nhóm hỏa tốc ${code(g)} quá hạn lỗi: ${error instanceof Error ? error.message : String(error)}`);
      return 0;
    }
  }

  // Chức năng: Mốc 3: sắp quá giờ hẹn giao → cảnh báo.
  private async deliveryWarnings(now: Date): Promise<number> {
    const groups = await this.find({
      fulfillment_status: { $nin: DELIVERY_DONE_STATUSES },
      sla_delivery_warned_at: null,
      sla_delivery_breached_at: null,
      delivery_deadline: { $gt: now, $lte: new Date(now.getTime() + EXPRESS_WARN_BEFORE_MS) },
    });
    let sent = 0;
    for (const g of groups) {
      if (!(await this.stamp(g._id, 'sla_delivery_warned_at', now))) continue;
      await this.notify(
        { users: [], roles: [UserRole.SHIPPING_COORDINATOR] },
        {
          type: NotificationType.SLA_WARNING,
          severity: 'warning',
          title: `Sắp tới giờ hẹn giao đơn hỏa tốc ${code(g)}`,
          message: `Khách được hẹn nhận hàng trước ${timeVn(g.delivery_deadline)}. Kiểm tra vận đơn Ahamove (đã có tài xế, đang giao chưa).`,
          email: {
            intro: `Đơn hỏa tốc ${code(g)} sắp tới giờ hẹn giao cho khách.`,
            facts: [['Nhóm đơn', code(g)], ['Hẹn giao khách trước', timeVn(g.delivery_deadline)]],
            action: 'Kiểm tra vận đơn Ahamove: đã có tài xế chưa, đơn đang giao chưa.',
          },
        },
        g._id,
      );
      sent += 1;
    }
    return sent;
  }

  // Chức năng: Mốc 4: quá giờ hẹn giao → báo Store Owner, Admin, Shipping Coordinator.
  private async deliveryBreaches(now: Date): Promise<number> {
    const groups = await this.find({
      fulfillment_status: { $nin: DELIVERY_DONE_STATUSES },
      sla_delivery_breached_at: null,
      delivery_deadline: { $lte: now },
    });
    let sent = 0;
    for (const g of groups) {
      if (!(await this.stamp(g._id, 'sla_delivery_breached_at', now, true))) continue;
      await this.notify(
        { users: [], roles: [UserRole.STORE_OWNER, UserRole.ADMIN, UserRole.SHIPPING_COORDINATOR] },
        {
          type: NotificationType.SLA_BREACH,
          severity: 'critical',
          title: `TRỄ HẸN giao đơn hỏa tốc ${code(g)}`,
          message: `Đã quá giờ hẹn giao ${timeVn(g.delivery_deadline)} mà đơn chưa tới tay khách. Website đang hiện "Giao chậm hơn dự kiến" cho khách.`,
          email: {
            intro: `Đơn hỏa tốc ${code(g)} đã quá giờ hẹn giao mà chưa tới tay khách. Website đang hiện "Giao chậm hơn dự kiến" cho khách.`,
            facts: [['Nhóm đơn', code(g)], ['Hẹn giao khách trước', timeVn(g.delivery_deadline)]],
            action: 'Kiểm tra tình trạng vận đơn của nhóm này trên trang Vận chuyển.',
            actionTone: 'danger',
          },
        },
        g._id,
      );
      sent += 1;
    }
    return sent;
  }

  // Chức năng: Lấy người đóng gói đang giữ kế hoạch của nhóm.
  private async packerOf(groupId: Types.ObjectId): Promise<string | null> {
    if (!this.planModel) return null;
    const plan = await this.planModel.findOne({ order_group_id: groupId, is_active: true }).select('assigned_packer_id').lean();
    return plan?.assigned_packer_id ? String(plan.assigned_packer_id) : null;
  }
}
