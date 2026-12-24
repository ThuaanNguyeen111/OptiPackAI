import { ShipmentStatus } from './enums/shipment-status.enum';
import { canConfirmLost, customerStatusOfOrder, settleOrder, shipmentStatusWithoutLost } from './lost-parcel.util';

const lost = { carrier_status: 'lost', lost_confirmed_at: new Date() };
const A = 'a'.repeat(24);
const B = 'b'.repeat(24);

describe('kiện mất — hàm tính', () => {
  it('chỉ xác nhận được khi hãng đã báo mất, hỏng hoặc tiêu huỷ, và chưa xác nhận', () => {
    expect(['lost', 'damage', 'scrap'].every((s) => canConfirmLost({ carrier_status: s }))).toBe(true);
    expect(['exception', 'delivering', null].some((s) => canConfirmLost({ carrier_status: s }))).toBe(false);
    expect(canConfirmLost(lost)).toBe(false);
  });

  it('trạng thái vận đơn bỏ kiện đã mất; mất hết thì "mất hàng"', () => {
    expect(shipmentStatusWithoutLost([lost, { carrier_status: 'delivered' }])).toBe(ShipmentStatus.DELIVERED);
    expect(shipmentStatusWithoutLost([lost, { carrier_status: 'delivering' }])).toBe(ShipmentStatus.OUT_FOR_DELIVERY);
    expect(shipmentStatusWithoutLost([lost, lost])).toBe(ShipmentStatus.LOST);
    // Hãng mới báo, chưa ai xác nhận: vận đơn đứng yên.
    expect(shipmentStatusWithoutLost([{ carrier_status: 'lost' }, { carrier_status: 'delivered' }])).toBeNull();
  });

  it('khách thấy: một kiện quay về không kéo cả đơn thành "đang hoàn" khi kiện kia vẫn được giao', () => {
    const parcels = [
      { order_id: A, carrier_status: 'returning' },
      { order_id: A, carrier_status: 'delivering' },
      { order_id: B, carrier_status: 'picked' },
    ];
    expect(customerStatusOfOrder(parcels, A)).toBe(ShipmentStatus.OUT_FOR_DELIVERY);
    expect(customerStatusOfOrder([{ order_id: A, carrier_status: 'returning' }], A)).toBe(ShipmentStatus.RETURNING_TO_WAREHOUSE);
  });

  describe('kết cục của đơn', () => {
    const sent = [{ sku: 'AO', quantity: 1 }, { sku: 'QUAN', quantity: 2 }];
    const ao = { items: [{ sku: 'AO', quantity: 1 }], amount: 100 };
    const quan = { items: [{ sku: 'QUAN', quantity: 2 }], amount: 200 };

    it('còn phần chưa ngã ngũ thì chưa kết luận', () => {
      expect(settleOrder(sent, [{ state: 'received', ...ao }, { state: 'open', ...quan }])).toBeNull();
      expect(settleOrder(sent, [])).toBeNull();
    });

    it('nhận đủ (kể cả nhờ lần gửi lại) thì đã giao', () => {
      expect(settleOrder(sent, [{ state: 'received', ...ao }, { state: 'received', ...quan }])).toEqual({ status: 'delivered' });
    });

    it('nhận một phần: ghi số nhận được và số tiền đã trả', () => {
      expect(settleOrder(sent, [{ state: 'received', ...ao }, { state: 'refused', ...quan }])).toEqual({
        status: 'delivered',
        partial: {
          received: [{ sku: 'AO', quantity: 1 }, { sku: 'QUAN', quantity: 0 }],
          collected: 100,
          reason: 'Phần còn lại bị hãng vận chuyển làm mất và bạn không nhận gửi lại.',
        },
      });
      expect(settleOrder(sent, [{ state: 'returned', ...ao }, { state: 'received', ...quan }])?.partial?.reason).toContain('quay về cửa hàng');
      // Đơn gửi lại nhưng kho không đủ hàng, chỉ giao phần có sẵn.
      expect(settleOrder(sent, [{ state: 'received', ...ao }])?.partial?.reason).toContain('không còn đủ hàng');
    });

    it('không nhận được gì: đang về, đã về kho, hoặc mất hết và khách thôi nhận', () => {
      expect(settleOrder(sent, [{ state: 'returning', ...ao }, { state: 'refused', ...quan }])).toEqual({ status: 'shipped_back' });
      expect(settleOrder(sent, [{ state: 'returned', ...ao }, { state: 'refused', ...quan }])).toEqual({ status: 'returned' });
      expect(settleOrder(sent, [{ state: 'refused', ...ao }, { state: 'refused', ...quan }])).toEqual({ status: 'lost_canceled' });
    });
  });
});
