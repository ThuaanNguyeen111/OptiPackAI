import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { CreateShipmentScreen } from '@/features/shipping/CreateShipmentScreen';
import { shipping } from '@/features/shipping/shipping-repository';
import { ApiError } from '@/lib/api/api-error';
import type { PickGroup } from '@/features/picking/picking-model';

jest.mock('@/features/auth/auth-store', () => ({ api: {}, authStore: { getState: () => ({}) }, useAuth: jest.fn() }));
jest.mock('@/features/web/web-documents', () => ({ openDocument: jest.fn(async () => undefined) }));
jest.mock('@/features/web/web-store', () => ({ openWeb: jest.fn() }));
jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: (_, name) => (name === '__esModule' ? true : () => null) }));
jest.mock('@/theme/theme', () => ({ useTheme: () => ({ hex: {} }) }));

const shifts = [
  { id: 11, title: 'Ca chiều', from: '2026-12-24T05:00:00.000Z', to: '2026-12-24T11:00:00.000Z' },
  { id: 12, title: 'Ca sáng mai', from: '2026-12-25T00:00:00.000Z', to: '2026-12-25T05:00:00.000Z' },
];

describe('ca đã chọn khi tạo vận đơn bị lỗi', () => {
  let create: jest.SpyInstance;
  let load: jest.SpyInstance;
  beforeEach(async () => {
    jest.spyOn(shipping, 'group').mockResolvedValue({ id: 'g', code: 'NG-1', platform: 'aurelle', orderCount: 1 } as PickGroup);
    jest.spyOn(shipping, 'quote').mockResolvedValue({
      quotes: [{ carrierCode: 'GHN', carrierName: 'GHN', serviceCode: 'LIGHT', serviceName: 'Nhẹ', etaMinDays: 2, etaMaxDays: 2, totalCostVnd: 1, isSample: false, isLive: true, unavailableReason: null, assumptions: [] }],
      recommended: null,
    });
    jest.spyOn(shipping, 'recipients').mockResolvedValue([]);
    load = jest.spyOn(shipping, 'pickupShifts').mockClear().mockResolvedValue(shifts);
    create = jest.spyOn(shipping, 'create').mockClear();
    await render(<CreateShipmentScreen groupId="g" />);
    await waitFor(() => expect(screen.getByText('7h–12h · 25/12')).toBeTruthy());
    await fireEvent.press(screen.getByText('7h–12h · 25/12'));
  });
  const submit = () => act(async () => { fireEvent.press(screen.getByText('Tạo vận đơn & in nhãn')); });

  it('lỗi khác: bấm lại vẫn gửi đúng ca đã chọn', async () => {
    create.mockRejectedValue(new ApiError('Địa chỉ không hợp lệ', { status: 409, errorCode: 'CARRIER_ADDRESS_CONFLICT' }));
    await submit();
    await submit();
    expect(create.mock.calls.map((call) => call[3])).toEqual([12, 12]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('ca đã đóng: tải lại danh sách ca', async () => {
    create.mockRejectedValue(new ApiError('Ca không còn nhận', { status: 409, errorCode: 'SHP_PICKUP_SHIFT_UNAVAILABLE' }));
    await submit();
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });
});
