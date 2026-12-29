import { Types } from 'mongoose';
import { UserRole } from '../../common/enums/user-role.enum';
import { AppException } from '../../common/exceptions/app-exception';
import { GroupFulfillmentStatus } from '../order-groups/enums/group-fulfillment-status.enum';
import { ShipmentStatus } from './enums/shipment-status.enum';
import { SHIPMENT_ERROR_CODES as E } from './shipments.errors';
import { ShipmentsService } from './shipments.service';

interface Doc { _id: Types.ObjectId; __v: number; status: string; trip_code: string | null; order_group_id: Types.ObjectId; carrier_code: string; tracking_code?: string; carrier_parcels: { parcel_no: number; client_order_code: string; carrier_order_code: string | null; carrier_status: string | null; cod_amount?: number }[] }

//!=============================================
// AOFP-769 — một tài xế Ahamove ghé nhiều khách hỏa tốc. Kiểm: giới hạn phút đi thêm + hạn 3 giờ,
// mỗi nhóm một vận đơn riêng mang mã điểm riêng, hãng từ chối thì mọi nhóm về "đã đóng gói",
// chỉ huỷ được cả chuyến, kết quả một điểm không đụng điểm khác.
//!=============================================
describe('ShipmentsService — chuyến hỏa tốc nhiều khách (AOFP-769)', () => {
  const ids = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()];
  const [a, b] = ids.map(String) as [string, string, string];
  const actor = { userId: 'coord-1', role: UserRole.SHIPPING_COORDINATOR };
  let groups: Map<string, { _id: Types.ObjectId; group_code: string; requires_express_carrier: boolean; fulfillment_status: string; delivery_deadline: Date; __v: number }>;
  let docs: Doc[];
  let legs: number[];
  let live: Record<'quoteTrip' | 'bookTrip' | 'adapterFor' | 'adapterCodeFor' | 'toCarrierParcel', jest.Mock>;
  let cancelShipment: jest.Mock;
  let resolveLiveService: jest.Mock;
  let service: ShipmentsService;
  let limits: { maxExtraMinutes: number; maxStops: number };

  const statusOf = (id: string): string | undefined => groups.get(id)?.fulfillment_status;
  const codeOf = (p: Promise<unknown>): Promise<string | undefined> => p.then(() => undefined, (e: unknown) => (e instanceof AppException ? e.errorCode : String(e)));

  beforeEach(() => {
    docs = [];
    legs = [20 * 60, 28 * 60, 36 * 60];
    limits = { maxExtraMinutes: 10, maxStops: 5 };
    groups = new Map(ids.map((id, i) => [String(id), {
      _id: id, group_code: `NG-${String(i + 1)}`, requires_express_carrier: true, fulfillment_status: GroupFulfillmentStatus.PACKED,
      delivery_deadline: new Date(Date.now() + 2 * 3600_000), __v: 1,
    }]));
    const match = (d: Doc, f: Record<string, unknown>): boolean => Object.entries(f).every(([k, v]) => {
      if (k === 'carrier_parcels.carrier_order_code') return d.carrier_parcels.some((p) => p.carrier_order_code === v);
      if (k === '_id') return String(d._id) === String(v);
      const actual = (d as unknown as Record<string, unknown>)[k];
      return v !== null && typeof v === 'object' && '$ne' in v ? actual !== v.$ne : actual === v || String(actual) === String(v);
    });
    const clone = (d: Doc): Doc & { toObject: () => Doc } => {
      const copy = { ...d, carrier_parcels: d.carrier_parcels.map((p) => ({ ...p })) };
      return { ...copy, toObject: () => ({ ...copy, carrier_parcels: copy.carrier_parcels.map((p) => ({ ...p })) }) };
    };
    const apply = (d: Doc, set: Record<string, unknown>, code?: string): void => {
      for (const [k, v] of Object.entries(set)) {
        const m = /^carrier_parcels\.\$\[(p?)\]\.(.+)$/.exec(k);
        if (!m) (d as unknown as Record<string, unknown>)[k] = v;
        else for (const p of d.carrier_parcels) if (!m[1] || p.carrier_order_code === code) (p as unknown as Record<string, unknown>)[m[2] ?? ''] = v;
      }
    };
    const update = (f: Record<string, unknown>, u: { $set: Record<string, unknown>; $inc?: { __v?: number } }, o?: { arrayFilters?: { 'p.carrier_order_code': string }[] }): Doc | null => {
      const d = docs.find((x) => match(x, f));
      if (!d) return null;
      apply(d, u.$set, o?.arrayFilters?.[0]?.['p.carrier_order_code']);
      d.__v += u.$inc?.__v ?? 0;
      return clone(d);
    };
    const shipmentModel = {
      exists: jest.fn((f: Record<string, unknown>) => Promise.resolve(docs.find((d) => match(d, f)) ?? null)),
      findOne: jest.fn((f: Record<string, unknown>) => Promise.resolve(docs.filter((d) => match(d, f)).map(clone)[0] ?? null)),
      findById: jest.fn((id: string) => Promise.resolve(docs.filter((d) => String(d._id) === id).map(clone)[0] ?? null)),
      find: jest.fn((f: Record<string, unknown>) => {
        const hit = docs.filter((d) => match(d, f)).map(clone);
        return Object.assign(Promise.resolve(hit), { session: () => Promise.resolve(hit) });
      }),
      create: jest.fn(([d]: Doc[]) => {
        if (!d) throw new Error('thiếu document');
        docs.push({ ...d, __v: 0 });
        return Promise.resolve([clone({ ...d, __v: 0 })]);
      }),
      findOneAndUpdate: jest.fn((...args: Parameters<typeof update>) => Promise.resolve(update(...args))),
      updateOne: jest.fn((...args: Parameters<typeof update>) => Promise.resolve(update(...args))),
    };
    const parcelsOf = (id: string): unknown[] => [{ orderId: id, orderIds: [id], cartonIndex: 0, parcelNo: 1, actualG: 500 }];
    const orderGroupsService = {
      findOrderGroupById: jest.fn((id: string) => Promise.resolve({ ...groups.get(id) })),
      transitionFulfillmentStatus: jest.fn((id: string, to: string, v: number) => {
        const g = groups.get(id);
        if (g?.__v !== v) throw new Error('sai phiên bản nhóm');
        g.fulfillment_status = to;
        g.__v += 1;
        return Promise.resolve();
      }),
    };
    resolveLiveService = jest.fn().mockResolvedValue({ carrierCode: 'AHAMOVE', carrierName: 'Ahamove', serviceCode: 'BIKE' });
    const shippingService = {
      countParcelsToUnpack: jest.fn().mockResolvedValue(0),
      getSettings: jest.fn(() => Promise.resolve({ expressTrip: limits })),
      parcelsOfGroup: jest.fn((id: string) => Promise.resolve(parcelsOf(id))),
      expressCarrierChoice: jest.fn().mockResolvedValue({ carrierCode: 'AHAMOVE', serviceCode: 'BIKE' }),
      resolveLiveService,
      persistCosts: jest.fn().mockResolvedValue(undefined),
    };
    cancelShipment = jest.fn().mockResolvedValue({ carrier_order_code: '26ABC', cancelled: true, message: null });
    live = {
      adapterFor: jest.fn(() => ({ cancelShipment })),
      adapterCodeFor: jest.fn(() => 'mock'),
      toCarrierParcel: jest.fn(() => ({ weight_g: 500, length_cm: 20, width_cm: 10, height_cm: 10 })),
      quoteTrip: jest.fn((_s: unknown, list: { parcels: { orderId: string }[] }[]) => Promise.resolve({
        totalVnd: 60_000,
        groups: list.map((g, i) => ({
          arriveAfterS: legs[i], extraS: i === 0 ? null : (legs[i] ?? 0) - (legs[i - 1] ?? 0), charges: [{ codAmount: (i + 1) * 1000 }],
          quote: { carrierCode: 'AHAMOVE', carrierName: 'Ahamove', serviceCode: 'BIKE', serviceName: 'Xe máy', totalCostVnd: 20_000, totalChargeableG: 500, etaMinDays: 1, etaMaxDays: 1, isLive: true, isSample: false, parcels: g.parcels.map((p) => ({ ...p, costVnd: 20_000 })) },
        })),
      })),
      bookTrip: jest.fn((_s: unknown, list: { parcels: unknown[] }[]) => Promise.resolve({ trip_order_code: '26ABC', total_vnd: 60_000, stop_order_codes: list.flatMap((g) => g.parcels).map((_, i) => `26ABC-${String(i + 1)}`) })),
    };
    const session = { withTransaction: jest.fn(async (fn: () => Promise<void>) => fn()), endSession: jest.fn() };
    service = new ShipmentsService(
      shipmentModel as never, { create: jest.fn().mockResolvedValue([{}]) } as never, orderGroupsService as never,
      { startSession: jest.fn().mockResolvedValue(session) } as never, {} as never, { notify: jest.fn().mockResolvedValue({}) } as never,
      shippingService as never, live as never, undefined, { get: jest.fn((k: string) => (k === 'carrier.ahamove.webhookSecret' ? 's' : undefined)) } as never,
    );
  });

  it('ước tính: giờ tới, số phút đi thêm; quá 10 phút hoặc trễ hẹn thì chỉ rõ nhóm nào', async () => {
    expect(await service.quoteExpressTrip([a, b])).toMatchObject({ ok: true, totalMinutes: 28, totalCostVnd: 60_000, stops: [{ extraMinutes: null, problems: [] }, { extraMinutes: 8, problems: [] }] });
    legs = [20 * 60, 31 * 60];
    expect(await service.quoteExpressTrip([a, b])).toMatchObject({ ok: false, stops: [{ problems: [] }, { extraMinutes: 11, problems: ['too_far'] }] });
    legs = [20 * 60, 28 * 60];
    (groups.get(b) as { delivery_deadline: Date }).delivery_deadline = new Date(Date.now() + 25 * 60_000);
    expect(await service.quoteExpressTrip([a, b])).toMatchObject({ ok: false, stops: [{ problems: [] }, { problems: ['late'] }] });
    expect(await codeOf(service.createExpressTrip([a, b], undefined, actor))).toBe(E.EXPRESS_TRIP_OVER_LIMIT);
    expect(docs).toHaveLength(0);
    expect(live.bookTrip).not.toHaveBeenCalled();
  });

  it('chặn: dưới 2 nhóm (kể cả gửi trùng), nhóm không hỏa tốc, nhóm chưa đóng gói, quá số điểm', async () => {
    expect(await codeOf(service.quoteExpressTrip([a, a]))).toBe(E.EXPRESS_TRIP_TOO_SMALL);
    limits.maxStops = 1;
    expect(await codeOf(service.quoteExpressTrip([a, b]))).toBe(E.EXPRESS_TRIP_OVER_LIMIT);
    (groups.get(b) as { fulfillment_status: string }).fulfillment_status = GroupFulfillmentStatus.PICKED;
    expect(await codeOf(service.quoteExpressTrip([a, b]))).toBe(E.GROUP_NOT_READY);
    (groups.get(b) as { requires_express_carrier: boolean }).requires_express_carrier = false;
    expect(await codeOf(service.quoteExpressTrip([a, b]))).toBe(E.EXPRESS_TRIP_EXPRESS_ONLY);
  });

  it('tạo chuyến theo thứ tự người dùng xếp: mỗi nhóm một vận đơn, chung mã chuyến, mỗi kiện một mã điểm + tiền thu hộ riêng', async () => {
    const result = await service.createExpressTrip([b, a], undefined, actor);
    expect(result.carrierOrderCode).toBe('26ABC');
    expect(docs.map((d) => [String(d.order_group_id), d.trip_code, d.carrier_parcels[0]?.carrier_order_code, d.carrier_parcels[0]?.cod_amount, d.tracking_code])).toEqual([
      [b, result.tripCode, '26ABC-1', 1000, '26ABC-1'],
      [a, result.tripCode, '26ABC-2', 2000, '26ABC-2'],
    ]);
    expect([statusOf(a), statusOf(b)]).toEqual([GroupFulfillmentStatus.SHIPPED, GroupFulfillmentStatus.SHIPPED]);
    const sent = (live.bookTrip.mock.calls[0] as [unknown, { clientOrderCodes: string[] }[]])[1];
    expect(sent.map((g) => g.clientOrderCodes[0])).toEqual(docs.map((d) => d.carrier_parcels[0]?.client_order_code));
  });

  it('hãng từ chối: ném lỗi gốc, mọi nhóm về "đã đóng gói", không còn vận đơn dở', async () => {
    live.bookTrip.mockRejectedValue(new AppException('CARRIER_ROUTE_NOT_SUPPORTED', 'Ngoài vùng', 422));
    expect(await codeOf(service.createExpressTrip([a, b], undefined, actor))).toBe('CARRIER_ROUTE_NOT_SUPPORTED');
    expect(docs.map((d) => d.status)).toEqual([ShipmentStatus.CANCELLED, ShipmentStatus.CANCELLED]);
    expect([statusOf(a), statusOf(b)]).toEqual([GroupFulfillmentStatus.PACKED, GroupFulfillmentStatus.PACKED]);
  });

  it('lỗi ngay trước khi gọi hãng cũng trả mọi nhóm về "đã đóng gói"', async () => {
    resolveLiveService.mockResolvedValueOnce({ carrierCode: 'AHAMOVE', carrierName: 'Ahamove', serviceCode: 'BIKE' }).mockRejectedValueOnce(new Error('mất kết nối'));
    expect(await codeOf(service.createExpressTrip([a, b], undefined, actor))).toContain('mất kết nối');
    expect(live.bookTrip).not.toHaveBeenCalled();
    expect([statusOf(a), statusOf(b)]).toEqual([GroupFulfillmentStatus.PACKED, GroupFulfillmentStatus.PACKED]);
  });

  it('huỷ: không huỷ lẻ được; huỷ cả chuyến gọi hãng đúng MỘT lần bằng mã đơn chung, mọi nhóm về "đã đóng gói"', async () => {
    const { tripCode } = await service.createExpressTrip([a, b], undefined, actor);
    expect(await codeOf(service.cancelCarrier(String(docs[0]?._id), actor))).toBe(E.EXPRESS_TRIP_CANCEL_TOGETHER);
    expect(await service.cancelExpressTrip(tripCode, actor)).toEqual({ cancelled: 2 });
    expect(cancelShipment.mock.calls.map((x) => (x as [string])[0])).toEqual(['26ABC']);
    expect([statusOf(a), statusOf(b)]).toEqual([GroupFulfillmentStatus.PACKED, GroupFulfillmentStatus.PACKED]);
    expect(await codeOf(service.cancelExpressTrip(tripCode, actor))).toBe(E.EXPRESS_TRIP_NOT_FOUND);
  });

  it('webhook: khách 1 nhận hàng, khách 2 không nghe máy → chỉ vận đơn của khách 2 thất bại; đang giao thì không huỷ chuyến được', async () => {
    const { tripCode } = await service.createExpressTrip([a, b], undefined, actor);
    const t = Math.floor(Date.now() / 1000) + 60;
    await service.handleAhamoveWebhook({ _id: '26ABC', status: 'IN PROCESS', pickup_time: t, path: [{}, {}, {}] }, { apikey: 's' });
    expect(await codeOf(service.cancelExpressTrip(tripCode, actor))).toBe(E.CARRIER_CANCEL_NOT_ALLOWED);
    await service.handleAhamoveWebhook({ _id: '26ABC', status: 'IN PROCESS', pickup_time: t, path: [{}, { status: 'COMPLETED', complete_time: t + 60 }, { status: 'FAILED', fail_time: t + 120 }] }, { apikey: 's' });
    expect(docs.map((d) => d.status)).toEqual([ShipmentStatus.DELIVERED, ShipmentStatus.DELIVERY_FAILED]);
    expect([statusOf(a), statusOf(b)]).toEqual([GroupFulfillmentStatus.DELIVERED, GroupFulfillmentStatus.SHIPPED]);
  });
});
