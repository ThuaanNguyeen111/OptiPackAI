import { GroupFulfillmentStatus as G } from '../../order-groups/enums/group-fulfillment-status.enum';
import { OrderStatus } from '../../orders/enums/order-status.enum';
import { ShipmentStatus as S } from '../../shipments/enums/shipment-status.enum';
import { stepsDone } from './money.service';

describe('stepsDone (AOFP-762): đơn đã qua mấy bước nhận, đóng, gửi, giao', () => {
  const order = { status: OrderStatus.PENDING };

  it('đi lần lượt từng bước', () => {
    expect(stepsDone(order, undefined, undefined)).toBe(0);
    expect(stepsDone(order, G.PICKED, undefined)).toBe(0);
    expect(stepsDone(order, G.PACKED, undefined)).toBe(1);
    expect(stepsDone(order, G.SHIPPED, S.AWAITING_PICKUP)).toBe(2);
    expect(stepsDone(order, G.DELIVERED, S.DELIVERED)).toBe(3);
  });

  it('hủy vận đơn thì quay lại bước đã đóng; giao thất bại vẫn là đã gửi', () => {
    expect(stepsDone(order, G.PACKED, S.CANCELLED)).toBe(1);
    expect(stepsDone(order, G.SHIPPED, S.DELIVERY_FAILED)).toBe(2);
    expect(stepsDone(order, G.RETURNED, S.RETURNED_TO_WAREHOUSE)).toBe(2);
  });

  it('khách nhận rồi mới trả hàng vẫn tính là đã giao', () => {
    expect(stepsDone(order, G.RETURNING, S.DELIVERED)).toBe(3);
    expect(stepsDone({ status: OrderStatus.CANCELED }, G.CANCELED, S.DELIVERED)).toBe(3);
  });

  it('đơn hủy trước khi đóng: chưa qua bước nào', () => {
    expect(stepsDone({ status: OrderStatus.CANCELED }, G.CANCELED, undefined)).toBe(0);
  });
});
