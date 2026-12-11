import { Logger } from '@nestjs/common';
import { Types } from 'mongoose';
import { OrderGroupsService } from './order-groups.service';
import { OrderGroupPickingService } from './order-group-picking.service';
import { GroupFulfillmentStatus } from './enums/group-fulfillment-status.enum';
import { OrderStatus } from '../orders/enums/order-status.enum';
import { MarketplacePlatform } from '../marketplace-integration/enums/platform.enum';
import {
  EXPRESS_CONFIRM_MINUTES,
  EXPRESS_QC_CANCEL_REASON,
  EXPRESS_TIMEOUT_CANCEL_REASON,
  applyShortAllowance,
} from './utils/express-shortage';

//!=============================================
// 11/12/2026 — hỏa tốc thiếu hàng (đơn website): hỏi khách 30 phút / hủy ngay đơn 1 món, quá hạn tự hủy.
//!=============================================
function chain(value: unknown): unknown {
  const q = {
    sort: () => q,
    select: () => q,
    lean: () => Promise.resolve(value),
  };
  return q;
}

describe('applyShortAllowance', () => {
  it('trừ phần khách đồng ý thiếu, không âm, SKU lạ bỏ qua', () => {
    const out = applyShortAllowance(new Map([['A', 3], ['B', 1]]), [
      { sku: 'A', quantity: 1 },
      { sku: 'B', quantity: 5 },
      { sku: 'Z', quantity: 1 },
    ]);
    expect([...out]).toEqual([['A', 2], ['B', 0]]);
  });
});

describe('OrderGroupPickingService.handleExpressShortage (11/12/2026)', () => {
  const groupId = new Types.ObjectId();
  const orderId = new Types.ObjectId();
  let picking: OrderGroupPickingService;
  let findOneAndUpdate: jest.Mock;
  let orderUpdate: jest.Mock;
  let outbox: jest.Mock;
  let sellerCancel: jest.Mock;

  function build(items: { sku: string; quantity: number; unit_price: number }[], platform = MarketplacePlatform.AURELLE): void {
    findOneAndUpdate = jest.fn().mockResolvedValue({ _id: groupId });
    orderUpdate = jest.fn().mockResolvedValue({});
    outbox = jest.fn().mockResolvedValue({});
    sellerCancel = jest.fn().mockResolvedValue({});
    picking = Object.create(OrderGroupPickingService.prototype) as OrderGroupPickingService;
    Object.assign(picking, {
      logger: new Logger('test'),
      orderModel: {
        find: jest.fn(() => chain([{ _id: orderId, items, platform, origin: 'marketplace' }])),
        updateOne: orderUpdate,
      },
      orderGroupModel: { findOneAndUpdate },
      statusOutboxModel: { updateOne: outbox },
      activityLogModel: { create: jest.fn().mockResolvedValue({}) },
      core: { sellerCancelOrder: sellerCancel },
    });
  }

  const group = {
    _id: groupId,
    pick_round: 1,
    order_priority: 'express',
    short_allowance: null,
  };

  it('đơn nhiều món: giữ nhóm, hạn 30 phút, COD trừ món thiếu, báo website short_shipped', async () => {
    build([
      { sku: 'AO', quantity: 1, unit_price: 199_000 },
      { sku: 'QUAN', quantity: 1, unit_price: 431_000 },
    ]);
    const before = Date.now();
    const handled = await (picking as unknown as { handleExpressShortage: (...a: unknown[]) => Promise<boolean> })
      .handleExpressShortage(group, 'AO', 1, 'u1');
    expect(handled).toBe(true);
    expect(sellerCancel).not.toHaveBeenCalled();
    const set = (findOneAndUpdate.mock.calls[0] as [unknown, { $set: { customer_confirmation: { express: boolean; deadline_at: Date; short_items: unknown[] } } }])[1].$set.customer_confirmation;
    expect(set.express).toBe(true);
    expect(set.short_items).toEqual([{ order_id: String(orderId), sku: 'AO', quantity: 1 }]);
    const minutes = (set.deadline_at.getTime() - before) / 60_000;
    expect(minutes).toBeGreaterThanOrEqual(EXPRESS_CONFIRM_MINUTES - 0.1);
    expect(minutes).toBeLessThanOrEqual(EXPRESS_CONFIRM_MINUTES + 0.1);
    expect(orderUpdate).toHaveBeenCalledWith(
      { _id: orderId },
      { $set: { short_shipped_amount: 199_000, short_ship_decision: 'pending' } },
    );
    const pushed = (outbox.mock.calls[0] as [unknown, { $setOnInsert: { status: string; shipped_items: unknown } }])[1].$setOnInsert;
    expect(pushed.status).toBe('short_shipped');
    expect(pushed.shipped_items).toEqual([{ sku: 'AO', shipped_quantity: 0 }, { sku: 'QUAN', shipped_quantity: 1 }]);
  });

  it('đơn 1 món thiếu hết: hủy ngay với lý do kiểm chất lượng, không hỏi khách', async () => {
    build([{ sku: 'AO', quantity: 1, unit_price: 199_000 }]);
    const handled = await (picking as unknown as { handleExpressShortage: (...a: unknown[]) => Promise<boolean> })
      .handleExpressShortage(group, 'AO', 1, 'u1');
    expect(handled).toBe(true);
    expect(findOneAndUpdate).not.toHaveBeenCalled();
    expect(sellerCancel).toHaveBeenCalledWith(String(orderId), EXPRESS_QC_CANCEL_REASON, 'u1');
  });

  it('đơn Lazada hỏa tốc → không xử lý ở đây (giữ nút Báo thiếu như cũ)', async () => {
    build([{ sku: 'AO', quantity: 1, unit_price: 1 }], MarketplacePlatform.LAZADA);
    const handled = await (picking as unknown as { handleExpressShortage: (...a: unknown[]) => Promise<boolean> })
      .handleExpressShortage(group, 'AO', 1, 'u1');
    expect(handled).toBe(false);
    expect(sellerCancel).not.toHaveBeenCalled();
  });
});

describe('OrderGroupsService.resolveCustomerConfirmation — hỏa tốc (11/12/2026)', () => {
  const groupId = new Types.ObjectId();
  const o1 = new Types.ObjectId();
  const requested = new Date('2026-12-11T03:00:00Z');
  const deadline = new Date('2026-12-11T03:30:00Z');
  let service: OrderGroupsService;
  let transition: jest.Mock;
  let groupUpdate: jest.Mock;
  let sellerCancel: jest.Mock;

  function build(decision: string, status: string = GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW, picked = new Map([['QUAN', 1]])): void {
    transition = jest.fn().mockResolvedValue({});
    groupUpdate = jest.fn().mockResolvedValue({});
    sellerCancel = jest.fn().mockResolvedValue({});
    const groupDoc = {
      _id: groupId,
      __v: 4,
      pick_round: 1,
      fulfillment_status: status,
      customer_confirmation: {
        order_ids: [o1],
        requested_at: requested,
        deadline_at: deadline,
        express: true,
        short_items: [{ order_id: String(o1), sku: 'AO', quantity: 1 }],
      },
    };
    service = Object.create(OrderGroupsService.prototype) as OrderGroupsService;
    Object.assign(service, {
      logger: new Logger('test'),
      orderGroupModel: { findById: jest.fn().mockResolvedValue(groupDoc), updateOne: groupUpdate },
      orderModel: {
        find: jest
          .fn()
          .mockReturnValueOnce(chain([{ _id: o1, status: OrderStatus.PENDING, short_ship_decision: decision }]))
          .mockReturnValue(chain([{ _id: o1 }])),
        exists: jest.fn().mockResolvedValue({ _id: o1 }),
        updateMany: jest.fn(),
      },
      activityLogModel: { create: jest.fn().mockResolvedValue({}) },
      transitionFulfillmentStatus: transition,
      sellerCancelOrder: sellerCancel,
      getOrderedSkuQuantities: jest.fn().mockResolvedValue(new Map([['AO', 1], ['QUAN', 1]])),
      getPickedSkuQuantities: jest.fn().mockResolvedValue(picked),
    });
  }

  it('khách đồng ý, đã lấy đủ phần còn lại → picked, lưu short_allowance', async () => {
    build('accepted');
    await expect(service.resolveCustomerConfirmation(groupId.toString(), new Date('2026-12-11T03:10:00Z'))).resolves.toBe(true);
    expect(transition).toHaveBeenCalledWith(groupId.toString(), GroupFulfillmentStatus.PICKED, 4);
    expect(groupUpdate).toHaveBeenCalledWith(
      { _id: groupId },
      { $set: { customer_confirmation: null, missing_report: null, short_allowance: { pick_round: 1, items: [{ order_id: String(o1), sku: 'AO', quantity: 1 }] } } },
    );
    expect(sellerCancel).not.toHaveBeenCalled();
  });

  it('khách đồng ý nhưng chưa lấy xong món khác → về picking', async () => {
    build('accepted', GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW, new Map());
    await service.resolveCustomerConfirmation(groupId.toString(), new Date('2026-12-11T03:10:00Z'));
    expect(transition).toHaveBeenCalledWith(groupId.toString(), GroupFulfillmentStatus.PICKING, 4);
  });

  it('chưa trả lời, chưa hết 30 phút → chờ', async () => {
    build('pending');
    await expect(service.resolveCustomerConfirmation(groupId.toString(), new Date('2026-12-11T03:20:00Z'))).resolves.toBe(false);
    expect(sellerCancel).not.toHaveBeenCalled();
  });

  it('quá 30 phút không trả lời → tự hủy đơn (không tự giao như đơn thường)', async () => {
    build('pending');
    await service.resolveCustomerConfirmation(groupId.toString(), new Date('2026-12-11T03:30:01Z'));
    expect(sellerCancel).toHaveBeenCalledWith(String(o1), EXPRESS_TIMEOUT_CANCEL_REASON, null);
  });
});
