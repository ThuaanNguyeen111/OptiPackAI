import { ConflictException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { StorefrontReturnsService } from './storefront-returns.service';

//!=============================================
// 21/10/2026 — Khách tự hủy yêu cầu trả hàng (mục 18). Đổi hàng trên website đã bỏ 19/12/2026.
//!=============================================
const customerId = new Types.ObjectId().toString();
const orderId = new Types.ObjectId();
const returnId = new Types.ObjectId();

const lean = <T,>(value: T) => ({ lean: () => Promise.resolve(value), select: () => ({ lean: () => Promise.resolve(value) }), sort: () => ({ lean: () => Promise.resolve(value) }) });

function build(options: { cancelled?: Record<string, unknown> | null; exists?: boolean } = {}) {
  const returnDoc = {
    _id: returnId, id: returnId.toString(), order_id: orderId, public_order_id: 720000010, type: 'return_refund',
    status: 'canceled', items: [], exchange_items: [], customer_note: '', rma_code: null, decision_note: null,
  };
  const returnModel = {
    findOneAndUpdate: jest.fn().mockResolvedValue(options.cancelled === undefined ? returnDoc : options.cancelled),
    exists: jest.fn().mockResolvedValue(options.exists ? { _id: returnId } : null),
    find: jest.fn(() => ({ select: () => ({ lean: () => Promise.resolve([]) }) })),
    create: jest.fn((doc: Record<string, unknown>) => Promise.resolve({ ...returnDoc, ...doc, status: 'requested' })),
  };
  const orderModel = {
    findOne: jest.fn().mockResolvedValue({ _id: orderId, order_number: 'KA-1', public_order_id: 720000010, fulfillment_status: 'delivered', fulfillment_updated_at: new Date() }),
    findById: jest.fn(() => lean({ order_number: 'KA-1' })),
  };
  const itemModel = {
    find: jest.fn(() => lean([
      { sku_snapshot: 'AO-M', quantity: 1 },
      { sku_snapshot: 'QUAN-30', quantity: 1 },
    ])),
  };
  const eventCreate = jest.fn().mockResolvedValue({});
  const publisher = { notifyReturnRequested: jest.fn(), notifyReturnCanceled: jest.fn() };
  const service = new StorefrontReturnsService(
    orderModel as never, itemModel as never, returnModel as never, { create: eventCreate } as never, publisher as never,
  );
  return { service, returnModel, eventCreate, publisher };
}

describe('StorefrontReturnsService.cancel', () => {
  it('còn "requested" → hủy có điều kiện, ghi hành trình, báo OptiPack', async () => {
    const { service, returnModel, eventCreate, publisher } = build();
    const res = await service.cancel(customerId, returnId.toString());
    expect(res.status).toBe('canceled');
    const [filter] = returnModel.findOneAndUpdate.mock.calls[0] as [Record<string, unknown>];
    expect(filter).toMatchObject({ status: 'requested' });
    expect(eventCreate).toHaveBeenCalledWith(expect.objectContaining({ status: 'return_canceled', source: 'customer' }));
    expect(publisher.notifyReturnCanceled).toHaveBeenCalledWith(720000010, returnId.toString());
  });

  it('cửa hàng đã xử lý (không còn "requested") → 409, không báo gì', async () => {
    const { service, publisher } = build({ cancelled: null, exists: true });
    await expect(service.cancel(customerId, returnId.toString())).rejects.toBeInstanceOf(ConflictException);
    expect(publisher.notifyReturnCanceled).not.toHaveBeenCalled();
  });

  it('yêu cầu của người khác / không có → 404', async () => {
    const { service } = build({ cancelled: null, exists: false });
    await expect(service.cancel(customerId, returnId.toString())).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.cancel(customerId, 'abc')).rejects.toBeInstanceOf(NotFoundException);
  });
});
