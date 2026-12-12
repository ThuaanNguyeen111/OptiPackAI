import { Types } from 'mongoose';
import { toResponse } from './order-groups.controller';
import { OrderGroupDocument } from './schemas/order-group.schema';

//!=============================================
// 12/12/2026 — response nhóm đơn trả thêm cờ hỏa tốc + món đang hỏi khách (customerConfirmation) và phần khách đã
// đồng ý thiếu (shortAllowance) để web hiện đếm ngược 30 phút và mở "Hoàn tất lấy hàng" khi chưa lấy đủ.
//!=============================================
describe('toResponse — hỏa tốc thiếu hàng', () => {
  const counts = { active: 2, canceled: 0, recipientNames: [], recipientNamesDiffer: false, hasMaskedRecipientName: false } as never;
  const order = new Types.ObjectId();
  const base = (extra: Record<string, unknown>): OrderGroupDocument =>
    ({ _id: new Types.ObjectId(), platform: 'aurelle', shop_id: 's1', order_count: 2, fulfillment_status: 'picking', order_priority: 'express', pick_round: 2, __v: 0, ...extra }) as unknown as OrderGroupDocument;

  it('đang hỏi khách hỏa tốc → express true + danh sách món thiếu', () => {
    const res = toResponse(
      base({
        customer_confirmation: {
          order_ids: [order], requested_at: new Date(), deadline_at: new Date(), express: true,
          short_items: [{ order_id: order.toString(), sku: 'AOTHUN-001-DEN-M', quantity: 1 }],
        },
      }),
      counts,
    );
    expect(res.customerConfirmation).toMatchObject({ express: true, shortItems: [{ orderId: order.toString(), sku: 'AOTHUN-001-DEN-M', quantity: 1 }] });
  });

  it('nhóm thường chờ khách (bản cũ không có express) → express false, shortItems rỗng', () => {
    const res = toResponse(base({ customer_confirmation: { order_ids: [order], requested_at: new Date(), deadline_at: new Date() } }), counts);
    expect(res.customerConfirmation).toMatchObject({ express: false, shortItems: [] });
  });

  it('shortAllowance chỉ trả khi đúng lượt lấy hiện tại', () => {
    const items = [{ order_id: order.toString(), sku: 'QUANDAI-006-DEN-M', quantity: 1 }];
    expect(toResponse(base({ short_allowance: { pick_round: 2, items } }), counts).shortAllowance).toEqual({
      pickRound: 2, items: [{ orderId: order.toString(), sku: 'QUANDAI-006-DEN-M', quantity: 1 }],
    });
    expect(toResponse(base({ short_allowance: { pick_round: 1, items } }), counts).shortAllowance).toBeNull();
    expect(toResponse(base({}), counts).shortAllowance).toBeNull();
  });
});
