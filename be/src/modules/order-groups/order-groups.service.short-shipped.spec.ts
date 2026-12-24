import { OrderGroupPickingService } from './order-group-picking.service';
import { parseMasterSkuCode } from '../master-skus/master-skus.service';

describe('OrderGroupPickingService.allocateShortage (22/10/2026)', () => {
  it('chia số đã lấy cho đơn cũ trước; chỉ trả đơn bị thiếu', () => {
    const orders = [
      { _id: 'o1', items: [{ sku: 'A', quantity: 2 }] },
      { _id: 'o2', items: [{ sku: 'A', quantity: 2 }, { sku: 'B', quantity: 1 }] },
    ];
    const out = OrderGroupPickingService.allocateShortage(orders, new Map([['A', 3], ['B', 1]]));
    expect(out).toEqual([{ orderId: 'o2', items: [{ sku: 'A', ordered: 2, shipped: 1 }, { sku: 'B', ordered: 1, shipped: 1 }] }]);
  });

  it('bỏ dòng đã hủy; đủ hàng → rỗng', () => {
    const orders = [{ _id: 'o1', items: [{ sku: 'A', quantity: 1 }, { sku: 'B', quantity: 3, status: 'canceled' }] }];
    expect(OrderGroupPickingService.allocateShortage(orders, new Map([['A', 1]]))).toEqual([]);
  });
});

describe('OrderGroupPickingService.shortAmountOf (26/11/2026)', () => {
  it('đặt 3 giao 2 → tiền 1 cái; bỏ dòng đã hủy; giao đủ → 0', () => {
    const items = [
      { sku: 'QUAN-006-TRANG-L', unit_price: 200000, status: 'canceled' },
      { sku: 'QUAN-006-TRANG-L', unit_price: 200000 },
      { sku: 'AO-001-DEN-M', unit_price: 150000 },
    ];
    expect(OrderGroupPickingService.shortAmountOf(items, [
      { sku: 'QUAN-006-TRANG-L', ordered: 3, shipped: 2 },
      { sku: 'AO-001-DEN-M', ordered: 1, shipped: 1 },
    ])).toBe(200000);
    expect(OrderGroupPickingService.shortAmountOf(items, [{ sku: 'AO-001-DEN-M', ordered: 2, shipped: 0 }])).toBe(300000);
  });
});

describe('decidePartial với đơn gửi lại vì mất kiện', () => {
  it('giao phần có sẵn → tiền thu hộ bỏ món không giao, không hỏi khách trên website', async () => {
    const order = { _id: 'res1', platform: 'aurelle', origin: 'replacement', items: [{ sku: 'AO', quantity: 1, unit_price: 300000 }, { sku: 'QUAN', quantity: 1, unit_price: 200000 }] };
    const group = { _id: 'g1', __v: 3, fulfillment_status: 'partial_needs_review', pick_round: 0 };
    const updateOne = jest.fn().mockResolvedValue({});
    const query = { sort: () => query, select: () => query, lean: () => Promise.resolve([order]) };
    const service = Object.create(OrderGroupPickingService.prototype) as OrderGroupPickingService;
    Object.assign(service, {
      logger: { error: jest.fn() },
      core: {
        loadGroupOrThrow: () => Promise.resolve(group),
        getPickedSkuQuantities: () => Promise.resolve(new Map([['AO', 1]])),
        transitionFulfillmentStatus: () => Promise.resolve({ ...group, fulfillment_status: 'picked' }),
      },
      orderModel: { find: () => query, updateOne },
      activityLogModel: { create: jest.fn().mockResolvedValue({}) },
    });
    expect((await service.decidePartial('g1', true, 3)).fulfillment_status).toBe('picked');
    expect(updateOne.mock.calls).toEqual([[{ _id: 'res1' }, { $set: { short_shipped_amount: 200000 } }]]);
  });
});

describe('parseMasterSkuCode (22/10/2026)', () => {
  it('tách đúng quy tắc', () => {
    expect(parseMasterSkuCode('athun-005-den-m')).toEqual({ category_code: 'ATHUN', model_no: 5, color_code: 'DEN', size: 'M' });
    expect(parseMasterSkuCode('GIAY-012-TRANG-40.5')).toEqual({ category_code: 'GIAY', model_no: 12, color_code: 'TRANG', size: '40.5' });
  });
  it('sai dạng / số mẫu 000 → null', () => {
    expect(parseMasterSkuCode('SKU-RANDOM-1')).toBeNull();
    expect(parseMasterSkuCode('ATHUN-000-DEN-M')).toBeNull();
    expect(parseMasterSkuCode('ATHUN-05-DEN-M')).toBeNull();
  });
});
