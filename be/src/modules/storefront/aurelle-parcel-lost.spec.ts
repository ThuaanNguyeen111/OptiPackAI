import { Types } from 'mongoose';
import { mapLazadaOrder } from '../orders/mappers/lazada-order.mapper';
import { MarketplacePlatform } from '../marketplace-integration/enums/platform.enum';
import { toOpenApiOrder, type StorefrontOrderLike } from './aurelle-open-api.mapper';
import { applyPartnerStatusUpdate, type MinimalCollection, type StatusUpdateInput } from './aurelle-status-update';
import { buildDeliveredEmail, buildParcelLostEmail } from './storefront-customer-mail';
import { buildOrderProgress } from './storefront-order-progress';
import { StorefrontOrdersService } from './storefront-orders.service';

type Doc = Record<string, unknown>;

/** Phần tử chắc chắn phải có trong ca test; thiếu thì báo lỗi rõ. */
function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('thiếu dữ liệu trong ca test');
  return value;
}

function fake(docs: Doc[] = []): MinimalCollection & { docs: Doc[]; find(f: Doc): { toArray(): Promise<Doc[]> } } {
  const matches = (doc: Doc, filter: Doc): boolean => Object.entries(filter).every(([k, v]) => String(doc[k]) === String(v));
  return {
    docs,
    find: (filter) => ({ toArray: () => Promise.resolve(docs.filter((d) => matches(d, filter))) }),
    findOne: (filter) => Promise.resolve(docs.find((d) => matches(d, filter)) ?? null),
    updateOne: (filter, update, options) => {
      const existing = docs.find((d) => matches(d, filter));
      if (existing) Object.assign(existing, update.$set as Doc);
      else if (options?.upsert) docs.push({ ...filter, ...(update.$setOnInsert as Doc), ...((update.$set as Doc | undefined) ?? {}) });
      return Promise.resolve({ matchedCount: existing ? 1 : 0, modifiedCount: existing ? 1 : 0, upsertedCount: existing ? 0 : 1 });
    },
  };
}

//!=============================================
// Website nhận tin hãng làm mất kiện: hỏi khách, ghi lựa chọn, khép đơn đúng số tiền.
//!=============================================
describe('website — kiện hàng bị hãng làm mất', () => {
  const orderId = new Types.ObjectId();
  const at = (h: number): Date => new Date(Date.UTC(2026, 11, 20, h));
  let orders: ReturnType<typeof fake>;
  let items: ReturnType<typeof fake>;
  let events: ReturnType<typeof fake>;
  let shipments: ReturnType<typeof fake>;
  let seq = 0;

  const order = (): Doc => must(orders.docs[0]);
  const send = (input: Partial<StatusUpdateInput> & Pick<StatusUpdateInput, 'status'>) =>
    applyPartnerStatusUpdate({ orders, shipments, events, orderItems: items }, { publicOrderId: 1, eventTime: at(++seq), idempotencyKey: `k${String(seq)}`, ...input });
  const lost = (over: Partial<NonNullable<StatusUpdateInput['lostParcel']>> = {}) => ({ id: 'L1', items: [{ sku: 'QUAN', quantity: 1 }], in_stock: true, ...over });

  beforeEach(() => {
    seq = 0;
    orders = fake([{
      _id: orderId, public_order_id: 1, status: 'pending', payment_status: 'unpaid', fulfillment_status: 'shipped', tracking_stage: 'out_for_delivery',
      total_amount: 530_000,
    }]);
    items = fake([
      { _id: new Types.ObjectId(), order_id: orderId, sku_snapshot: 'AO', quantity: 1, line_total: 300_000 },
      { _id: new Types.ObjectId(), order_id: orderId, sku_snapshot: 'QUAN', quantity: 1, line_total: 200_000 },
    ]);
    events = fake();
    shipments = fake();
  });

  it('ghi phần bị mất và chờ khách; gửi lại tin không hỏi lần hai', async () => {
    await send({ status: 'parcel_lost', lostParcel: lost() });
    expect(order().lost_parcels).toEqual([expect.objectContaining({ id: 'L1', state: 'waiting', in_stock: true })]);
    expect(order().fulfillment_status).toBe('shipped');
    expect((await send({ status: 'parcel_lost', lostParcel: lost() }))?.applied).toBe(false);
    expect(order().lost_parcels).toHaveLength(1);
  });

  it('chọn gửi lại: đơn quay về bước chuẩn bị hàng, không mất lựa chọn khách đã bấm', async () => {
    await send({ status: 'parcel_lost', lostParcel: lost() });
    Object.assign(must((order().lost_parcels as Doc[])[0]), { state: 'resend', decided_by: 'customer' });
    await send({ status: 'parcel_lost_resolved', lostParcel: { id: 'L1', decision: 'resend' } });
    expect((order().lost_parcels as Doc[])[0]).toMatchObject({ state: 'resend', decided_by: 'customer' });
    expect(order()).toMatchObject({ tracking_stage: 'processing', fulfillment_status: 'shipped' });
    await send({ status: 'shipped', trackingCode: 'GHN9' });
    expect(order().tracking_stage).toBe('shipped');
  });

  it('chỉ nhận được một phần: trừ đúng tiền, ghi số chưa nhận, đơn vẫn hoàn tất', async () => {
    await send({
      status: 'delivered', items: [{ sku: 'AO', shipped_quantity: 1 }, { sku: 'QUAN', shipped_quantity: 0 }], collectedAmount: 318_000, reason: 'Phần còn lại bị mất.',
    });
    expect(order()).toMatchObject({ status: 'completed', payment_status: 'paid', short_refund_amount: 212_000, partial_delivery_reason: 'Phần còn lại bị mất.' });
    expect(items.docs.map((i) => i.short_quantity)).toEqual([0, 1]);
    expect(events.docs.at(-1)).toMatchObject({ label: 'Đã giao một phần đơn hàng' });
  });

  it('giao đủ thì không đụng gì tới số lượng và tiền', async () => {
    await send({ status: 'delivered' });
    expect(order()).not.toHaveProperty('short_refund_amount');
    expect(items.docs[0]).not.toHaveProperty('short_quantity');
  });

  it('mất hết và không nhận nữa: đơn kết thúc, không ghi đã thanh toán', async () => {
    await send({ status: 'lost_canceled' });
    expect(order()).toMatchObject({ status: 'cancelled', payment_status: 'unpaid', cancel_source: 'customer' });
  });

  it('nhãn cho khách: đang chờ chọn, và đã nhận một phần', () => {
    const base = { status: 'pending', fulfillmentStatus: 'shipped', trackingStage: 'out_for_delivery', placedAt: at(0) };
    expect(buildOrderProgress({ ...base, lostWaiting: true }).displayStatus).toEqual({ label: 'Kiện hàng bị thất lạc', tone: 'warning', isFinal: false });
    const partial = buildOrderProgress({ ...base, status: 'completed', fulfillmentStatus: 'delivered', trackingStage: 'delivered', partialReason: 'Phần còn lại bị mất.' });
    expect(partial.displayStatus).toMatchObject({ label: 'Đã nhận một phần', isFinal: true });
    expect(partial.hint).toContain('Phần còn lại bị mất.');
  });

  it('OptiPack đồng bộ đơn đọc được câu trả lời; đơn thường không có trường này', () => {
    const like = {
      public_order_id: 1, order_number: 'KA-1', status: 'pending', payment_status: 'unpaid', fulfillment_status: 'shipped', total_amount: 530_000,
      shipping_address_snapshot: { recipient_name: 'An', phone: '0900000000', province: 'HCM', ward: 'P1', address_line: '1 A' },
      lost_parcels: [{ id: 'L1', state: 'decline' }, { id: 'L2', state: 'waiting' }],
    } as unknown as StorefrontOrderLike;
    const raw = toOpenApiOrder(like, 2);
    expect(raw).toMatchObject({ lost_parcel_decisions: [{ id: 'L1', decision: 'decline' }] });
    expect(mapLazadaOrder(raw as never, [], MarketplacePlatform.AURELLE).lost_decisions).toEqual([{ loss_id: 'L1', decision: 'decline' }]);
    const plain = toOpenApiOrder({ ...like, lost_parcels: undefined }, 2);
    expect(plain).not.toHaveProperty('lost_parcel_decisions');
    expect(mapLazadaOrder(plain as never, [], MarketplacePlatform.AURELLE)).not.toHaveProperty('lost_decisions');
  });

  it('email: hỏi khách và báo giao một phần', () => {
    const base = { storeCode: 'aurelle', storeName: 'AURELLE', customerName: 'An', orderNumber: 'KA-1', url: 'http://x' };
    const ask = buildParcelLostEmail({ ...base, items: [{ productName: 'Quần', quantity: 1 }], inStock: false });
    expect(ask.subject).toContain('thất lạc');
    expect(ask.html).toContain('tạm hết hàng');
    const partial = buildDeliveredEmail({ ...base, deliveredAt: at(1), items: [], total: 318_000, returnWindowDays: 15, partialReason: 'Phần còn lại bị mất.' });
    expect(partial.subject).toContain('một phần');
    expect(partial.html).toContain('318,000₫');
  });

  describe('khách bấm chọn', () => {
    const customer = new Types.ObjectId().toString();
    const build = (updated: Doc | null, exists = true) => {
      const model = { findOneAndUpdate: jest.fn().mockResolvedValue(updated), exists: jest.fn().mockResolvedValue(exists ? { _id: orderId } : null) };
      const eventModel = { create: jest.fn().mockResolvedValue({}) };
      const publisher = { notifyOrderChanged: jest.fn() };
      const service = Object.create(StorefrontOrdersService.prototype) as StorefrontOrdersService;
      Object.assign(service, { orderModel: model, eventModel, webhookPublisher: publisher });
      return { service, model, eventModel, publisher };
    };

    it('ghi lựa chọn đúng một lần và báo OptiPack', async () => {
      const { service, model, eventModel, publisher } = build({
        _id: orderId, id: orderId.toString(), public_order_id: 1, status: 'pending', payment_status: 'unpaid', fulfillment_status: 'shipped',
        lost_parcels: [{ id: 'L1', items: [], in_stock: true, state: 'resend', reported_at: at(1) }],
      });
      const result = await service.answerLostParcel(customer, orderId.toString(), 'L1', 'resend');
      expect(result.lostParcels).toEqual([expect.objectContaining({ id: 'L1', state: 'resend' })]);
      const [filter] = model.findOneAndUpdate.mock.calls[0] as [Doc];
      expect(filter.lost_parcels).toEqual({ $elemMatch: { id: 'L1', state: 'waiting' } });
      expect(eventModel.create).toHaveBeenCalledTimes(1);
      expect(publisher.notifyOrderChanged).toHaveBeenCalledWith(1, 'shipped');
    });

    it('đã có câu trả lời → báo rõ; đơn của người khác → không thấy', async () => {
      await expect(build(null).service.answerLostParcel(customer, orderId.toString(), 'L1', 'resend')).rejects.toMatchObject({ status: 409 });
      await expect(build(null, false).service.answerLostParcel(customer, orderId.toString(), 'L1', 'resend')).rejects.toMatchObject({ status: 404 });
      await expect(build(null).service.answerLostParcel(customer, 'x', 'L1', 'resend')).rejects.toMatchObject({ status: 404 });
    });
  });
});
