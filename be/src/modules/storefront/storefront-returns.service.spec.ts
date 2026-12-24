import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { StorefrontReturnsService } from './storefront-returns.service';
import type { CreateStorefrontReturnDto } from './dto/storefront.dto';

const customerId = new Types.ObjectId().toString();
const orderId = new Types.ObjectId();

function orderDoc(overrides: Record<string, unknown> = {}) {
  return {
    _id: orderId,
    order_number: 'KA-1',
    public_order_id: 720000010,
    fulfillment_status: 'delivered',
    fulfillment_updated_at: new Date(Date.now() - 2 * 86_400_000),
    ...overrides,
  };
}

function build(options: {
  order?: Record<string, unknown> | null;
  open?: boolean;
  items?: { sku_snapshot: string; quantity: number }[];
  earlier?: { items: { sku: string; quantity: number }[] }[];
  createError?: unknown;
  stock?: number;
}) {
  const created = {
    _id: new Types.ObjectId(),
    id: 'ret1',
    order_id: orderId,
    type: 'return_refund',
    status: 'requested',
    items: [],
    exchange_items: [],
    customer_note: '',
    rma_code: null,
    decision_note: null,
    created_at: new Date(),
    updated_at: new Date(),
  };
  const returnCreate = options.createError
    ? jest.fn<Promise<object>, [Record<string, unknown>]>().mockRejectedValue(options.createError)
    : jest.fn<Promise<object>, [Record<string, unknown>]>().mockResolvedValue(created);
  const eventCreate = jest.fn<Promise<object>, [Record<string, unknown>]>().mockResolvedValue({});
  const notify = jest.fn();
  const returnModel = {
    exists: jest.fn().mockResolvedValue(options.open ? { _id: new Types.ObjectId() } : null),
    find: jest.fn(() => ({ select: () => ({ lean: () => Promise.resolve(options.earlier ?? []) }) })),
    create: returnCreate,
  };
  const service = new StorefrontReturnsService(
    { findOne: jest.fn().mockResolvedValue(options.order === undefined ? orderDoc() : options.order) } as never,
    { find: () => ({ lean: () => Promise.resolve(options.items ?? [{ sku_snapshot: 'A-M', quantity: 2 }, { sku_snapshot: 'B-L', quantity: 1 }]) }) } as never,
    returnModel as never,
    { create: eventCreate } as never,
    { notifyReturnRequested: notify } as never,
    undefined,
    { find: () => ({ lean: () => Promise.resolve(['A-M', 'B-L'].map((sku) => ({ _id: sku, sku, variant_name: sku, is_active: true, stock_source: 'optipack' }))) }) } as never,
    { find: () => ({ lean: () => Promise.resolve(['A-M', 'B-L'].map((id) => ({ variant_id: id, quantity_on_hand: options.stock ?? 9, reserved_quantity: 0 }))) }) } as never,
  );
  return { service, returnCreate, eventCreate, notify, returnModel };
}

const dto = (items: { sku: string; quantity: number }[]): CreateStorefrontReturnDto => ({
  type: 'return_refund',
  items: items.map((item) => ({ ...item, reason_code: 'size_not_fit' })),
  customer_note: ' Chật quá ',
});

describe('StorefrontReturnsService.create', () => {
  it('không tìm thấy đơn của khách → 404', async () => {
    const { service } = build({ order: null });
    await expect(service.create(customerId, orderId.toString(), dto([{ sku: 'A-M', quantity: 1 }]))).rejects.toBeInstanceOf(NotFoundException);
  });

  it('đơn chưa giao → 409', async () => {
    const { service } = build({ order: orderDoc({ fulfillment_status: 'shipped' }) });
    await expect(service.create(customerId, orderId.toString(), dto([{ sku: 'A-M', quantity: 1 }]))).rejects.toBeInstanceOf(ConflictException);
  });

  it('quá 15 ngày kể từ khi nhận hàng → 409', async () => {
    const { service } = build({ order: orderDoc({ fulfillment_updated_at: new Date(Date.now() - 16 * 86_400_000) }) });
    await expect(service.create(customerId, orderId.toString(), dto([{ sku: 'A-M', quantity: 1 }]))).rejects.toMatchObject({
      response: { error_code: 'SF_RETURN_WINDOW_EXPIRED' },
    });
  });

  it('đang có yêu cầu mở → 409', async () => {
    const { service } = build({ open: true });
    await expect(service.create(customerId, orderId.toString(), dto([{ sku: 'A-M', quantity: 1 }]))).rejects.toMatchObject({
      response: { error_code: 'SF_RETURN_OPEN_EXISTS' },
    });
  });

  it.each([
    ['SKU không thuộc đơn', [{ sku: 'ZZZ', quantity: 1 }]],
    ['vượt số lượng đã mua', [{ sku: 'A-M', quantity: 3 }]],
    ['khai trùng SKU', [{ sku: 'B-L', quantity: 1 }, { sku: 'B-L', quantity: 1 }]],
  ])('%s → 400', async (_name, items) => {
    const { service, returnCreate } = build({});
    await expect(service.create(customerId, orderId.toString(), dto(items))).rejects.toBeInstanceOf(BadRequestException);
    expect(returnCreate).not.toHaveBeenCalled();
  });

  it('trừ số đã trả ở các yêu cầu trước (không rejected/canceled)', async () => {
    const { service } = build({ earlier: [{ items: [{ sku: 'A-M', quantity: 2 }] }] });
    await expect(service.create(customerId, orderId.toString(), dto([{ sku: 'A-M', quantity: 1 }]))).rejects.toBeInstanceOf(BadRequestException);
  });

  // 21/12/2026 — chỉ nhận trả TOÀN BỘ đơn.
  it.each([
    ['chỉ trả 1 trong 2 sản phẩm', [{ sku: 'A-M', quantity: 2 }]],
    ['trả đủ sản phẩm nhưng thiếu số lượng', [{ sku: 'A-M', quantity: 1 }, { sku: 'B-L', quantity: 1 }]],
  ])('%s → 400 SF_RETURN_PARTIAL_NOT_ALLOWED', async (_name, items) => {
    const { service, returnCreate } = build({});
    await expect(service.create(customerId, orderId.toString(), dto(items))).rejects.toMatchObject({
      response: { error_code: 'SF_RETURN_PARTIAL_NOT_ALLOWED' },
    });
    expect(returnCreate).not.toHaveBeenCalled();
  });

  describe('đổi sản phẩm (khách chọn đổi thay vì hoàn tiền)', () => {
    const all = [{ sku: 'A-M', quantity: 2 }, { sku: 'B-L', quantity: 1 }];
    const exchange = (reason_code: string): CreateStorefrontReturnDto => ({ type: 'exchange', items: all.map((item) => ({ ...item, reason_code })) });

    it.each(['defective', 'wrong_item', 'not_as_described'])('%s: ghi đổi lấy đúng sản phẩm đã mua', async (reason) => {
      const { service, returnCreate } = build({});
      await service.create(customerId, orderId.toString(), exchange(reason));
      expect(returnCreate).toHaveBeenCalledWith(expect.objectContaining({ type: 'exchange', exchange_items: all }));
    });

    it('lý do không do cửa hàng → 400', async () => {
      const { service, returnCreate } = build({});
      await expect(service.create(customerId, orderId.toString(), exchange('changed_mind'))).rejects.toMatchObject({ response: { error_code: 'SF_EXCHANGE_INVALID' } });
      expect(returnCreate).not.toHaveBeenCalled();
    });

    it('không còn đủ hàng để đổi → 400, mời chọn hoàn tiền', async () => {
      const { service, returnCreate } = build({ stock: 1 });
      await expect(service.create(customerId, orderId.toString(), exchange('defective'))).rejects.toMatchObject({ response: { error_code: 'SF_OUT_OF_STOCK' } });
      expect(returnCreate).not.toHaveBeenCalled();
    });
  });

  it('phần người bán báo giao thiếu không bắt khách trả', async () => {
    const { service, returnCreate } = build({
      items: [{ sku_snapshot: 'A-M', quantity: 2, short_quantity: 1 }, { sku_snapshot: 'B-L', quantity: 1 }] as never,
    });
    await service.create(customerId, orderId.toString(), dto([{ sku: 'A-M', quantity: 1 }, { sku: 'B-L', quantity: 1 }]));
    expect(returnCreate).toHaveBeenCalledTimes(1);
  });

  it('hợp lệ: tạo yêu cầu, ghi hành trình của khách, báo OptiPack qua webhook', async () => {
    const { service, returnCreate, eventCreate, notify } = build({});
    const result = await service.create(customerId, orderId.toString(), dto([{ sku: 'A-M', quantity: 2 }, { sku: 'B-L', quantity: 1 }]));

    expect(returnCreate.mock.calls[0]?.[0]).toMatchObject({
      type: 'return_refund',
      public_order_id: 720000010,
      customer_note: 'Chật quá',
      items: [{ sku: 'A-M', quantity: 2, reason_code: 'size_not_fit' }, { sku: 'B-L', quantity: 1, reason_code: 'size_not_fit' }],
    });
    expect(eventCreate.mock.calls[0]?.[0]).toMatchObject({ status: 'return_requested', source: 'customer' });
    expect(notify).toHaveBeenCalledWith(720000010, expect.any(String));
    expect(result).toMatchObject({ status: 'requested', orderNumber: 'KA-1' });
  });

  it('2 lần bấm cùng lúc (E11000) → 409 thay vì 500', async () => {
    const { service } = build({ createError: { code: 11000 } });
    await expect(service.create(customerId, orderId.toString(), dto([{ sku: 'A-M', quantity: 2 }, { sku: 'B-L', quantity: 1 }]))).rejects.toMatchObject({
      response: { error_code: 'SF_RETURN_OPEN_EXISTS' },
    });
  });
});
