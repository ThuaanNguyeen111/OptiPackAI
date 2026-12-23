import { Types } from 'mongoose';
import { StorefrontOrdersService } from './storefront-orders.service';

// 23/12/2026 — đơn đã trả xong vẫn ghi "Đã nhận hàng" ở Lịch sử đơn hàng.
describe('StorefrontOrdersService.list — đơn đã trả hàng', () => {
  const customerId = new Types.ObjectId().toString();
  const orderId = new Types.ObjectId();
  const order = {
    _id: orderId, id: orderId.toString(), order_number: 'KA-1', status: 'completed', payment_status: 'partially_refunded',
    fulfillment_status: 'delivered', tracking_stage: 'delivered', total_amount: 115_000, created_at: new Date(),
  };

  function listWith(closed: { quantity: number }[], bought: number): Promise<{ displayStatus: { label: string }; fullyReturned: boolean }[]> {
    const returnFind = jest.fn((filter: { status: unknown }) => ({
      select: () => ({ lean: () => Promise.resolve(filter.status === 'closed' ? closed.map((c) => ({ order_id: orderId, items: [{ sku: 'AO', quantity: c.quantity }], refund_amount: 85_000 })) : []) }),
    }));
    const args: unknown[] = new Array(StorefrontOrdersService.length).fill({});
    args[0] = { find: () => ({ sort: () => ({ limit: () => Promise.resolve([order]) }) }) };
    args[1] = { find: () => ({ select: () => ({ lean: () => Promise.resolve([{ order_id: orderId, quantity: bought, short_quantity: 0 }]) }) }) };
    const service = new (StorefrontOrdersService as unknown as new (...a: unknown[]) => StorefrontOrdersService)(...args);
    Object.assign(service, { returnModel: { find: returnFind } });
    return service.list(customerId);
  }

  it('trả hết → "Đã trả hàng", không cho gửi thêm yêu cầu', async () => {
    expect((await listWith([{ quantity: 1 }], 1))[0]).toMatchObject({ displayStatus: { label: 'Đã trả hàng' }, fullyReturned: true });
  });

  it('phiếu cũ trả một phần → "Đã trả hàng một phần", còn gửi yêu cầu được', async () => {
    expect((await listWith([{ quantity: 1 }], 3))[0]).toMatchObject({ displayStatus: { label: 'Đã trả hàng một phần' }, fullyReturned: false });
  });

  it('chưa trả gì → vẫn "Đã nhận hàng"', async () => {
    expect((await listWith([], 1))[0]).toMatchObject({ displayStatus: { label: 'Đã nhận hàng' }, fullyReturned: false });
  });
});
