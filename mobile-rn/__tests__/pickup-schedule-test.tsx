import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { UserRole } from '@/features/auth/auth-models';
import { HandoverScanner } from '@/features/shipping/HandoverScanner';
import { canHandOver, matchHandover, scannedParcels } from '@/features/shipping/handover-model';
import { shipping } from '@/features/shipping/shipping-repository';
import { shipmentActions } from '@/features/shipping/shipping-model';
import { ApiError } from '@/lib/api/api-error';
import type { ScheduleParcel, ScheduleRow } from '@optipack/ops-core/pickup-schedule';
import { mapShipment, pickupMissed, type Shipment } from '@optipack/ops-core/shipments';

jest.mock('@/features/auth/auth-store', () => ({ api: {}, authStore: { getState: () => ({}) }, useAuth: jest.fn() }));
let mockScan: (code: string) => void = () => undefined;
jest.mock('@/components/ScannerView', () => ({
  CameraButton: () => null,
  ScannerView: ({ onScan }: { onScan: (code: string) => void }) => { mockScan = onScan; return null; },
}));
jest.mock('@/features/picking/PickGroupScreen', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { ScanBand: ({ feedback }: { feedback: { text: string } | null }) => <Text>{feedback?.text ?? ''}</Text> };
});
jest.mock('lucide-react-native', () => new Proxy({}, { get: (_, name) => (name === '__esModule' ? true : () => null) }));
jest.mock('@/theme/theme', () => ({ useTheme: () => ({ hex: {} }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const parcel = (parcelNo: number, carrierOrderCode: string | null, over: Partial<ScheduleParcel> = {}): ScheduleParcel => ({
  parcelNo, carrierOrderCode, weightG: 500, carrierStatus: 'ready_to_pick', waiting: true, atShop: true, handedOverAt: null, handedOverByName: null, missingReason: null, ...over,
});
const row = (id: string, carrierCode: string, parcels: ScheduleParcel[]): ScheduleRow => ({
  shipmentId: id, shipmentCode: `SHP-261224-${id}`, orderGroupId: `g-${id}`, groupCode: `NG-261224-${id}`, carrierCode, carrierName: carrierCode === 'GHN' ? 'Giao Hàng Nhanh' : 'Ahamove',
  status: 'awaiting_pickup', pickupShift: null, pickupAt: null, etaTo: null, express: false, deliveryDeadline: null, previousDay: false, parcels,
});
const rows = [
  row('A', 'GHN', [parcel(1, 'LYAB12'), parcel(2, 'LYAB13', { waiting: false, handedOverAt: '2026-12-24T03:00:00.000Z' })]),
  row('B', 'GHN', [parcel(1, 'LYCD34'), parcel(2, 'LYCD35', { waiting: false })]),
  row('C', 'AHAMOVE', [parcel(1, '26119B5Y')]),
];
const none: never[] = [];
const text = (raw: string, keys: string[] = []) => {
  const result = matchHandover(rows, raw, scannedParcels(rows, keys));
  return result.kind === 'reject' ? result.text : `${result.row.shipmentId}:${result.parcel.parcelNo}`;
};

describe('khớp mã quét khi bàn giao', () => {
  it('nhận mã vạch, mã QR trên nhãn và mã gõ tay', () => {
    expect(text('LYAB12')).toBe('A:1');
    expect(text('LYAB12|SHP-261224-A|TRIP-1')).toBe('A:1');
    expect(text(' lyab12 ')).toBe('A:1');
  });

  it('chỉ khớp đủ mã, không khớp một phần', () => {
    expect(text('LYAB1')).toContain('không có trong lịch');
    expect(text('')).toContain('không có trong lịch');
  });

  it('từ chối kiện đã bàn giao, kiện không còn chờ, kiện quét rồi', () => {
    expect(text('LYAB13')).toContain('đã bàn giao rồi');
    expect(text('LYCD35')).toContain('không còn chờ');
    expect(text('LYAB12', ['A:1'])).toBe('Kiện này đã quét rồi.');
  });

  it('một lượt chỉ nhận kiện của một hãng', () => {
    expect(text('LYCD34', ['A:1'])).toBe('B:1');
    expect(text('26119B5Y', ['A:1'])).toContain('Ahamove');
  });

  it('quét nhầm mã nhóm hoặc mã nội bộ thì chỉ đúng mã cần quét', () => {
    expect(text('NG-261224-A')).toContain('Quét mã của hãng');
    expect(text('SHP-261224-B')).toContain('Quét mã của hãng');
  });

  it('quá 100 kiện thì phải bàn giao trước', () => {
    const many = [row('M', 'GHN', Array.from({ length: 101 }, (_, i) => parcel(i + 1, `P${i + 1}`)))];
    const keys = Array.from({ length: 100 }, (_, i) => `M:${i + 1}`);
    expect(matchHandover(many, 'P101', scannedParcels(many, keys))).toMatchObject({ kind: 'reject', text: expect.stringContaining('100') });
  });

  it('kiện người khác bàn giao trước thì rơi khỏi danh sách đã quét', () => {
    expect(scannedParcels(rows, ['A:1', 'A:2', 'mất:1']).map((item) => item.parcel.carrierOrderCode)).toEqual(['LYAB12']);
    expect(scannedParcels(none, ['A:1'])).toEqual([]);
  });

  it('nhân viên kho chỉ xem', () => {
    expect([UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN, UserRole.WAREHOUSE_STAFF].map(canHandOver)).toEqual([true, true, false]);
  });
});

describe('ca lấy hàng ở chi tiết vận đơn', () => {
  const shift = { id: 2, title: 'Ca 2', from: '2026-12-24T05:00:00.000Z', to: '2026-12-24T11:00:00.000Z' };
  const shipment = (over: Record<string, unknown>) => mapShipment({
    id: 'a'.repeat(24), shipmentCode: 'SHP-1', status: 'awaiting_pickup', carrierManaged: true, version: 1,
    carrierParcels: [{ parcelNo: 1, carrierOrderCode: 'LY1' }], ...over,
  }) as Shipment;
  const actions = (over: Record<string, unknown>) => shipmentActions(shipment(over), UserRole.SHIPPING_COORDINATOR);

  it('đã hẹn ca thì đổi ca, không còn hẹn giờ riêng', () => {
    expect(actions({ pickupShift: shift })).toEqual(['shift', 'sync']);
    expect(actions({ pickupShift: null })).toEqual(['pickup', 'sync']);
  });

  it('bàn giao hết, chưa có mã hãng, hoặc hãng đã lấy thì không đổi ca được', () => {
    expect(actions({ pickupShift: shift, carrierParcels: [{ parcelNo: 1, carrierOrderCode: 'LY1', handedOverAt: shift.from }] })).toEqual(['sync']);
    expect(actions({ pickupShift: shift, carrierParcels: [{ parcelNo: 1, carrierOrderCode: null }] })).toEqual(['sync']);
    expect(actions({ pickupShift: shift, status: 'in_transit' })).toEqual(['sync']);
  });

  it('quá ca chỉ khi còn kiện chưa bàn giao', () => {
    const after = Date.parse(shift.to) + 1;
    expect(pickupMissed(shipment({ pickupShift: shift }), after)).toBe(true);
    expect(pickupMissed(shipment({ pickupShift: shift }), Date.parse(shift.from))).toBe(false);
    expect(pickupMissed(shipment({ pickupShift: shift, carrierParcels: [{ parcelNo: 1, carrierOrderCode: 'LY1', handedOverAt: shift.from }] }), after)).toBe(false);
  });
});

describe('quét rồi bàn giao cả lượt', () => {
  const scan = (code: string) => act(async () => { mockScan(code); });

  it('chỉ gửi các kiện đã quét, một lần', async () => {
    const send = jest.spyOn(shipping, 'handOver').mockResolvedValue();
    const onDone = jest.fn();
    await render(<HandoverScanner rows={rows} reload={jest.fn(async () => undefined)} onClose={jest.fn()} onDone={onDone} />);
    await scan('LYAB12');
    await scan('LYCD34|SHP-261224-B|');
    await scan('26119B5Y');
    await fireEvent.press(screen.getByText('Bàn giao 2 kiện'));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(2));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith([{ shipmentId: 'A', parcelNo: 1 }, { shipmentId: 'B', parcelNo: 1 }]);
  });

  it('máy chủ từ chối thì báo lỗi, tải lại lịch và giữ danh sách', async () => {
    jest.spyOn(shipping, 'handOver').mockRejectedValue(new ApiError('Kiện 1 đã bàn giao rồi.', { status: 409, errorCode: 'SHP_PICKUP_ALREADY_HANDED_OVER' }));
    const reload = jest.fn(async () => undefined);
    const onDone = jest.fn();
    await render(<HandoverScanner rows={rows} reload={reload} onClose={jest.fn()} onDone={onDone} />);
    await scan('LYAB12');
    await fireEvent.press(screen.getByText('Bàn giao 1 kiện'));
    await waitFor(() => expect(screen.getByText(/^Kiện 1 đã bàn giao rồi\./)).toBeTruthy());
    expect(reload).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByText('Bàn giao 1 kiện')).toBeTruthy();
  });
});
