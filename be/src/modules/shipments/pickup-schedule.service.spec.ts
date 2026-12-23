import { PickupScheduleService, vnDateKey, vnDayStart } from './pickup-schedule.service';
import { parcelAtShop, parcelAwaitingHandover } from './pickup-handover.util';
import { SHIPMENT_ERROR_CODES } from './shipments.errors';

interface Parcel {
  parcel_no: number;
  carrier_order_code: string | null;
  carrier_status: string | null;
  handed_over_at?: Date | null;
}

const parcel = (parcelNo: number, over: Partial<Parcel> = {}): Parcel => ({
  parcel_no: parcelNo,
  carrier_order_code: `A${String(parcelNo)}`,
  carrier_status: 'ready_to_pick',
  ...over,
});

interface Harness {
  service: PickupScheduleService;
  updateOne: jest.Mock;
  eventCreate: jest.Mock;
}

function make(parcels: Parcel[], status = 'awaiting_pickup'): Harness {
  const doc = {
    _id: 's1',
    __v: 4,
    shipment_code: 'SHP-1',
    order_group_id: 'g1',
    status,
    carrier_kind: 'live',
    carrier_name: 'GHN',
    attempt_count: 1,
    carrier_parcels: parcels,
  };
  const updateOne = jest.fn().mockResolvedValue({ modifiedCount: 1 });
  const eventCreate = jest.fn().mockResolvedValue([]);
  const shipmentModel = { findById: jest.fn(() => ({ session: jest.fn().mockResolvedValue(doc) })), updateOne };
  const connection = { transaction: (work: (session: unknown) => Promise<void>) => work({}) };
  const service = new PickupScheduleService(
    shipmentModel as never,
    { create: eventCreate } as never,
    {} as never,
    {} as never,
    connection as never,
    {} as never,
    {} as never,
  );
  return { service, updateOne, eventCreate };
}

const actor = { userId: 'u1', role: null };
const ref = (parcelNo: number): { shipment_id: string; parcel_no: number } => ({ shipment_id: 's1', parcel_no: parcelNo });

describe('bàn giao kiện (AOFP-771)', () => {
  it('kiện chờ bàn giao: có mã, chưa huỷ, hãng chưa lấy, chưa ghi nhận', () => {
    expect(parcelAwaitingHandover(parcel(1))).toBe(true);
    expect(parcelAwaitingHandover(parcel(1, { carrier_status: 'picking' }))).toBe(true);
    expect(parcelAwaitingHandover(parcel(1, { carrier_status: 'picked' }))).toBe(false);
    expect(parcelAwaitingHandover(parcel(1, { carrier_status: 'cancel' }))).toBe(false);
    expect(parcelAwaitingHandover(parcel(1, { carrier_order_code: null }))).toBe(false);
    expect(parcelAwaitingHandover(parcel(1, { handed_over_at: new Date() }))).toBe(false);
    expect(parcelAtShop(parcel(1, { handed_over_at: new Date() }))).toBe(true);
  });

  it('bàn giao thiếu: kiện quét được ghi người và giờ, kiện thiếu giữ lý do, tăng phiên bản', async () => {
    const { service, updateOne, eventCreate } = make([parcel(1), parcel(2)]);
    const now = new Date('2026-12-23T03:00:00Z');
    await expect(
      service.handover({ items: [ref(1)], missing: [{ ...ref(2), reason: 'label_damaged' }] }, actor, now),
    ).resolves.toEqual({ handedOver: 1, missing: 1 });
    const [filter, update, options] = updateOne.mock.calls[0] as [Record<string, unknown>, { $set: Record<string, unknown>; $inc: unknown }, { arrayFilters: unknown[] }];
    expect(filter).toEqual({ _id: 's1', __v: 4 });
    expect(update.$inc).toEqual({ __v: 1 });
    expect(update.$set['carrier_parcels.$[g0].handed_over_at']).toBe(now);
    expect(update.$set['carrier_parcels.$[g0].handed_over_by']).toBe('u1');
    expect(update.$set['carrier_parcels.$[m0].handover_missing_reason']).toBe('label_damaged');
    expect(options.arrayFilters).toEqual([{ 'g0.parcel_no': 1 }, { 'm0.parcel_no': 2 }]);
    const [[events]] = eventCreate.mock.calls as [[{ note: string }[]]];
    expect(events[0]?.note).toBe('Bàn giao kiện 1 cho GHN; Thiếu kiện 2: hỏng nhãn');
  });

  it('bấm bàn giao trùng: 409, không ghi gì', async () => {
    const { service, updateOne } = make([parcel(1, { handed_over_at: new Date() })]);
    await expect(service.handover({ items: [ref(1)] }, actor)).rejects.toMatchObject({
      errorCode: SHIPMENT_ERROR_CODES.PICKUP_ALREADY_HANDED_OVER,
    });
    expect(updateOne).not.toHaveBeenCalled();
  });

  it('hãng đã báo lấy hoặc vận đơn đã xong thì không ghi bàn giao', async () => {
    await expect(make([parcel(1, { carrier_status: 'picked' })]).service.handover({ items: [ref(1)] }, actor)).rejects.toMatchObject({
      errorCode: SHIPMENT_ERROR_CODES.HANDOVER_NOT_ALLOWED,
    });
    await expect(make([parcel(1)], 'delivered').service.handover({ items: [ref(1)] }, actor)).rejects.toMatchObject({
      errorCode: SHIPMENT_ERROR_CODES.HANDOVER_NOT_ALLOWED,
    });
  });

  it('không chọn kiện nào thì báo lỗi', async () => {
    await expect(make([parcel(1)]).service.handover({ items: [] }, actor)).rejects.toMatchObject({
      errorCode: SHIPMENT_ERROR_CODES.HANDOVER_NOT_ALLOWED,
    });
  });

  it('ngày tính theo giờ Việt Nam', () => {
    expect(vnDateKey(new Date('2026-12-22T17:00:00Z'))).toBe('2026-12-23');
    expect(vnDateKey(new Date('2026-12-22T16:59:59Z'))).toBe('2026-12-22');
    expect(vnDayStart('2026-12-23').toISOString()).toBe('2026-12-22T17:00:00.000Z');
  });
});
