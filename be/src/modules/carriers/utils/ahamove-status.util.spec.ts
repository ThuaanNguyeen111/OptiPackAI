import { ahamovePhoneToLocal, ahamoveRootOrderId, mapAhamoveOrder } from './ahamove-status.util';

const drop = (status = '', extra: Record<string, unknown> = {}): Record<string, unknown>[] => [
  { address: 'Kho' },
  { address: 'Khách', tracking_number: 'SHP-1-1', status, ...extra },
];

describe('ahamove-status.util — trạng thái Ahamove → mã kiểu GHN', () => {
  it.each([
    ['IDLE', '', '', 'ready_to_pick'],
    ['ASSIGNING', '', '', 'ready_to_pick'],
    ['ACCEPTED', 'BOARDED', '', 'picking'],
    ['ACCEPTED', 'ARRIVED', '', 'picking'],
    ['IN PROCESS', 'COMPLETING', '', 'delivering'],
    ['IN PROCESS', '', 'FAILED', 'delivery_fail'],
    ['COMPLETED', '', 'COMPLETED', 'delivered'],
    ['COMPLETED', '', '', 'delivered'],
    ['COMPLETED', '', 'FAILED', 'delivery_fail'],
    ['COMPLETED', 'IN_RETURN', 'FAILED', 'returning'],
    ['COMPLETED', 'RETURNED', 'FAILED', 'returned'],
    ['CANCELLED', '', '', 'cancel'],
  ])('%s / %s / điểm giao %s → %s', (status, sub, dropStatus, expected) => {
    expect(mapAhamoveOrder({ status, sub_status: sub, path: drop(dropStatus) }).status).toBe(expected);
  });

  it('trạng thái lạ → null', () => {
    expect(mapAhamoveOrder({ status: 'WHATEVER' }).status).toBeNull();
  });

  it('thời điểm = mốc mới nhất (giây Unix); lý do huỷ / thất bại; tài xế', () => {
    const cancelled = mapAhamoveOrder({ status: 'CANCELLED', create_time: 1764560000, cancel_time: 1764560600.5, cancel_comment: 'Auto cancel, no driver accepted' });
    expect(cancelled.at?.getTime()).toBe(1764560600500);
    expect(cancelled.reason).toBe('Auto cancel, no driver accepted');

    const failed = mapAhamoveOrder({ status: 'COMPLETED', supplier_id: '84901234567', supplier_name: ' Tài xế A ', path: drop('FAILED', { fail_comment: 'Khách không nghe máy', fail_time: 1764570000 }) });
    expect(failed.reason).toBe('Khách không nghe máy');
    expect(failed.at?.getTime()).toBe(1764570000000);
    expect(failed.driverName).toBe('Tài xế A');
    expect(failed.driverPhone).toBe('0901234567');

    expect(mapAhamoveOrder({ status: 'ASSIGNING' }).at).toBeNull();
  });

  it('mã đơn của điểm giao bỏ hậu tố -i; SĐT 84… → 0…', () => {
    expect(ahamoveRootOrderId('26ABCDEF-1')).toBe('26ABCDEF');
    expect(ahamoveRootOrderId('26ABCDEF')).toBe('26ABCDEF');
    expect(ahamovePhoneToLocal('84901234567')).toBe('0901234567');
    expect(ahamovePhoneToLocal('0901234567')).toBe('0901234567');
    expect(ahamovePhoneToLocal('')).toBeNull();
  });
});
