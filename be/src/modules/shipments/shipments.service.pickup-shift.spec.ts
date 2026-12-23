import { vnStartOfDay, pickShiftFromSeconds, openPickShifts } from '../carriers/utils/pick-shift.util';
import { SHIPMENT_ERROR_CODES } from './shipments.errors';
import { ShipmentsService } from './shipments.service';
import type { CarrierPickShift } from '../carriers/carrier.types';

const HOUR = 60 * 60 * 1000;

const shiftAt = (id: number, fromMs: number, toMs: number): CarrierPickShift => ({
  id,
  title: `Ca ${String(id)}`,
  from: new Date(fromMs),
  to: new Date(toMs),
});

/** Gọi các hàm private về ca mà không phải dựng toàn bộ phụ thuộc của ShipmentsService. */
interface ShiftInternals {
  resolvePickShift(carrierCode: string, pickupShiftId?: number): Promise<unknown>;
  shiftForBooking(shipment: unknown, pickupShiftId?: number): Promise<unknown>;
}

function makeService(shifts: CarrierPickShift[] | Error): { internals: ShiftInternals; updateOne: jest.Mock } {
  const updateOne = jest.fn().mockResolvedValue({});
  const service = Object.create(ShipmentsService.prototype) as Record<string, unknown>;
  service.liveCarrier = {
    adapterCodeFor: () => 'mock',
    listPickShifts: jest.fn(() => (shifts instanceof Error ? Promise.reject(shifts) : Promise.resolve(shifts))),
  };
  service.shipmentModel = { updateOne };
  service.logger = { warn: jest.fn() };
  return { internals: service as unknown as ShiftInternals, updateOne };
}

const bookedShipment = (current: { shift_id: number; title: string; from: Date; to: Date } | null, booked = false): unknown => ({
  _id: { toString: () => 's1' },
  carrier_code: 'GHN',
  pickup_shift: current,
  carrier_parcels: booked ? [{ carrier_order_code: 'ABC', carrier_status: 'ready_to_pick' }] : [],
});

describe('ca lấy hàng (AOFP-771)', () => {
  const now = Date.now();
  const open = [shiftAt(1, now - HOUR, now + HOUR), shiftAt(2, now + 2 * HOUR, now + 6 * HOUR)];
  const passed = { shift_id: 9, title: 'Ca cũ', from: new Date(now - 6 * HOUR), to: new Date(now - HOUR) };

  it('GHN trả giây từ 00:00 giờ Việt Nam, không phụ thuộc múi giờ máy chủ', () => {
    const at = new Date('2026-12-23T03:00:00.000Z'); // 10:00 giờ VN
    expect(vnStartOfDay(at).toISOString()).toBe('2026-12-22T17:00:00.000Z');
    const shift = pickShiftFromSeconds({ id: 2, title: 'Ca chiều', from_time: 43200, to_time: 64800 }, at);
    expect(shift.from.toISOString()).toBe('2026-12-23T05:00:00.000Z'); // 12:00 VN
    expect(shift.to.toISOString()).toBe('2026-12-23T11:00:00.000Z'); // 18:00 VN
  });

  it('giữ ca đang diễn ra, bỏ ca đã hết giờ', () => {
    const list = openPickShifts([shiftAt(3, now - 6 * HOUR, now - HOUR), ...[...open].reverse()], new Date(now));
    expect(list.map((s) => s.id)).toEqual([1, 2]);
  });

  it('bỏ trống thì lấy ca sớm nhất, chọn thì lấy đúng ca đó', async () => {
    const { internals } = makeService(open);
    await expect(internals.resolvePickShift('GHN')).resolves.toMatchObject({ shift_id: 1 });
    await expect(internals.resolvePickShift('GHN', 2)).resolves.toMatchObject({ shift_id: 2 });
  });

  it('ca đã chọn không còn thì báo lỗi, không tự đổi sang ca khác', async () => {
    const { internals } = makeService(open);
    await expect(internals.resolvePickShift('GHN', 99)).rejects.toMatchObject({
      errorCode: SHIPMENT_ERROR_CODES.PICKUP_SHIFT_UNAVAILABLE,
    });
  });

  it('không lấy được danh sách: chưa chọn ca thì vẫn đặt, đã chọn thì báo lỗi', async () => {
    const { internals } = makeService(new Error('GHN timeout'));
    await expect(internals.resolvePickShift('GHN')).resolves.toBeNull();
    await expect(internals.resolvePickShift('GHN', 1)).rejects.toThrow('GHN timeout');
  });

  it('hãng không có ca (Ahamove) trả null', async () => {
    const { internals } = makeService([]);
    await expect(internals.resolvePickShift('AHAMOVE')).resolves.toBeNull();
  });

  it('tạo lại khi ca đã hẹn đã qua: phải chọn ca mới', async () => {
    const { internals, updateOne } = makeService(open);
    await expect(internals.shiftForBooking(bookedShipment(passed))).rejects.toMatchObject({
      errorCode: SHIPMENT_ERROR_CODES.PICKUP_SHIFT_UNAVAILABLE,
    });
    // Kiện đã đặt ở ca cũ được dời sang ca mới ở hãng.
    const update = jest.fn().mockResolvedValue(undefined);
    Object.assign(internals, { requireLiveCarrier: () => ({ adapterCodeFor: () => 'mock', adapterFor: () => ({ updatePickShift: update }) }) });
    await expect(internals.shiftForBooking(bookedShipment(passed, true), 2)).resolves.toMatchObject({ shift_id: 2 });
    expect(updateOne).toHaveBeenCalledTimes(1);
  });

  it('còn ca đang hẹn và đã có kiện đặt: không cho đổi ca', async () => {
    const current = { shift_id: 1, title: 'Ca 1', from: open[0]?.from ?? new Date(), to: new Date(now + HOUR) };
    const { internals, updateOne } = makeService(open);
    await expect(internals.shiftForBooking(bookedShipment(current, true), 2)).rejects.toMatchObject({
      errorCode: SHIPMENT_ERROR_CODES.PICKUP_ALREADY_BOOKED,
    });
    await expect(internals.shiftForBooking(bookedShipment(current, true))).resolves.toMatchObject({ shift_id: 1 });
    expect(updateOne).not.toHaveBeenCalled();
  });

  it('mã ca đổi theo ngày: đặt lại gửi mã HIỆN TẠI của ca cùng giờ, không gửi mã đã lưu', async () => {
    // Hôm qua "sáng mai" mang mã 3; hôm nay chính ca đó mang mã 1.
    const from = now + HOUR;
    const saved = { shift_id: 3, title: 'Ca 3', from: new Date(from), to: new Date(from + 4 * HOUR) };
    const { internals, updateOne } = makeService([shiftAt(1, from, from + 4 * HOUR), shiftAt(3, from + 24 * HOUR, from + 28 * HOUR)]);
    await expect(internals.shiftForBooking(bookedShipment(saved, true))).resolves.toMatchObject({ shift_id: 1 });
    expect(updateOne).toHaveBeenCalledTimes(1);
  });

  it('cùng một mã nhưng khác ngày là ca khác: chọn được, không bị coi là ca cũ đã qua', async () => {
    const yesterday = { shift_id: 2, title: 'Ca hôm qua', from: new Date(now - 24 * HOUR), to: new Date(now - 20 * HOUR) };
    const { internals } = makeService(open);
    await expect(internals.shiftForBooking(bookedShipment(yesterday), 2)).resolves.toMatchObject({
      shift_id: 2,
      from: open[1]?.from,
    });
  });

  it('ca đã hẹn chưa qua nhưng hãng không còn nhận: bắt chọn ca khác', async () => {
    const saved = { shift_id: 1, title: 'Ca 1', from: new Date(now - HOUR / 2), to: new Date(now + HOUR) };
    const { internals } = makeService([shiftAt(2, now + 2 * HOUR, now + 6 * HOUR)]);
    await expect(internals.shiftForBooking(bookedShipment(saved))).rejects.toMatchObject({
      errorCode: SHIPMENT_ERROR_CODES.PICKUP_SHIFT_UNAVAILABLE,
    });
  });

  it('vận đơn cũ không có ca: tạo lại không gửi ca', async () => {
    const { internals } = makeService(open);
    await expect(internals.shiftForBooking(bookedShipment(null))).resolves.toBeNull();
  });
});

describe("ShipmentsService — đổi ca và quá ca lấy hàng", () => {
  const now = Date.now();
  const open = [shiftAt(1, now - HOUR, now + 2 * HOUR), shiftAt(2, now + 20 * HOUR, now + 24 * HOUR)];
  const actor = { userId: "u1", role: null };
  const waiting = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    _id: "s1",
    __v: 0,
    status: "awaiting_pickup",
    carrier_code: "GHN",
    carrier_kind: "live",
    shipment_code: "SHP-1",
    pickup_shift: { shift_id: 1, title: "Ca 1", from: open[0]?.from, to: open[0]?.to },
    carrier_parcels: [{ carrier_order_code: "A1" }, { carrier_order_code: "A2" }],
    ...overrides,
  });

  function setup(
    doc: Record<string, unknown>,
    updatePickShift: jest.Mock,
  ): { service: ShipmentsService; writeEvent: jest.Mock; findOneAndUpdate: jest.Mock } {
    const { internals } = makeService(open);
    const writeEvent = jest.fn().mockResolvedValue(undefined);
    const findOneAndUpdate = jest.fn().mockResolvedValue(doc);
    Object.assign(internals, {
      getShipment: jest.fn().mockResolvedValue(doc),
      assertCarrierShipment: jest.fn(),
      requireLiveCarrier: () => ({ adapterCodeFor: () => 'mock', adapterFor: () => ({ updatePickShift }) }),
      runInTransaction: (work: (session: unknown) => Promise<unknown>) => work({}),
      writeEvent,
      shipmentModel: { findOneAndUpdate },
    });
    return { service: internals as unknown as ShipmentsService, writeEvent, findOneAndUpdate };
  }

  it("đổi ca cho mọi kiện đã đặt rồi mới lưu", async () => {
    const update = jest.fn().mockResolvedValue(undefined);
    const { service, writeEvent, findOneAndUpdate } = setup(waiting(), update);
    await service.changePickupShift("s1", 2, actor);
    expect(update.mock.calls).toEqual([["A1", 2], ["A2", 2]]);
    expect(findOneAndUpdate).toHaveBeenCalledTimes(1);
    expect(writeEvent).toHaveBeenCalledTimes(1);
  });

  it("vận đơn chưa hẹn ca (tạo bằng bản cũ): đổi ca được, lịch sử ghi «chưa hẹn ca»", async () => {
    const update = jest.fn().mockResolvedValue(undefined);
    const legacy = waiting();
    delete legacy.pickup_shift;
    const { service, writeEvent, findOneAndUpdate } = setup(legacy, update);
    await service.changePickupShift("s1", 2, actor);
    expect(update).toHaveBeenCalledTimes(2);
    expect(findOneAndUpdate).toHaveBeenCalledTimes(1);
    const [, , event] = writeEvent.mock.calls[0] as [unknown, unknown, { note: string }];
    expect(event.note).toContain("chưa hẹn ca");
  });

  it("hãng từ chối 1 kiện: báo rõ kiện đó, giữ ca cũ", async () => {
    const update = jest.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("tài xế đang tới"));
    const { service, findOneAndUpdate } = setup(waiting(), update);
    await expect(service.changePickupShift("s1", 2, actor)).rejects.toMatchObject({
      errorCode: SHIPMENT_ERROR_CODES.PICKUP_CHANGE_FAILED,
    });
    expect(findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("hãng đã lấy hàng thì không đổi ca", async () => {
    const update = jest.fn();
    const { service } = setup(waiting({ status: "in_transit" }), update);
    await expect(service.changePickupShift("s1", 2, actor)).rejects.toMatchObject({
      errorCode: SHIPMENT_ERROR_CODES.PICKUP_SHIFT_LOCKED,
    });
    expect(update).not.toHaveBeenCalled();
  });

  function missed(fresh: Record<string, unknown>): { service: ShipmentsService; notifySafe: jest.Mock } {
    const { internals } = makeService(open);
    const notifySafe = jest.fn().mockResolvedValue(undefined);
    const updateOne = jest.fn().mockResolvedValue({ modifiedCount: 1 });
    const rows = [{ _id: "s1", shipment_code: "SHP-1" }];
    const chain: Record<string, unknown> = { lean: jest.fn().mockResolvedValue(rows) };
    for (const key of ["select", "sort", "limit"]) chain[key] = jest.fn().mockReturnValue(chain);
    Object.assign(internals, {
      shipmentModel: { find: () => chain, updateOne },
      syncCarrier: jest.fn().mockResolvedValue(fresh),
      notifySafe,
    });
    return { service: internals as unknown as ShipmentsService, notifySafe };
  }
  const passed = { shift_id: 1, title: "Ca 1", from: new Date(now - 6 * HOUR), to: new Date(now - HOUR) };

  it("đã bàn giao hết thì không báo quá ca (cảnh báo 2 giờ lo)", async () => {
    const handed = [{ carrier_order_code: "A1", handed_over_at: new Date() }];
    const { service, notifySafe } = missed(waiting({ pickup_shift: passed, carrier_parcels: handed }));
    await expect(service.flagMissedPickups(new Date(now))).resolves.toBe(0);
    expect(notifySafe).not.toHaveBeenCalled();
  });

  it("giao thiếu 1 kiện: đổi ca chỉ dời kiện còn lại; đã giao hết thì 409", async () => {
    const update = jest.fn().mockResolvedValue(undefined);
    const partly = [{ carrier_order_code: "A1", handed_over_at: new Date() }, { carrier_order_code: "A2" }];
    await setup(waiting({ carrier_parcels: partly }), update).service.changePickupShift("s1", 2, actor);
    expect(update.mock.calls).toEqual([["A2", 2]]);

    const all = [{ carrier_order_code: "A1", handed_over_at: new Date() }];
    await expect(setup(waiting({ carrier_parcels: all }), update).service.changePickupShift("s1", 2, actor)).rejects.toMatchObject({
      errorCode: SHIPMENT_ERROR_CODES.PICKUP_ALREADY_HANDED_OVER,
    });
  });

  it("qua ca mà hãng vẫn chưa lấy thì báo một lần", async () => {
    const { service, notifySafe } = missed(waiting({ pickup_shift: passed }));
    await expect(service.flagMissedPickups(new Date(now))).resolves.toBe(1);
    expect(notifySafe).toHaveBeenCalledTimes(1);
  });

  it("hỏi lại hãng thấy đã lấy hoặc đã dời ca thì không báo", async () => {
    for (const fresh of [waiting({ status: "in_transit", pickup_shift: passed }), waiting()]) {
      const { service, notifySafe } = missed(fresh);
      await expect(service.flagMissedPickups(new Date(now))).resolves.toBe(0);
      expect(notifySafe).not.toHaveBeenCalled();
    }
  });

  function partlyBooked(): { service: ShipmentsService; update: jest.Mock; updateOne: jest.Mock } {
    const { internals, updateOne } = makeService(open);
    const update = jest.fn().mockResolvedValue(undefined);
    Object.assign(internals, { requireLiveCarrier: () => ({ adapterCodeFor: () => 'mock', adapterFor: () => ({ updatePickShift: update }) }) });
    return { service: internals as unknown as ShipmentsService, update, updateOne };
  }
  const halfBooked = (): Record<string, unknown> =>
    waiting({ pickup_shift: passed, carrier_parcels: [{ carrier_order_code: "A1" }, { carrier_order_code: null }] });
  interface Booking {
    shiftForBooking: (shipment: unknown, id?: number) => Promise<unknown>;
  }

  it("đặt lại sau khi qua ca: dời kiện đã đặt ở hãng trước khi lưu ca mới", async () => {
    const { service, update, updateOne } = partlyBooked();
    await (service as unknown as Booking).shiftForBooking(halfBooked(), 2);
    expect(update).toHaveBeenCalledWith("A1", 2);
    expect(update.mock.invocationCallOrder[0]).toBeLessThan(updateOne.mock.invocationCallOrder[0] ?? 0);
  });

  it("hãng từ chối dời kiện đã đặt: không lưu ca mới, không đặt tiếp", async () => {
    const { service, update, updateOne } = partlyBooked();
    update.mockRejectedValue(new Error("từ chối"));
    await expect((service as unknown as Booking).shiftForBooking(halfBooked(), 2)).rejects.toMatchObject({
      errorCode: SHIPMENT_ERROR_CODES.PICKUP_CHANGE_FAILED,
    });
    expect(updateOne).not.toHaveBeenCalled();
  });

  it("đọc ca từ hãng: chỉ theo khi mọi kiện cùng một ca", async () => {
    const later = { from: new Date(now + 20 * HOUR), to: new Date(now + 24 * HOUR) };
    const current = { from: open[0]?.from ?? new Date(), to: open[0]?.to ?? new Date() };
    const { internals, updateOne } = makeService(open);
    Object.assign(internals, { getShipment: jest.fn().mockResolvedValue(waiting()), logger: { warn: jest.fn(), log: jest.fn() } });
    const apply = internals as unknown as { applyCarrierShifts: (id: string, shifts: unknown[]) => Promise<void> };
    await apply.applyCarrierShifts("s1", [later, current]);
    await apply.applyCarrierShifts("s1", [later, null]);
    expect(updateOne).not.toHaveBeenCalled();
    await apply.applyCarrierShifts("s1", [later, later]);
    expect(updateOne).toHaveBeenCalledTimes(1);
  });
});
