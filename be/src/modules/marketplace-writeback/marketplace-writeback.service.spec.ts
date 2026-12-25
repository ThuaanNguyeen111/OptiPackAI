import { UserRole } from '../../common/enums/user-role.enum';
import { Types } from 'mongoose';
import { MarketplacePlatform } from '../marketplace-integration/enums/platform.enum';
import {
  MAX_WRITEBACK_ATTEMPTS,
  MarketplaceWritebackService,
  backoffMs,
  trackingCodeForOrder,
} from './marketplace-writeback.service';

interface QueryChain<T> {
  select: jest.Mock<QueryChain<T>>;
  sort: jest.Mock<QueryChain<T>>;
  lean: jest.Mock<Promise<T>>;
  limit: jest.Mock<Promise<T>>;
}

function chain<T>(value: T): QueryChain<T> {
  const self: QueryChain<T> = {
    select: jest.fn(() => self),
    sort: jest.fn(() => self),
    lean: jest.fn(() => Promise.resolve(value)),
    limit: jest.fn(() => Promise.resolve(value)),
  };
  return self;
}

function makeRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    _id: new Types.ObjectId(),
    order_group_id: new Types.ObjectId(),
    shipment_id: null,
    status: 'packed',
    reason: null,
    event_time: new Date('2026-10-20T03:00:00Z'),
    idempotency_key: 'grp:g1:packed:3',
    attempts: 0,
    ...overrides,
  };
}

function build(options: {
  rows: Record<string, unknown>[];
  orders?: { platform: string; platform_order_id: string; shop_id: string }[];
  shipment?: { tracking_code: string | null; trip_code: string | null; shipper_name?: string; shipper_phone?: string } | null;
  updateOrderStatus?: jest.Mock<Promise<void>, [string, Record<string, unknown>]>;
  rma?: Record<string, unknown> | null;
  single?: Record<string, unknown> | null;
  updateReturnStatus?: jest.Mock<Promise<void>, [string, Record<string, unknown>]>;
  notify?: jest.Mock;
  /** 21/12/2026 — true = nhóm mẫu (is_demo); bỏ trống = không truyền model nhóm (như spec cũ). */
  demoGroup?: boolean;
}) {
  const outboxUpdate = jest.fn<Promise<object>, [Record<string, unknown>, { $set: Record<string, unknown> }]>().mockResolvedValue({});
  const outboxModel = {
    find: jest.fn(() => chain(options.rows)),
    updateOne: outboxUpdate,
    exists: jest.fn().mockResolvedValue(null), // AOFP-330 — không có dòng cũ hơn đang chờ
  };
  const orderModel = { find: jest.fn(() => chain(options.orders ?? [])), findOne: jest.fn(() => chain(options.single ?? null)) };
  const shipmentModel = { findById: jest.fn(() => chain(options.shipment ?? null)) };
  const updateOrderStatus: jest.Mock<Promise<void>, [string, Record<string, unknown>]> =
    options.updateOrderStatus ?? jest.fn<Promise<void>, [string, Record<string, unknown>]>().mockResolvedValue(undefined);
  const integration = { getValidAccessToken: jest.fn().mockResolvedValue('tok') };
  const updateReturnStatus: jest.Mock<Promise<void>, [string, Record<string, unknown>]> =
    options.updateReturnStatus ?? jest.fn<Promise<void>, [string, Record<string, unknown>]>().mockResolvedValue(undefined);
  const returnModel = { findById: jest.fn(() => chain(options.rma ?? null)) };
  const service = new MarketplaceWritebackService(
    outboxModel as never,
    orderModel as never,
    shipmentModel as never,
    integration as never,
    { [MarketplacePlatform.AURELLE]: { updateOrderStatus, updateReturnStatus }, [MarketplacePlatform.CHOPHIEN]: { updateOrderStatus, updateReturnStatus } } as never,
    returnModel as never,
    (options.notify ? { notify: options.notify } : undefined) as never,
    (options.demoGroup === undefined ? undefined : { exists: jest.fn().mockResolvedValue(options.demoGroup ? { _id: 'g' } : null) }) as never,
  );
  return { service, outboxUpdate, updateOrderStatus, updateReturnStatus, integration, orderModel, outboxModel };
}

describe('MarketplaceWritebackService.processPending', () => {
  it('gửi từng đơn AURELLE của nhóm với khóa idempotency riêng và đánh dấu sent', async () => {
    const { service, updateOrderStatus, outboxUpdate } = build({
      rows: [makeRow({ status: 'shipped', shipment_id: new Types.ObjectId() })],
      orders: [
        { platform: 'aurelle', platform_order_id: '720000001', shop_id: 'S1' },
        { platform: 'aurelle', platform_order_id: '720000002', shop_id: 'S1' },
      ],
      shipment: { tracking_code: 'SHP-1', trip_code: 'TRIP-1' },
    });

    const result = await service.processPending();

    expect(result).toMatchObject({ processed: 1, sent: 1, retrying: 0 });
    expect(updateOrderStatus).toHaveBeenCalledTimes(2);
    expect(updateOrderStatus.mock.calls[0]?.[1]).toMatchObject({
      orderId: '720000001',
      status: 'shipped',
      trackingCode: 'SHP-1',
      tripCode: 'TRIP-1',
      idempotencyKey: 'grp:g1:packed:3:720000001',
    });
    expect(outboxUpdate.mock.calls.at(-1)?.[1]).toMatchObject({ $set: { state: 'sent' } });
  });

  it('nhóm gửi lại vì mất kiện: "đã tạo vận đơn" báo về ĐƠN GỐC, không báo mã đơn nội bộ', async () => {
    const root = new Types.ObjectId();
    const { service, updateOrderStatus, orderModel, outboxUpdate } = build({
      rows: [makeRow({ status: 'shipped', shipment_id: new Types.ObjectId() })],
      single: { platform_order_id: '720000001' },
      shipment: { tracking_code: 'SHP-2', trip_code: null },
    });
    orderModel.find.mockImplementation(((filter: Record<string, unknown>) =>
      chain('resend_root_order_id' in filter ? [{ _id: new Types.ObjectId(), platform: 'aurelle', shop_id: 'S1', resend_root_order_id: root }] : [])) as never);
    await service.processPending();
    expect(updateOrderStatus).toHaveBeenCalledTimes(1);
    expect(updateOrderStatus.mock.calls[0]?.[1]).toMatchObject({ orderId: '720000001', status: 'shipped', trackingCode: 'SHP-2' });
    expect(outboxUpdate.mock.calls.at(-1)?.[1]).toMatchObject({ $set: { state: 'sent' } });
  });

  it('kiện mất và giao một phần: gửi đủ phần mất, số nhận được và số tiền đã trả', async () => {
    const single = { platform: 'aurelle', platform_order_id: '720000001', shop_id: 'S1' };
    const lost = { id: 'L1', items: [{ sku: 'QUAN', quantity: 1 }], in_stock: false };
    const ask = build({ rows: [makeRow({ status: 'parcel_lost', order_id: new Types.ObjectId(), lost_parcel: lost })], single });
    await ask.service.processPending();
    expect(ask.updateOrderStatus.mock.calls[0]?.[1]).toMatchObject({ status: 'parcel_lost', lostParcel: lost });

    const done = build({
      rows: [makeRow({
        status: 'delivered', order_id: new Types.ObjectId(), shipment_id: new Types.ObjectId(), reason: 'Phần còn lại bị mất.',
        shipped_items: [{ sku: 'AO', shipped_quantity: 1 }, { sku: 'QUAN', shipped_quantity: 0 }], collected_amount: 318_000,
      })],
      single, shipment: { tracking_code: 'SHP-1', trip_code: null },
    });
    await done.service.processPending();
    expect(done.updateOrderStatus.mock.calls[0]?.[1]).toMatchObject({
      status: 'delivered', collectedAmount: 318_000, reason: 'Phần còn lại bị mất.', items: [{ sku: 'AO', shipped_quantity: 1 }, { sku: 'QUAN', shipped_quantity: 0 }],
    });
  });

  it('hỏa tốc (shop tự giao): gửi kèm tên + SĐT shipper cho website', async () => {
    const { service, updateOrderStatus } = build({
      rows: [makeRow({ status: 'shipped', shipment_id: new Types.ObjectId() })],
      orders: [{ platform: 'aurelle', platform_order_id: '720000001', shop_id: 'S1' }],
      shipment: { tracking_code: 'SHP-H', trip_code: null, shipper_name: 'Cường', shipper_phone: '0901000111' },
    });
    await service.processPending();
    expect(updateOrderStatus.mock.calls[0]?.[1]).toMatchObject({ shipperName: 'Cường', shipperPhone: '0901000111' });
  });

  it('nhóm không còn đơn AURELLE hiệu lực thì bỏ qua, không gọi sàn', async () => {
    const { service, updateOrderStatus, outboxUpdate } = build({ rows: [makeRow()], orders: [] });
    const result = await service.processPending();
    expect(result.skipped).toBe(1);
    expect(updateOrderStatus).not.toHaveBeenCalled();
    expect(outboxUpdate.mock.calls[0]?.[1]).toMatchObject({ $set: { state: 'skipped' } });
  });

  it('giao thất bại kèm lý do; trạng thái khác không gửi lý do', async () => {
    const { service, updateOrderStatus } = build({
      rows: [makeRow({ status: 'failed_delivery', reason: 'customer_not_home' })],
      orders: [{ platform: 'aurelle', platform_order_id: '720000001', shop_id: 'S1' }],
    });
    await service.processPending();
    expect(updateOrderStatus.mock.calls[0]?.[1]).toMatchObject({ reason: 'customer_not_home' });
  });

  it('lỗi từ sàn: tăng attempts, hẹn thử lại, KHÔNG ném lỗi', async () => {
    const { service, outboxUpdate } = build({
      rows: [makeRow({ attempts: 1 })],
      orders: [{ platform: 'aurelle', platform_order_id: '720000001', shop_id: 'S1' }],
      updateOrderStatus: jest.fn<Promise<void>, [string, Record<string, unknown>]>().mockRejectedValue(new Error('502')),
    });
    const now = new Date('2026-10-20T03:00:00Z');
    const result = await service.processPending(now);
    expect(result).toMatchObject({ retrying: 1, failed: 0 });
    const set = outboxUpdate.mock.calls[0]?.[1].$set ?? {};
    expect(set).toMatchObject({ attempts: 2, state: 'pending', last_error: '502' });
    expect((set.next_attempt_at as Date).getTime()).toBe(now.getTime() + backoffMs(2));
  });

  it.each(['aurelle', 'chophien'])('23/12/2026 — 2 back end chung DB, %s: máy này lỗi sau khi máy kia đã gửi xong → không đổi "đã gửi" về "chờ", không báo Admin', async (platform) => {
    const notify = jest.fn();
    const { service, outboxUpdate } = build({
      rows: [makeRow({ attempts: MAX_WRITEBACK_ATTEMPTS - 1 })],
      orders: [{ platform, platform_order_id: '820000048', shop_id: 's1' }],
      updateOrderStatus: jest.fn<Promise<void>, [string, Record<string, unknown>]>().mockRejectedValue(new Error('ECONNREFUSED')),
      notify,
    });
    // DB: dòng đã là `sent` nên điều kiện state = pending không khớp dòng nào.
    outboxUpdate.mockResolvedValue({ matchedCount: 0 });

    const result = await service.processPending();

    expect(outboxUpdate.mock.calls.map((call) => call[0].state)).toEqual(['pending']);
    expect(result).toMatchObject({ skipped: 1, failed: 0, retrying: 0 });
    expect(notify).not.toHaveBeenCalled();
  });

  it('quá số lần thử thì đánh dấu failed', async () => {
    const { service, outboxUpdate } = build({
      rows: [makeRow({ attempts: MAX_WRITEBACK_ATTEMPTS - 1 })],
      orders: [{ platform: 'aurelle', platform_order_id: '720000001', shop_id: 'S1' }],
      updateOrderStatus: jest.fn<Promise<void>, [string, Record<string, unknown>]>().mockRejectedValue(new Error('down')),
    });
    const result = await service.processPending();
    expect(result.failed).toBe(1);
    expect(outboxUpdate.mock.calls[0]?.[1]).toMatchObject({ $set: { state: 'failed' } });
  });

  it('lấy token 1 lần cho nhiều dòng cùng shop trong 1 lượt', async () => {
    const { service, integration } = build({
      rows: [makeRow(), makeRow({ idempotency_key: 'grp:g2:packed:1' })],
      orders: [{ platform: 'aurelle', platform_order_id: '720000001', shop_id: 'S1' }],
    });
    await service.processPending();
    expect(integration.getValidAccessToken).toHaveBeenCalledTimes(1);
  });
});

describe('MarketplaceWritebackService — kết quả phiếu trả hàng của khách', () => {
  const returnRow = (overrides: Record<string, unknown> = {}) =>
    makeRow({ kind: 'return_status', return_request_id: new Types.ObjectId(), status: 'approved', note: null, idempotency_key: 'ret:r1:approved:1', ...overrides });
  const marketplaceRma = { platform: 'aurelle', source: 'marketplace', external_ref: 'sf-return-1', shop_id: 'S1', rma_code: 'RMA-261020-AAA111' };

  it('báo duyệt/từ chối ngược cho sàn với id yêu cầu của sàn, mã RMA và ghi chú', async () => {
    const { service, updateReturnStatus, updateOrderStatus, outboxUpdate } = build({
      rows: [returnRow({ status: 'rejected', note: 'Quá hạn' })],
      rma: marketplaceRma,
    });
    const result = await service.processPending();
    expect(result.sent).toBe(1);
    expect(updateOrderStatus).not.toHaveBeenCalled();
    expect(updateReturnStatus.mock.calls[0]?.[1]).toMatchObject({
      returnId: 'sf-return-1',
      status: 'rejected',
      rmaCode: 'RMA-261020-AAA111',
      decisionNote: 'Quá hạn',
      idempotencyKey: 'ret:r1:approved:1',
    });
    expect(outboxUpdate.mock.calls.at(-1)?.[1]).toMatchObject({ $set: { state: 'sent' } });
  });

  it('đóng phiếu: gửi kèm số lượng được hoàn tiền; mốc khác không gửi', async () => {
    const rma = { ...marketplaceRma, refund_items: [{ seller_sku: 'AO', quantity: 1 }, { seller_sku: 'QUAN', quantity: 0 }] };
    const closed = build({ rows: [returnRow({ status: 'closed' })], rma });
    await closed.service.processPending();
    expect(closed.updateReturnStatus.mock.calls[0]?.[1]).toMatchObject({ refundItems: [{ sellerSku: 'AO', quantity: 1 }, { sellerSku: 'QUAN', quantity: 0 }] });
    const received = build({ rows: [returnRow({ status: 'received' })], rma });
    await received.service.processPending();
    expect(received.updateReturnStatus.mock.calls[0]?.[1]).not.toHaveProperty('refundItems');
  });

  it('phiếu không phải do khách gửi trên sàn (Admin tạo / giao thất bại) thì bỏ qua, không gọi sàn', async () => {
    const { service, updateReturnStatus } = build({ rows: [returnRow()], rma: { ...marketplaceRma, source: 'simulated' } });
    const result = await service.processPending();
    expect(result.skipped).toBe(1);
    expect(updateReturnStatus).not.toHaveBeenCalled();
  });

  it('sàn từ chối cập nhật: hẹn thử lại, không mất dòng', async () => {
    const { service, outboxUpdate } = build({
      rows: [returnRow()],
      rma: marketplaceRma,
      updateReturnStatus: jest.fn<Promise<void>, [string, Record<string, unknown>]>().mockRejectedValue(new Error('502')),
    });
    const result = await service.processPending();
    expect(result.retrying).toBe(1);
    expect(outboxUpdate.mock.calls[0]?.[1]).toMatchObject({ $set: { state: 'pending', attempts: 1 } });
  });
});

describe('backoffMs', () => {
  it('tăng gấp đôi và chặn ở 30 phút', () => {
    expect(backoffMs(1)).toBe(30_000);
    expect(backoffMs(2)).toBe(60_000);
    expect(backoffMs(20)).toBe(30 * 60 * 1000);
  });
});

describe('Vận đơn qua hãng thật (21/10/2026)', () => {
  const orderA = new Types.ObjectId();
  const orderB = new Types.ObjectId();
  const orders = [
    { _id: orderA, platform: 'aurelle', platform_order_id: '720000001', shop_id: 'S1' },
    { _id: orderB, platform: 'aurelle', platform_order_id: '720000002', shop_id: 'S1' },
  ];

  it('GHN chưa trả mã vận đơn → chưa gửi, hẹn lượt sau', async () => {
    const { service, updateOrderStatus, outboxUpdate } = build({
      rows: [makeRow({ status: 'shipped', shipment_id: new Types.ObjectId() })],
      orders,
      shipment: { tracking_code: 'SHP-1', trip_code: null, carrier_kind: 'live', carrier_parcels: [], carrier_booking_error: null } as never,
    });
    const result = await service.processPending();
    expect(result.retrying).toBe(1);
    expect(updateOrderStatus).not.toHaveBeenCalled();
    // AOFP-330 — chờ mã hãng không phải lỗi: không tăng attempts, không đổi state.
    const set = outboxUpdate.mock.calls[0]?.[1].$set ?? {};
    expect(set).not.toHaveProperty('attempts');
    expect(set).not.toHaveProperty('state');
  });

  it('gửi mã GHN của đúng kiện từng đơn + tên hãng', async () => {
    const { service, updateOrderStatus } = build({
      rows: [makeRow({ status: 'shipped', shipment_id: new Types.ObjectId() })],
      orders,
      shipment: {
        tracking_code: 'SHP-1',
        trip_code: null,
        carrier_name: 'Giao Hàng Nhanh',
        carrier_kind: 'live',
        carrier_booking_error: null,
        carrier_parcels: [
          { order_id: orderA, carrier_order_code: 'L88K7P' },
          { order_id: orderB, carrier_order_code: 'L88K7Q' },
        ],
      } as never,
    });
    await service.processPending();
    expect(updateOrderStatus.mock.calls[0]?.[1]).toMatchObject({ orderId: '720000001', trackingCode: 'L88K7P', carrier: 'Giao Hàng Nhanh' });
    expect(updateOrderStatus.mock.calls[1]?.[1]).toMatchObject({ orderId: '720000002', trackingCode: 'L88K7Q' });
  });
});

//!=============================================
// G2 (28/10/2026) — mỗi đơn 1 vận đơn hãng: trạng thái giao báo về sàn theo TỪNG đơn.
//!=============================================
describe('G2 — trạng thái giao theo từng đơn của nhóm gộp', () => {
  const orderA = new Types.ObjectId();
  const orderB = new Types.ObjectId();
  const shipment = {
    tracking_code: 'SHP-1',
    trip_code: null,
    carrier_name: 'Giao Hàng Nhanh',
    carrier_kind: 'live',
    carrier_booking_error: null,
    carrier_parcels: [
      { order_id: orderA, carrier_order_code: 'L88K7P', carrier_status: 'delivered' },
      { order_id: orderB, carrier_order_code: 'L88K7Q', carrier_status: 'returned' },
    ],
  };

  it('dòng của riêng 1 đơn → chỉ gửi đơn đó, kèm mã GHN của đơn đó', async () => {
    const { service, updateOrderStatus } = build({
      rows: [makeRow({ status: 'delivered', order_id: orderA, shipment_id: new Types.ObjectId(), idempotency_key: `ord:${orderA.toString()}:delivered:1.1` })],
      single: { _id: orderA, platform: 'aurelle', platform_order_id: '720000001', shop_id: 'S1', origin: 'marketplace' },
      shipment,
    });
    const result = await service.processPending();
    expect(result.sent).toBe(1);
    expect(updateOrderStatus).toHaveBeenCalledTimes(1);
    expect(updateOrderStatus.mock.calls[0]?.[1]).toMatchObject({ orderId: '720000001', status: 'delivered', trackingCode: 'L88K7P', carrier: 'Giao Hàng Nhanh' });
  });

  it('kho quét nhận hàng hoàn (dòng của cả vận đơn) → đơn A đã giao KHÔNG bị báo "returned"', async () => {
    const { service, updateOrderStatus } = build({
      rows: [makeRow({ status: 'returned', shipment_id: new Types.ObjectId() })],
      orders: [
        { _id: orderA, platform: 'aurelle', platform_order_id: '720000001', shop_id: 'S1' },
        { _id: orderB, platform: 'aurelle', platform_order_id: '720000002', shop_id: 'S1' },
      ] as never,
      shipment,
    });
    await service.processPending();
    expect(updateOrderStatus).toHaveBeenCalledTimes(1);
    expect(updateOrderStatus.mock.calls[0]?.[1]).toMatchObject({ orderId: '720000002', status: 'returned' });
  });

  it('đơn đã hủy / không phải AURELLE → bỏ qua, không gọi sàn', async () => {
    const { service, updateOrderStatus } = build({
      rows: [makeRow({ status: 'delivered', order_id: orderA, shipment_id: new Types.ObjectId() })],
      single: null,
      shipment,
    });
    const result = await service.processPending();
    expect(result.skipped).toBe(1);
    expect(updateOrderStatus).not.toHaveBeenCalled();
  });
});

describe('đơn đi chung kiện với đơn khác của cùng người nhận', () => {
  const a = new Types.ObjectId();
  const b = new Types.ObjectId();
  const run = async (status: string, ...parcels: Record<string, unknown>[]): Promise<Record<string, unknown> | undefined> => {
    const row = makeRow({ status, shipment_id: new Types.ObjectId() });
    const { service, updateOrderStatus, orderModel } = build({
      rows: [row],
      shipment: { tracking_code: 'SHP-1', trip_code: null, carrier_parcels: parcels } as never,
    });
    const orders = [{ _id: a, platform: 'chophien', platform_order_id: '820000001', platform_order_number: 'KA-A', shop_id: 'S1' }];
    const other = [{ _id: b, platform: 'aurelle', platform_order_id: '720000001', platform_order_number: 'KA-B' }];
    orderModel.find.mockImplementation(((filter: { _id?: unknown; source_return_id?: unknown; resend_root_order_id?: unknown }) =>
      chain(filter._id ? other : filter.source_return_id || filter.resend_root_order_id ? [] : orders)) as never);
    await service.processPending();
    return updateOrderStatus.mock.calls[0]?.[1];
  };

  it('lúc tạo vận đơn: báo mã đơn kia, tên shop và số tiền thu một lần cho cả kiện', async () => {
    const sent = await run('shipped', { order_id: a, order_ids: [a, b], carrier_order_code: 'X1', cod_amount: 430_000 });
    expect(sent?.sharedDelivery).toEqual({ orders: [{ number: 'KA-B', shop: 'AURELLE' }], collect_amount: 430_000 });
  });

  it('kiện chưa đặt được ở hãng hoặc không thu tiền: không báo số tiền', async () => {
    expect((await run('shipped', { order_id: a, order_ids: [a, b], carrier_order_code: null, cod_amount: 1 }))?.sharedDelivery).toMatchObject({ collect_amount: null });
    expect((await run('shipped', { order_id: a, order_ids: [a, b], carrier_order_code: 'X1', cod_amount: 0 }))?.sharedDelivery).toMatchObject({ collect_amount: null });
  });

  it('hàng của các đơn nằm ở nhiều kiện (thêm kiện riêng, hoặc hai kiện chung): shipper thu nhiều lần nên không báo số tiền', async () => {
    const shared = { order_id: a, order_ids: [a, b], carrier_order_code: 'X1', cod_amount: 300_000 };
    expect((await run('shipped', shared, { order_id: a, order_ids: [a], carrier_order_code: 'X2', cod_amount: 100_000 }))?.sharedDelivery).toMatchObject({ collect_amount: null });
    expect((await run('shipped', shared, { ...shared, carrier_order_code: 'X2' }))?.sharedDelivery).toMatchObject({ collect_amount: null });
    // Kiện của người khác trong cùng vận đơn thì không ảnh hưởng.
    expect((await run('shipped', shared, { order_id: new Types.ObjectId(), order_ids: [], carrier_order_code: 'X2', cod_amount: 1 }))?.sharedDelivery).toMatchObject({ collect_amount: 300_000 });
  });

  it('kiện riêng, hoặc mốc khác: không gửi', async () => {
    expect((await run('shipped', { order_id: a, order_ids: [a], carrier_order_code: 'X1', cod_amount: 1 }))?.sharedDelivery).toBeUndefined();
    expect((await run('packed', { order_id: a, order_ids: [a, b], carrier_order_code: 'X1', cod_amount: 1 }))?.sharedDelivery).toBeUndefined();
  });
});

describe('trackingCodeForOrder', () => {
  it('kiện của đơn → mọi kiện có mã → mã vận đơn chung', () => {
    const a = new Types.ObjectId();
    expect(trackingCodeForOrder({ tracking_code: 'SHP-1', carrier_parcels: [{ order_id: a, carrier_order_code: 'X1' }, { order_id: new Types.ObjectId(), carrier_order_code: 'X2' }] }, a)).toBe('X1');
    expect(trackingCodeForOrder({ tracking_code: 'SHP-1', carrier_parcels: [{ order_id: new Types.ObjectId(), carrier_order_code: 'X2' }, { order_id: null, carrier_order_code: 'X3' }] }, a)).toBe('X2, X3');
    expect(trackingCodeForOrder({ tracking_code: 'SHP-1', carrier_parcels: [{ order_id: a, carrier_order_code: null }] }, a)).toBe('SHP-1');
    // AOFP-224 — kiện gộp: đơn phụ (không phải đơn chủ) vẫn nhận đúng mã kiện của mình.
    const b = new Types.ObjectId();
    expect(trackingCodeForOrder({ tracking_code: 'SHP-1', carrier_parcels: [{ order_id: a, order_ids: [a, b], carrier_order_code: 'X9' }, { order_id: new Types.ObjectId(), carrier_order_code: 'X2' }] }, b)).toBe('X9');
  });
});

describe('MarketplaceWritebackService — AOFP-330 AC3', () => {
  const orders = [{ _id: new Types.ObjectId(), platform: 'aurelle', platform_order_id: '720000001', shop_id: 'S1' }];

  it('còn dòng cũ hơn của cùng nhóm đang chờ → dòng này đợi, không gọi sàn', async () => {
    const { service, updateOrderStatus, outboxModel } = build({ rows: [makeRow()], orders });
    outboxModel.exists.mockResolvedValue({ _id: new Types.ObjectId() });
    const result = await service.processPending();
    expect(result.skipped).toBe(1);
    expect(updateOrderStatus).not.toHaveBeenCalled();
  });

  it('21/12/2026 — nhóm mẫu (is_demo) → bỏ qua ngay, không gọi website, không báo Admin', async () => {
    const notify = jest.fn().mockResolvedValue(undefined);
    const { service, updateOrderStatus, outboxUpdate } = build({ rows: [makeRow()], orders, notify, demoGroup: true });
    const result = await service.processPending();
    expect(result.skipped).toBe(1);
    expect(updateOrderStatus).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    expect(outboxUpdate.mock.calls.at(-1)?.[1].$set.state).toBe('skipped');
  });

  it('lỗi lần thứ 8 → failed + báo Admin', async () => {
    const notify = jest.fn().mockResolvedValue(undefined);
    const { service, outboxUpdate } = build({
      rows: [makeRow({ attempts: MAX_WRITEBACK_ATTEMPTS - 1 })],
      orders,
      updateOrderStatus: jest.fn<Promise<void>, [string, Record<string, unknown>]>().mockRejectedValue(new Error('500')),
      notify,
    });
    const result = await service.processPending();
    expect(result.failed).toBe(1);
    expect(outboxUpdate.mock.calls.at(-1)?.[1].$set.state).toBe('failed');
    // 21/12/2026 — hạ xuống warning (không vào tab Khẩn, không email ngay).
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ recipientRole: UserRole.ADMIN, severity: 'warning' }));
  });

  it('retry: chỉ dòng failed về pending với attempts 0; không còn failed → 404', async () => {
    const { service, outboxUpdate } = build({ rows: [] });
    const id = new Types.ObjectId().toHexString();
    outboxUpdate.mockResolvedValueOnce({ matchedCount: 1 });
    await expect(service.retry(id)).resolves.toEqual({ id, state: 'pending' });
    expect(outboxUpdate.mock.calls[0]?.[0]).toEqual({ _id: new Types.ObjectId(id), state: 'failed' });
    expect(outboxUpdate.mock.calls[0]?.[1].$set).toMatchObject({ state: 'pending', attempts: 0 });
    outboxUpdate.mockResolvedValueOnce({ matchedCount: 0 });
    await expect(service.retry(id)).rejects.toMatchObject({ status: 404 });
    await expect(service.retry('not-an-id')).rejects.toMatchObject({ status: 404 });
  });
});

describe('AOFP-393 — nhóm gộp đơn AURELLE + Chợ Phiên', () => {
  it('mỗi đơn báo về đúng sàn của nó, token lấy theo sàn + shop', async () => {
    const aurelle = jest.fn<Promise<void>, [string, Record<string, unknown>]>().mockResolvedValue(undefined);
    const chophien = jest.fn<Promise<void>, [string, Record<string, unknown>]>().mockResolvedValue(undefined);
    const integration = { getValidAccessToken: jest.fn((shopId: string, platform: string) => Promise.resolve(`tok-${platform}-${shopId}`)) };
    const service = new MarketplaceWritebackService(
      { find: jest.fn(() => chain([makeRow()])), updateOne: jest.fn().mockResolvedValue({}), exists: jest.fn().mockResolvedValue(null) } as never,
      {
        find: jest.fn(() => chain([
          { platform: 'aurelle', platform_order_id: '710000001', shop_id: '200000000101' },
          { platform: 'chophien', platform_order_id: '720000001', shop_id: '200000000201' },
        ])),
        findOne: jest.fn(() => chain(null)),
      } as never,
      { findById: jest.fn(() => chain(null)) } as never,
      integration as never,
      {
        [MarketplacePlatform.AURELLE]: { updateOrderStatus: aurelle },
        [MarketplacePlatform.CHOPHIEN]: { updateOrderStatus: chophien },
      } as never,
      { findById: jest.fn(() => chain(null)) } as never,
      undefined,
    );

    await expect(service.processPending()).resolves.toMatchObject({ sent: 1 });
    expect(aurelle).toHaveBeenCalledWith('tok-aurelle-200000000101', expect.objectContaining({ orderId: '710000001' }));
    expect(chophien).toHaveBeenCalledWith('tok-chophien-200000000201', expect.objectContaining({ orderId: '720000001' }));
  });
});
