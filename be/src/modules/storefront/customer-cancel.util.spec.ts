import { canCustomerCancel, CUSTOMER_CANCELLABLE_FILTER, isCancelLockedByPicking, type CancellableOrder } from './customer-cancel.util';

const order = (over: Partial<CancellableOrder> = {}): CancellableOrder => ({
  status: 'pending',
  fulfillment_status: 'awaiting_packaging',
  tracking_stage: null,
  short_ship_confirmation: null,
  backorder: null,
  ...over,
});

describe('khách tự hủy đơn website', () => {
  it.each<[string, CancellableOrder, boolean, boolean]>([
    ['kho chưa lấy hàng', order(), true, false],
    ['đơn cũ chưa có tracking_stage', order({ tracking_stage: undefined }), true, false],
    ['kho đã lấy hàng', order({ tracking_stage: 'processing' }), false, true],
    ['đã lấy hàng, shop đang hỏi khách về giao thiếu', order({ tracking_stage: 'processing', short_ship_confirmation: { status: 'pending' } }), true, false],
    ['khách đã đồng ý giao thiếu', order({ tracking_stage: 'processing', short_ship_confirmation: { status: 'accepted' } }), false, true],
    ['hàng tạm hết, chờ bổ sung', order({ tracking_stage: 'processing', backorder: { items: [] } }), true, false],
    ['đã đóng gói', order({ fulfillment_status: 'packed', tracking_stage: 'packed' }), false, false],
    ['đã hủy', order({ status: 'cancelled' }), false, false],
  ])('%s', (_name, input, canCancel, locked) => {
    expect(canCustomerCancel(input)).toBe(canCancel);
    expect(isCancelLockedByPicking(input)).toBe(locked);
  });

  it('điều kiện trong lệnh hủy khớp đúng luật trên', () => {
    expect(CUSTOMER_CANCELLABLE_FILTER).toEqual({
      status: 'pending',
      fulfillment_status: 'awaiting_packaging',
      $or: [{ tracking_stage: { $ne: 'processing' } }, { 'short_ship_confirmation.status': 'pending' }, { backorder: { $ne: null } }],
    });
  });
});
