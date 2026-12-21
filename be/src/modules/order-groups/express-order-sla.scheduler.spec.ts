import { Types } from 'mongoose';
import { ExpressOrderSlaScheduler, PRE_PACK_STATUSES } from './express-order-sla.scheduler';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { UserRole } from '../../common/enums/user-role.enum';

//!=============================================
// 29/10/2026 — SLA hỏa tốc 4 mốc, mỗi mốc báo 1 lần; sửa lỗi cũ: nhóm đã đóng/giao xong vẫn bị
// báo "QUÁ HẠN" (truy vấn cũ không xét trạng thái nhóm).
//!=============================================
describe('ExpressOrderSlaScheduler', () => {
  const now = new Date('2026-10-29T03:50:00.000Z'); // 10:50 VN
  const picker = new Types.ObjectId();

  /** Bộ lọc → danh sách nhóm trả về; nhận biết mốc qua field `sla_*` có trong bộ lọc. */
  function build(byStage: Partial<Record<'packWarn' | 'packBreach' | 'deliveryWarn' | 'deliveryBreach' | 'handover', Record<string, unknown>[]>>) {
    const filters: Record<string, unknown>[] = [];
    const stageOf = (f: Record<string, unknown>): keyof typeof byStage => {
      if (f.fulfillment_status === 'packed') return 'handover';
      if ('sla_pack_warned_at' in f) return 'packWarn';
      if ('sla_delivery_warned_at' in f) return 'deliveryWarn';
      if ('packaging_deadline' in f) return 'packBreach';
      return 'deliveryBreach';
    };
    const groupModel = {
      find: jest.fn((f: Record<string, unknown>) => {
        filters.push(f);
        const self = { select: () => self, lean: () => Promise.resolve(byStage[stageOf(f)] ?? []) };
        return self;
      }),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
    };
    const notify = jest.fn().mockResolvedValue({});
    const plans = { findOne: () => ({ select: () => ({ lean: () => Promise.resolve(null) }) }) };
    const autoCancelOverdueExpress = jest.fn().mockResolvedValue(0);
    const scheduler = new ExpressOrderSlaScheduler(groupModel as never, { notify } as never, plans as never, { autoCancelOverdueExpress } as never);
    return { scheduler, groupModel, notify, filters, autoCancelOverdueExpress };
  }

  it('mọi mốc đóng gói chỉ xét nhóm CHƯA đóng xong; mốc giao bỏ nhóm đã giao/hoàn/hủy (sửa lỗi báo "QUÁ HẠN" cho nhóm xong)', async () => {
    const { scheduler, filters } = build({});
    await scheduler.checkSlaDeadlines(now);
    const pack = filters.filter((f) => 'packaging_deadline' in f);
    expect(pack).toHaveLength(2);
    for (const f of pack) expect(f.fulfillment_status).toEqual({ $in: PRE_PACK_STATUSES });
    const delivery = filters.filter((f) => 'delivery_deadline' in f && f.fulfillment_status !== 'packed');
    expect(delivery).toHaveLength(2);
    for (const f of delivery) expect(f.fulfillment_status).toEqual({ $nin: ['delivered', 'returning', 'returned', 'canceled'] });
  });

  it('sắp hết hạn đóng gói (còn 10 phút) → báo người lấy hàng; ghi mốc có điều kiện', async () => {
    const g = { _id: new Types.ObjectId(), assigned_staff_id: picker, packaging_deadline: new Date(now.getTime() + 10 * 60_000), delivery_deadline: new Date(now.getTime() + 130 * 60_000) };
    const { scheduler, notify, groupModel } = build({ packWarn: [g] });
    await scheduler.checkSlaDeadlines(now);
    expect(groupModel.updateOne).toHaveBeenCalledWith({ _id: g._id, sla_pack_warned_at: null }, { $set: { sla_pack_warned_at: now } });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ recipientUserId: String(picker), type: NotificationType.SLA_WARNING }));
  });

  it('đơn hỏa tốc AURELLE còn 40 phút tới hạn đóng gói → CHƯA báo (chỉ báo trước 15 phút)', async () => {
    const g = { _id: new Types.ObjectId(), assigned_staff_id: picker, packaging_deadline: new Date(now.getTime() + 40 * 60_000), delivery_deadline: new Date(now.getTime() + 160 * 60_000) };
    const { scheduler, notify } = build({ packWarn: [g] });
    await scheduler.checkSlaDeadlines(now);
    expect(notify).not.toHaveBeenCalled();
  });

  it('quá giờ hẹn giao → Store Owner + Admin + Shipping Coordinator (01/12/2026: không còn shipper của shop), đánh dấu is_overdue', async () => {
    const g = { _id: new Types.ObjectId(), packaging_deadline: new Date(now.getTime() - 150 * 60_000), delivery_deadline: new Date(now.getTime() - 60_000) };
    const { scheduler, notify, groupModel } = build({ deliveryBreach: [g] });
    await scheduler.checkSlaDeadlines(now);
    expect(groupModel.updateOne).toHaveBeenCalledWith({ _id: g._id, sla_delivery_breached_at: null }, { $set: { sla_delivery_breached_at: now, is_overdue: true } });
    const targets = notify.mock.calls.map((c) => (c as [{ recipientUserId?: string; recipientRole?: UserRole }])[0]);
    expect(targets.map((t) => t.recipientUserId ?? t.recipientRole)).toEqual([UserRole.STORE_OWNER, UserRole.ADMIN, UserRole.SHIPPING_COORDINATOR]);
  });

  it('21/12/2026 — hỏa tốc website quá hạn đóng gói, chưa đóng xong → tự hủy, báo "Đã tự hủy" (không báo "QUÁ HẠN")', async () => {
    const g = { _id: new Types.ObjectId(), group_code: 'NG-261221-AAAAAAAAAA', packaging_deadline: new Date(now.getTime() - 60_000), delivery_deadline: new Date(now.getTime() + 60 * 60_000) };
    const { scheduler, notify, autoCancelOverdueExpress } = build({ packBreach: [g] });
    autoCancelOverdueExpress.mockResolvedValue(2);
    await scheduler.checkSlaDeadlines(now);
    expect(autoCancelOverdueExpress).toHaveBeenCalledWith(g._id, PRE_PACK_STATUSES);
    const titles = notify.mock.calls.map((c) => (c as [{ title: string }])[0].title);
    expect(titles.every((t) => t.startsWith('Đã tự hủy đơn hỏa tốc'))).toBe(true);
    expect(titles).toHaveLength(2); // Store Owner + Shipping Coordinator
  });

  it('21/12/2026 — đơn Lazada đánh dấu hỏa tốc tay (không có hạn giao) quá hạn → KHÔNG tự hủy, chỉ báo quá hạn', async () => {
    const g = { _id: new Types.ObjectId(), packaging_deadline: new Date(now.getTime() - 60_000), delivery_deadline: null };
    const { scheduler, notify, autoCancelOverdueExpress } = build({ packBreach: [g] });
    await scheduler.checkSlaDeadlines(now);
    expect(autoCancelOverdueExpress).not.toHaveBeenCalled();
    const titles = notify.mock.calls.map((c) => (c as [{ title: string }])[0].title);
    expect(titles.length).toBeGreaterThan(0);
    expect(titles.every((t) => t.startsWith('QUÁ HẠN đóng gói'))).toBe(true);
  });

  it('21/12/2026 — không hủy được (nhóm vừa đóng xong / có đơn sàn khác / lỗi) → vẫn báo "QUÁ HẠN" như cũ', async () => {
    const g = { _id: new Types.ObjectId(), packaging_deadline: new Date(now.getTime() - 60_000), delivery_deadline: new Date(now.getTime() + 60 * 60_000) };
    const { scheduler, notify, autoCancelOverdueExpress } = build({ packBreach: [g] });
    autoCancelOverdueExpress.mockRejectedValue(new Error('x'));
    await scheduler.checkSlaDeadlines(now);
    const titles = notify.mock.calls.map((c) => (c as [{ title: string }])[0].title);
    expect(titles.length).toBeGreaterThan(0);
    expect(titles.every((t) => t.startsWith('QUÁ HẠN đóng gói'))).toBe(true);
  });

  it('21/12/2026 — đã đóng gói, quá 4 giờ kể từ lúc đặt (hẹn giao + 1 giờ) chưa tạo vận đơn → tự hủy, báo "quá 4 giờ chưa bàn giao"', async () => {
    // đặt 05:00 → hẹn giao 08:00 → mốc bàn giao 09:00; now = 10:50 VN (03:50Z) → đã qua.
    const g = { _id: new Types.ObjectId(), group_code: 'NG-261221-BBBBBBBBBB', packaging_deadline: new Date(now.getTime() - 230 * 60_000), delivery_deadline: new Date(now.getTime() - 110 * 60_000) };
    const { scheduler, notify, autoCancelOverdueExpress, filters } = build({ handover: [g] });
    autoCancelOverdueExpress.mockResolvedValue(1);
    await scheduler.checkSlaDeadlines(now);
    expect(filters.find((f) => f.fulfillment_status === 'packed')).toBeDefined();
    expect(autoCancelOverdueExpress).toHaveBeenCalledWith(g._id, ['packed']);
    const titles = notify.mock.calls.map((c) => (c as [{ title: string }])[0].title);
    expect(titles.some((t) => t.includes('quá 4 giờ chưa bàn giao'))).toBe(true);
  });

  it('21/12/2026 — đã đóng gói, hẹn giao vừa qua 30 phút (chưa tới mốc 4 giờ) → chưa hủy', async () => {
    const g = { _id: new Types.ObjectId(), packaging_deadline: new Date(now.getTime() - 150 * 60_000), delivery_deadline: new Date(now.getTime() - 30 * 60_000) };
    const { scheduler, autoCancelOverdueExpress } = build({ handover: [g] });
    await scheduler.checkSlaDeadlines(now);
    expect(autoCancelOverdueExpress).not.toHaveBeenCalled();
  });

  it('mốc đã ghi (lượt khác ghi trước) → không báo lại', async () => {
    const g = { _id: new Types.ObjectId(), packaging_deadline: new Date(now.getTime() - 60_000) };
    const { scheduler, notify, groupModel } = build({ packBreach: [g] });
    groupModel.updateOne.mockResolvedValue({ modifiedCount: 0 });
    await scheduler.checkSlaDeadlines(now);
    expect(notify).not.toHaveBeenCalled();
  });
});
