import { AppException } from '../../../common/exceptions/app-exception';
import { CARRIER_ERROR_CODES } from '../carriers.errors';
import { CarrierCode, CreateShipmentInput } from '../carrier.types';
import { AhamoveAdapter, ahamoveAddress, readAhamoveError } from './ahamove.adapter';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockDelete = jest.fn();

interface FakeAxiosError {
  isAxiosError: true;
  message: string;
  response?: { status: number; data: unknown };
}

jest.mock('axios', () => ({
  __esModule: true,
  default: {
    create: (): unknown => ({
      get: (...args: unknown[]): unknown => mockGet(...args),
      post: (...args: unknown[]): unknown => mockPost(...args),
      delete: (...args: unknown[]): unknown => mockDelete(...args),
    }),
    isAxiosError: (e: unknown): boolean => typeof e === 'object' && e !== null && (e as FakeAxiosError).isAxiosError,
  },
}));

function httpError(status: number | undefined, data?: unknown): FakeAxiosError {
  return status === undefined
    ? { isAxiosError: true, message: 'timeout' }
    : { isAxiosError: true, message: `HTTP ${String(status)}`, response: { status, data } };
}

function makeAdapter(values: Record<string, string | null | undefined> = {}): AhamoveAdapter {
  const defaults: Record<string, string | null | undefined> = {
    'carrier.ahamove.apiKey': 'KEY',
    'carrier.ahamove.mobile': '84900000000',
    'carrier.ahamove.pickup.address': '1 Lê Lợi, Phường Sài Gòn, Hồ Chí Minh, Việt Nam',
    'carrier.ahamove.pickup.phone': '0900000001',
    'carrier.ahamove.pickup.name': 'Kho A',
  };
  const merged = { ...defaults, ...values };
  return new AhamoveAdapter({ get: jest.fn((key: string) => merged[key]) } as never);
}

const input: CreateShipmentInput = {
  client_order_code: 'SHP-261201-ABC-1',
  recipient: { name: 'Khách A', phone: '0911111111', address: '12 Pasteur, Phường Sài Gòn, Hồ Chí Minh', province_name: 'Hồ Chí Minh', ward_name: 'Phường Sài Gòn' },
  parcel: { weight_g: 1250, length_cm: 30, width_cm: 20, height_cm: 10 },
  items: [{ name: 'Áo', code: 'SKU-1', quantity: 2, price: 150000 }],
  content: 'Đơn X',
  cod_amount: 300000,
};

const tokenOk = { data: { token: 'TOKEN-1', refresh_token: 'r' } };

describe('AhamoveAdapter', () => {
  beforeEach(() => {
    mockGet.mockReset();
    mockPost.mockReset();
    mockDelete.mockReset();
  });

  it('không có token / key → chế độ mock, không gọi mạng', async () => {
    const adapter = makeAdapter({ 'carrier.ahamove.apiKey': null, 'carrier.ahamove.mobile': null });
    expect(adapter.isMock).toBe(true);
    expect(adapter.code).toBe(CarrierCode.AHAMOVE);
    const preview = await adapter.previewShipment(input);
    expect(preview.carrier_order_code).toBe('');
    expect(preview.fee.total).toBe(30_000);
    const created = await adapter.createShipment(input);
    expect(created.carrier_order_code).toBe('AHA-MOCK-SHP-261201-ABC-1');
    await adapter.cancelShipment(created.carrier_order_code);
    expect((await adapter.getShipmentDetail(created.carrier_order_code)).carrier_status).toBe('cancel');
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('AHAMOVE_MODE=mock thắng cả khi có key', () => {
    expect(makeAdapter({ 'carrier.ahamove.mode': 'mock' }).isMock).toBe(true);
    expect(makeAdapter().isMock).toBe(false);
  });

  it('ước tính phí: lấy token bằng key + SĐT, gửi kho → khách, đọc total_price và duration (giây)', async () => {
    mockPost
      .mockResolvedValueOnce(tokenOk)
      .mockResolvedValueOnce({ data: [{ service_id: 'SGN-BIKE', data: { distance: 5.2, duration: 1800, total_price: 41000, vat_fee: 0 } }] });
    const before = Date.now();
    const res = await makeAdapter().previewShipment(input);
    expect(res.fee.total).toBe(41000);
    expect(res.expected_delivery_at?.getTime() ?? 0).toBeGreaterThanOrEqual(before + 1800 * 1000);

    expect(mockPost.mock.calls[0]).toEqual(['/v3/accounts/token', { mobile: '84900000000', api_key: 'KEY' }]);
    const [path, body, opts] = mockPost.mock.calls[1] as [string, Record<string, unknown>, { headers: Record<string, string> }];
    expect(path).toBe('/v3/orders/estimates');
    expect(opts.headers.Authorization).toBe('Bearer TOKEN-1');
    expect(body).toMatchObject({
      order_time: 0,
      services: [{ _id: 'SGN-BIKE', requests: [] }],
      payment_method: 'CASH',
      package_detail: [{ weight: 1.3, length: 30, width: 20, height: 10 }],
    });
    const p = body.path as Record<string, unknown>[];
    expect(p[0]).toMatchObject({ address: '1 Lê Lợi, Phường Sài Gòn, Hồ Chí Minh, Việt Nam', mobile: '0900000001', name: 'Kho A' });
    expect(p[1]).toMatchObject({ address: '12 Pasteur, Phường Sài Gòn, Hồ Chí Minh, Việt Nam', mobile: '0911111111', tracking_number: 'SHP-261201-ABC-1', cod: 300000 });
  });

  it('AHAMOVE_TOKEN có sẵn → không gọi lấy token', async () => {
    mockPost.mockResolvedValueOnce({ data: [{ service_id: 'SGN-BIKE', data: { duration: 600, total_price: 23000 } }] });
    await makeAdapter({ 'carrier.ahamove.token': 'FIXED' }).previewShipment(input);
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect((mockPost.mock.calls[0] as [string, unknown, { headers: Record<string, string> }])[2].headers.Authorization).toBe('Bearer FIXED');
  });

  it('401 (token bị thay) → lấy token mới 1 lần rồi gửi lại', async () => {
    mockPost
      .mockResolvedValueOnce(tokenOk)
      .mockRejectedValueOnce(httpError(401, { title: 'NOT_AUTHORIZED' }))
      .mockResolvedValueOnce({ data: { token: 'TOKEN-2' } })
      .mockResolvedValueOnce({ data: [{ service_id: 'SGN-BIKE', data: { duration: 600, total_price: 23000 } }] });
    expect((await makeAdapter().previewShipment(input)).fee.total).toBe(23000);
    expect((mockPost.mock.calls[3] as [string, unknown, { headers: Record<string, string> }])[2].headers.Authorization).toBe('Bearer TOKEN-2');
  });

  it('ngoài vùng / ngoài giờ phục vụ → mã lỗi chung', async () => {
    mockPost.mockResolvedValueOnce(tokenOk).mockRejectedValueOnce(httpError(406, { title: 'INVALID_DELIVERY_AREA', description: 'Không phục vụ khu vực giao' }));
    const adapter = makeAdapter();
    await expect(adapter.previewShipment(input)).rejects.toMatchObject({ errorCode: CARRIER_ERROR_CODES.ROUTE_NOT_SUPPORTED });
    mockPost.mockRejectedValueOnce(httpError(406, { title: 'INVALID_SERVICE_HOUR' }));
    await expect(adapter.previewShipment(input)).rejects.toMatchObject({ errorCode: CARRIER_ERROR_CODES.OUTSIDE_SERVICE_HOURS });
  });

  it('ước tính không có dịch vụ đã chọn → ROUTE_NOT_SUPPORTED', async () => {
    mockPost.mockResolvedValueOnce(tokenOk).mockResolvedValueOnce({ data: [{ service_id: 'SGN-ECO', data: { total_price: 1 } }] });
    await expect(makeAdapter().previewShipment(input)).rejects.toMatchObject({ errorCode: CARRIER_ERROR_CODES.ROUTE_NOT_SUPPORTED });
  });

  it('thiếu địa chỉ kho → NOT_CONFIGURED', async () => {
    mockPost.mockResolvedValueOnce(tokenOk);
    await expect(makeAdapter({ 'carrier.ahamove.pickup.address': null }).previewShipment(input)).rejects.toMatchObject({ errorCode: CARRIER_ERROR_CODES.NOT_CONFIGURED });
  });

  it('tạo đơn: trả order_id + phí; không tự thử lại', async () => {
    mockPost.mockResolvedValueOnce(tokenOk).mockResolvedValueOnce({
      data: { order_id: '26AHA1', status: 'ASSIGNING', shared_link: 'https://s', order: { total_pay: 45000, duration: 2400 } },
    });
    const res = await makeAdapter().createShipment(input);
    expect(res.carrier_order_code).toBe('26AHA1');
    expect(res.fee.total).toBe(45000);
    const body = (mockPost.mock.calls[1] as [string, Record<string, unknown>])[1];
    expect(body).toMatchObject({ service_id: 'SGN-BIKE', payment_method: 'CASH', requests: [] });
  });

  it('tạo đơn lỗi mạng nhưng đơn đã có theo mã kiện → nhận đơn đó (không tạo trùng)', async () => {
    mockPost
      .mockResolvedValueOnce(tokenOk)
      .mockRejectedValueOnce(httpError(undefined))
      .mockResolvedValueOnce({ data: [{ service_id: 'SGN-BIKE', data: { total_price: 45000 } }] });
    mockGet.mockResolvedValueOnce({ data: [{ _id: '26AHA9', status: 'ASSIGNING', create_time: 2, path: [{}, { tracking_number: 'SHP-261201-ABC-1' }] }] });
    const res = await makeAdapter().createShipment(input);
    expect(res.carrier_order_code).toBe('26AHA9');
    expect((mockGet.mock.calls[0] as [string])[0]).toBe('/v3/orders/tracks/SHP-261201-ABC-1');
    expect((mockPost.mock.calls as [string][]).filter((c) => c[0] === '/v3/orders')).toHaveLength(1);
  });

  it('tạo đơn lỗi, không có đơn cũ → ném lỗi gốc', async () => {
    mockPost.mockResolvedValueOnce(tokenOk).mockRejectedValueOnce(httpError(406, { title: 'INVALID_MAX_COD' }));
    mockGet.mockRejectedValueOnce(httpError(404, { title: 'ORDER_NOT_FOUND' }));
    await expect(makeAdapter().createShipment(input)).rejects.toMatchObject({ errorCode: CARRIER_ERROR_CODES.COD_NOT_ALLOWED });
  });

  describe('AOFP-769 — chuyến nhiều điểm giao', () => {
    const second: CreateShipmentInput = { ...input, client_order_code: 'SHP-261201-DEF-1', cod_amount: 0, recipient: { ...input.recipient, name: 'Khách B' } };

    it('ước tính + tạo đơn: kho rồi các khách theo đúng thứ tự, thu hộ và mã kiện nằm ở từng điểm; mã điểm = mã đơn + số điểm', async () => {
      mockPost
        .mockResolvedValueOnce(tokenOk)
        .mockResolvedValueOnce({ data: [{ service_id: 'SGN-BIKE', data: { duration: 1500, total_price: 52000 } }] })
        .mockResolvedValueOnce({ data: { order_id: '26ABCDEF', order: { total_pay: 52000 } } });
      const adapter = makeAdapter();
      expect(await adapter.estimateTrip([input, second])).toEqual({ duration_s: 1500, total_vnd: 52000 });
      expect(await adapter.createTrip([input, second], 'Gọi trước')).toEqual({
        trip_order_code: '26ABCDEF', stop_order_codes: ['26ABCDEF-1', '26ABCDEF-2'], total_vnd: 52000,
      });
      const body = (mockPost.mock.calls[2] as [string, { path: Record<string, unknown>[]; package_detail: unknown[] }])[1];
      expect(body.path.map((p) => p.name)).toEqual(['Kho A', 'Khách A', 'Khách B']);
      expect(body.path.slice(1).map((p) => p.tracking_number)).toEqual(['SHP-261201-ABC-1', 'SHP-261201-DEF-1']);
      expect(body.path[1]?.cod).toBe(300000);
      expect(body.path[2]).not.toHaveProperty('cod');
      expect(body.package_detail).toHaveLength(2);
    });

    it('tạo chuyến lỗi mạng nhưng đơn đã có → nhận đơn đó, không gọi tài xế thứ hai', async () => {
      mockPost
        .mockResolvedValueOnce(tokenOk)
        .mockRejectedValueOnce(httpError(undefined))
        .mockResolvedValueOnce({ data: [{ service_id: 'SGN-BIKE', data: { duration: 1500, total_price: 52000 } }] });
      mockGet.mockResolvedValue({ data: [{ _id: '26ABCDEF', status: 'ASSIGNING', path: [{}, { tracking_number: 'SHP-261201-ABC-1' }, { tracking_number: 'SHP-261201-DEF-1' }] }] });
      expect((await makeAdapter().createTrip([input, second])).stop_order_codes).toEqual(['26ABCDEF-1', '26ABCDEF-2']);
    });

    it('tra cứu mã điểm: hỏi cả đơn, trả trạng thái của đúng điểm đó', async () => {
      mockPost.mockResolvedValue(tokenOk);
      mockGet.mockResolvedValue({ data: { _id: '26ABCDEF', status: 'IN PROCESS', pickup_time: 1_800_000_000, path: [{}, { status: 'COMPLETED', complete_time: 1_800_000_600 }, {}] } });
      const adapter = makeAdapter();
      expect(await adapter.getShipmentDetail('26ABCDEF-1')).toMatchObject({ carrier_order_code: '26ABCDEF-1', carrier_status: 'delivered' });
      expect(await adapter.getShipmentDetail('26ABCDEF-2')).toMatchObject({ carrier_order_code: '26ABCDEF-2', carrier_status: 'delivering' });
      expect((mockGet.mock.calls[0] as [string])[0]).toBe('/v3/orders/26ABCDEF');
    });
  });

  it('huỷ: DELETE kèm lý do; đã lấy hàng (INVALID_ORDER_STATUS) → cancelled=false', async () => {
    mockPost.mockResolvedValueOnce(tokenOk);
    mockDelete.mockResolvedValueOnce({ data: {} });
    const adapter = makeAdapter();
    expect(await adapter.cancelShipment('26AHA1', 'Khách đổi ý')).toEqual({ carrier_order_code: '26AHA1', cancelled: true, message: null });
    expect(mockDelete.mock.calls[0]).toEqual(['/v3/orders/26AHA1', { headers: { Authorization: 'Bearer TOKEN-1' }, data: { comment: 'Khách đổi ý' } }]);

    mockDelete.mockRejectedValueOnce(httpError(406, { title: 'INVALID_ORDER_STATUS', description: 'Đơn đã lấy hàng' }));
    const r = await adapter.cancelShipment('26AHA2');
    expect(r.cancelled).toBe(false);
    expect(r.message).toBe('Đơn đã lấy hàng');
  });

  it('chi tiết đơn: đổi trạng thái sang mã kiểu GHN + tài xế', async () => {
    mockPost.mockResolvedValueOnce(tokenOk);
    mockGet.mockResolvedValueOnce({ data: { _id: '26AHA1', status: 'IN PROCESS', pickup_time: 1764560000, supplier_id: '84909999999', supplier_name: 'B', path: [{}, { tracking_number: 'SHP-1' }] } });
    const d = await makeAdapter().getShipmentDetail('26AHA1');
    expect(d).toMatchObject({ carrier_order_code: '26AHA1', client_order_code: 'SHP-1', carrier_status: 'delivering', driver_name: 'B', driver_phone: '0909999999' });
    expect(d.updated_at?.getTime()).toBe(1764560000000);
  });

  it('5xx → thử lại tối đa 2 lần rồi CARRIER_UNAVAILABLE', async () => {
    jest.useFakeTimers({ advanceTimers: true });
    mockPost.mockResolvedValueOnce(tokenOk);
    mockGet.mockRejectedValue(httpError(503));
    await expect(makeAdapter().getShipmentDetail('X')).rejects.toBeInstanceOf(AppException);
    expect(mockGet).toHaveBeenCalledTimes(3);
    jest.useRealTimers();
  });

  it('nhãn: trang HTML ghi mã đơn', async () => {
    const label = await makeAdapter().createLabel(['26AHA1']);
    expect(decodeURIComponent(label.url)).toContain('26AHA1');
  });

  it('địa chỉ thêm "Việt Nam"; đọc lỗi Ahamove nhiều dạng', () => {
    expect(ahamoveAddress({ address: '12 Pasteur, Hồ Chí Minh' })).toBe('12 Pasteur, Hồ Chí Minh, Việt Nam');
    expect(ahamoveAddress({ address: '12 Pasteur, Việt Nam' })).toBe('12 Pasteur, Việt Nam');
    expect(readAhamoveError({ title: 'INVALID_MAX_COD', description: 'Vượt hạn mức' })).toEqual({ code: 'INVALID_MAX_COD', text: 'Vượt hạn mức' });
    expect(readAhamoveError({ message: 'COD is not valid' })).toEqual({ code: null, text: 'COD is not valid' });
    expect(readAhamoveError('NOT_AUTHORIZED')).toEqual({ code: 'NOT_AUTHORIZED', text: 'NOT_AUTHORIZED' });
    expect(readAhamoveError(undefined)).toEqual({ code: null, text: null });
  });
});
