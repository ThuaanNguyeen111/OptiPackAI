import { nativeRouteFor } from '@/features/notifications/notification-nav';
import { URGENT_TILES } from '@/features/overview/overview-model';
import { bookingProblems, readShippingParams } from '@/features/shipping/shipping-model';
import { mapShipment, type Shipment } from '@optipack/ops-core/shipments';

const shipment = (patch: Record<string, unknown>): Shipment =>
  mapShipment({ id: 'a'.repeat(24), shipmentCode: 'SHP-1', status: 'awaiting_pickup', carrierName: 'GHN', ...patch }) as Shipment;

describe('Tổng quan → vận đơn đặt hãng lỗi', () => {
  it('ô «Lỗi đặt vận đơn» mở tab Chờ hãng lấy, chỉ hiện vận đơn lỗi', () => {
    const tile = URGENT_TILES.danger.find((row) => row.key === 'carrierBookingErrors');
    const route = nativeRouteFor(tile?.path ?? '');
    expect(route).toBe('/shipping?tab=awaiting_pickup&issue=booking');
    expect(readShippingParams({ tab: 'awaiting_pickup', issue: 'booking' })).toEqual({ tab: 'awaiting_pickup', bookingOnly: true });
    expect(nativeRouteFor('/app/shipping')).toBe('/shipping');
    expect(nativeRouteFor('/app/shipping?groupId=g1')).toBe('/shipment-new/g1');
  });

  it('tab lạ hoặc không có tham số thì không đổi tab', () => {
    expect(readShippingParams({})).toBeNull();
    expect(readShippingParams({ tab: 'la_la' })).toBeNull();
    expect(readShippingParams({ tab: 'delivery_failed' })).toEqual({ tab: 'delivery_failed', bookingOnly: false });
  });

  it('câu lỗi: theo kiện nếu có, không thì lỗi chung của vận đơn (bỏ mã máy)', () => {
    expect(bookingProblems(shipment({}))).toEqual([]);
    expect(bookingProblems(shipment({ carrierBookingError: 'GHN_ERR: Số điện thoại không hợp lệ' })))
      .toEqual(['Chưa tạo được vận đơn GHN: Số điện thoại không hợp lệ']);
    const parcels = bookingProblems(shipment({
      carrierBookingError: 'X: chung',
      carrierParcels: [{ parcelNo: 1, carrierOrderCode: 'GHN1' }, { parcelNo: 2, bookingError: 'FROM_ADDRESS_CONVERT_FAIL: Sai địa chỉ lấy hàng' }],
    }));
    expect(parcels).toEqual(['Chưa tạo được vận đơn GHN cho kiện 2: Sai địa chỉ lấy hàng']);
  });
});
