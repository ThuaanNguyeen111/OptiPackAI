import { Types } from 'mongoose';
import { UserRole } from '../../common/enums/user-role.enum';
import { ShipmentsService, carrierClientCode, orderWritebackChange } from './shipments.service';
import { ShipmentStatus } from './enums/shipment-status.enum';
import { ShipmentEventType } from './enums/shipment-event-type.enum';
import { SHIPMENT_ERROR_CODES } from './shipments.errors';
import { GroupFulfillmentStatus } from '../order-groups/enums/group-fulfillment-status.enum';
import { AppException } from '../../common/exceptions/app-exception';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { chargesPerParcel } from '../shipping/utils/cod.util';

//!=============================================
// C4/C5 (14/10/2026) — vận đơn giao qua HÃNG API (GHN/mock).
// Kiểm: tạo vận đơn → "chờ lấy hàng" + tạo đơn ở hãng từng kiện; lỗi hãng ghi lên vận
// đơn (không mất vận đơn); nút G1 bị chặn; sự kiện hãng (webhook / mô phỏng / đồng bộ)
// đi chung 1 hàm: chống trùng, đổi trạng thái theo luật hãng, nhóm đơn đi theo;
// huỷ ở hãng → nhóm đơn về packed và đặt lại được.
//!=============================================
describe('ShipmentsService — C4/C5 hãng API', () => {
  const groupId = new Types.ObjectId();
  const shipmentId = new Types.ObjectId();
  const orderId = new Types.ObjectId();
  const actor = { userId: 'coord-1', role: 3 };

  let shipmentModel: Record<'findById' | 'findOne' | 'findOneAndUpdate' | 'updateOne' | 'create' | 'exists', jest.Mock>;
  let eventModel: { create: jest.Mock };
  let orderGroupsService: { findOrderGroupById: jest.Mock; transitionFulfillmentStatus: jest.Mock };
  let shippingService: Record<'countParcelsToUnpack' | 'quoteChosenService' | 'persistCosts' | 'resolveLiveService' | 'parcelsOfGroup' | 'itemsOfParcels', jest.Mock>;
  let adapter: Record<'cancelShipment' | 'createLabel' | 'getShipmentDetail', jest.Mock>;
  let liveCarrier: { adapterCodeFor: jest.Mock; adapterFor: jest.Mock; bookParcel: jest.Mock; chargesFor: jest.Mock };
  let webhookEventModel: Record<'create' | 'updateOne' | 'deleteOne' | 'findOneAndUpdate', jest.Mock>;
  let config: Record<string, unknown>;
  let service: ShipmentsService;
  let outboxModel: { updateOne: jest.Mock };
  let notifications: { notify: jest.Mock };
  let returnsService: { createFromFailedDelivery: jest.Mock };

  const liveShipment = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    _id: shipmentId,
    order_group_id: groupId,
    shipment_code: 'SHP-X',
    status: ShipmentStatus.AWAITING_PICKUP,
    carrier_kind: 'live',
    carrier_code: 'GHN',
    carrier_name: 'GHN',
    service_code: 'LIGHT',
    attempt_count: 1,
    max_attempts: 2,
    booking_round: 1,
    note: null,
    to_location: null,
    picked_up_at: null,
    __v: 0,
    carrier_parcels: [
      { parcel_no: 1, order_id: orderId, client_order_code: 'SHP-X-1', carrier_order_code: 'GHN1', carrier_status: 'ready_to_pick' },
    ],
    ...over,
  });

  const eventTypes = (): string[] => eventModel.create.mock.calls.map((c) => (c as [[{ event_type: string }]])[0][0].event_type);

  beforeEach(() => {
    shipmentModel = {
      findById: jest.fn(),
      findOne: jest.fn(),
      findOneAndUpdate: jest.fn(),
      updateOne: jest.fn().mockResolvedValue({}),
      create: jest.fn(),
      exists: jest.fn().mockResolvedValue(null),
    };
    eventModel = { create: jest.fn().mockResolvedValue([{}]) };
    outboxModel = { updateOne: jest.fn().mockResolvedValue({}) };
    notifications = { notify: jest.fn().mockResolvedValue({}) };
    orderGroupsService = {
      findOrderGroupById: jest.fn().mockResolvedValue({ _id: groupId, fulfillment_status: GroupFulfillmentStatus.SHIPPED, __v: 5 }),
      transitionFulfillmentStatus: jest.fn().mockResolvedValue({}),
    };
    shippingService = {
      itemsOfParcels: jest.fn().mockResolvedValue(null),
      countParcelsToUnpack: jest.fn().mockResolvedValue(0),
      quoteChosenService: jest.fn(),
      persistCosts: jest.fn().mockResolvedValue(undefined),
      resolveLiveService: jest.fn().mockResolvedValue({ carrierCode: 'GHN', carrierName: 'GHN', volumetricDivisor: 5000, serviceCode: 'LIGHT', serviceName: 'Hàng nhẹ', serviceTypeId: 2 }),
      parcelsOfGroup: jest.fn().mockResolvedValue([
        { orderId: orderId.toString(), cartonIndex: 0, parcelNo: 1, actualG: 300, outer: { length_mm: 300, width_mm: 250, height_mm: 40 } },
      ]),
    };
    adapter = {
      cancelShipment: jest.fn().mockResolvedValue({ carrier_order_code: 'GHN1', cancelled: true, message: null }),
      createLabel: jest.fn().mockResolvedValue({ url: 'https://label', expires_at: new Date() }),
      getShipmentDetail: jest.fn(),
    };
    liveCarrier = { adapterCodeFor: jest.fn(() => 'mock'), adapterFor: jest.fn(() => adapter), bookParcel: jest.fn(),
      chargesFor: jest.fn((parcels: unknown[]) => Promise.resolve(parcels.map(() => ({ codAmount: 0, goodsValue: 0, items: [] })))) };
    webhookEventModel = {
      create: jest.fn().mockResolvedValue([{ _id: new Types.ObjectId() }]),
      updateOne: jest.fn().mockResolvedValue({}),
      deleteOne: jest.fn().mockResolvedValue({}),
      findOneAndUpdate: jest.fn().mockResolvedValue(null),
    };
    config = { 'carrier.manualStatusEnabled': true, 'carrier.ghn.webhookSecret': 's3cret', 'carrier.ghn.shopId': '227609' };
    returnsService = { createFromFailedDelivery: jest.fn().mockResolvedValue(undefined) };
    const session = { withTransaction: jest.fn(async (fn: () => Promise<void>) => fn()), endSession: jest.fn() };
    service = new ShipmentsService(
      shipmentModel as never,
      eventModel as never,
      orderGroupsService as never,
      { startSession: jest.fn().mockResolvedValue(session) } as never,
      returnsService as never,
      notifications as never,
      shippingService as never,
      liveCarrier as never,
      webhookEventModel as never,
      { get: jest.fn((k: string) => config[k]) } as never,
      outboxModel as never,
    );
  });

  it('client_order_code: lần 1 = SHP-...-<kiện>, đặt lại = SHP-...-R2-<kiện>', () => {
    expect(carrierClientCode('SHP-X', 1, 3)).toBe('SHP-X-3');
    expect(carrierClientCode('SHP-X', 2, 3)).toBe('SHP-X-R2-3');
  });

  describe('C4 — tạo vận đơn với hãng API', () => {
    const liveQuote = {
      carrierCode: 'GHN', carrierName: 'GHN', serviceCode: 'LIGHT', serviceName: 'Hàng nhẹ', etaMinDays: 1, etaMaxDays: 1,
      parcels: [{ orderId: orderId.toString(), cartonIndex: 0, parcelNo: 1, actualG: 300, volumetricG: 600, chargeableG: 600, costVnd: 20900 }],
      totalChargeableG: 600, totalCostVnd: 20900, isSample: false, isLive: true,
    };

    beforeEach(() => {
      orderGroupsService.findOrderGroupById.mockResolvedValue({ _id: groupId, fulfillment_status: GroupFulfillmentStatus.PACKED, __v: 3 });
      shippingService.quoteChosenService.mockResolvedValue(liveQuote);
      shipmentModel.create.mockImplementation((docs: Record<string, unknown>[]) => Promise.resolve([{ ...docs[0], __v: 0 }]));
    });

    it('vận đơn bắt đầu "chờ lấy hàng", kiện có client_order_code; nhóm đơn -> shipped; tạo đơn ở hãng rồi ghi mã + phí thật', async () => {
      shipmentModel.findById.mockResolvedValue(liveShipment({ carrier_parcels: [{ parcel_no: 1, order_id: orderId, client_order_code: 'SHP-X-1', carrier_order_code: null }] }));
      liveCarrier.bookParcel.mockResolvedValue({
        carrierParcel: { weight_g: 300, length_cm: 30, width_cm: 25, height_cm: 4 },
        result: { carrier_order_code: 'L88K7P', sort_code: 'GXT-M-11-00', fee: { total: 20900, service_fee: 20900, insurance_fee: 0, cod_fee: 0, remote_area_fee: 0, other_fee: 0 }, expected_delivery_at: new Date('2026-10-15T16:59:59Z') },
        assumptions: [],
      });
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve(liveShipment(u.$set)));

      await service.startDelivery(groupId.toString(), actor, undefined, undefined, { carrierCode: 'GHN', serviceCode: 'LIGHT' });

      const created = (shipmentModel.create.mock.calls[0] as [Record<string, unknown>[]])[0][0] as { status: string; carrier_kind: string; carrier_parcels: { client_order_code: string }[] };
      expect(created.status).toBe(ShipmentStatus.AWAITING_PICKUP);
      expect(created.carrier_kind).toBe('live');
      expect(created.carrier_parcels[0]?.client_order_code).toMatch(/^SHP-\d{6}-[0-9A-F]{6}-1$/);
      expect(orderGroupsService.transitionFulfillmentStatus).toHaveBeenCalledWith(groupId.toString(), GroupFulfillmentStatus.SHIPPED, 3, expect.anything());
      const set = (shipmentModel.findOneAndUpdate.mock.calls[0] as [unknown, { $set: { carrier_parcels: { carrier_order_code: string }[]; estimated_cost_vnd: number; carrier_booking_error: string | null } }])[1].$set;
      expect(set.carrier_parcels[0]?.carrier_order_code).toBe('L88K7P');
      expect(set.estimated_cost_vnd).toBe(20900);
      expect(set.carrier_booking_error).toBeNull();
      expect(eventTypes()).toEqual([ShipmentEventType.START_DELIVERY, ShipmentEventType.CARRIER_BOOKED]);
      // AOFP-325 (AC2) — "shipped" báo sàn đúng 1 lần, lúc mọi kiện đã có mã hãng (CARRIER_BOOKED).
      const statuses = outboxModel.updateOne.mock.calls.map((c) => (c as [unknown, { $setOnInsert: { status: string } }])[1].$setOnInsert.status);
      expect(statuses).toEqual(['shipped']);
      expect(notifications.notify).not.toHaveBeenCalled();
    });

    it('AOFP-319 — kiện 1 (đơn A) đã có mã, đặt tiếp kiện 2 gộp A+B → chỉ thu B, lưu cod_amount (AC1/AC3)', async () => {
      const otherId = new Types.ObjectId();
      shipmentModel.findById.mockResolvedValue(liveShipment({
        carrier_parcels: [
          { parcel_no: 1, order_id: orderId, client_order_code: 'SHP-X-1', carrier_order_code: 'GHN1', carrier_status: 'ready_to_pick', cod_amount: 200000 },
          { parcel_no: 2, order_id: orderId, order_ids: [orderId, otherId], client_order_code: 'SHP-X-2', carrier_order_code: null },
        ],
      }));
      const outer = { length_mm: 300, width_mm: 250, height_mm: 40 };
      shippingService.parcelsOfGroup.mockResolvedValue([
        { orderId: orderId.toString(), cartonIndex: 0, parcelNo: 1, actualG: 300, outer },
        { orderId: orderId.toString(), orderIds: [orderId.toString(), otherId.toString()], cartonIndex: 1, parcelNo: 2, actualG: 300, outer },
      ]);
      liveCarrier.bookParcel.mockResolvedValue({
        carrierParcel: { weight_g: 300, length_cm: 30, width_cm: 25, height_cm: 4 },
        result: { carrier_order_code: 'GHN2', sort_code: null, fee: { total: 20000 }, expected_delivery_at: null },
        assumptions: [],
      });
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve(liveShipment(u.$set)));

      // Chia tiền bằng luật thật: A 200k đã thu ở kiện 1, B 150k.
      const orders = new Map([[orderId.toString(), 200_000], [otherId.toString(), 150_000]].map(([id, total]) => [String(id), { platform: 'aurelle', payment_method: 'COD', total_amount: Number(total), items: [] }]));
      liveCarrier.chargesFor.mockImplementation((parcels: { parcelNo: number; orderIds: string[] }[], booked: (number | null)[]) =>
        Promise.resolve(chargesPerParcel(parcels.map((p) => ({ ...p, contents: [] })), orders, booked)));

      await service.bookCarrierParcels(shipmentId.toString());

      expect((liveCarrier.chargesFor.mock.calls[0] as unknown[])[1]).toEqual([200_000, null]); // kiện 1 đang có mã
      expect(liveCarrier.bookParcel).toHaveBeenCalledTimes(1);
      expect((liveCarrier.bookParcel.mock.calls[0] as [{ charge: { codAmount: number } }])[0].charge.codAmount).toBe(150_000);
      const set = (shipmentModel.findOneAndUpdate.mock.calls[0] as [unknown, { $set: { carrier_parcels: { cod_amount: number }[] } }])[1].$set;
      expect(set.carrier_parcels.map((p) => p.cod_amount)).toEqual([200000, 150000]);
    });

    it('hãng báo sai địa chỉ → vận đơn vẫn còn, lỗi ghi vào carrier_booking_error, chưa có sự kiện CARRIER_BOOKED', async () => {
      shipmentModel.findById.mockResolvedValue(liveShipment({ carrier_parcels: [{ parcel_no: 1, order_id: orderId, client_order_code: 'SHP-X-1', carrier_order_code: null }] }));
      liveCarrier.bookParcel.mockRejectedValue(new AppException('CARRIER_ADDRESS_CONFLICT', 'Số nhà/đường không thuộc phường', 422));
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve(liveShipment(u.$set)));

      const result = await service.startDelivery(groupId.toString(), actor, undefined, undefined, { carrierCode: 'GHN', serviceCode: 'LIGHT' });

      expect(result.carrier_booking_error).toContain('CARRIER_ADDRESS_CONFLICT');
      expect(eventTypes()).toEqual([ShipmentEventType.START_DELIVERY]);
      // AOFP-325 (AC1) — chưa có mã hãng → AURELLE chưa nhận "shipped"; Coordinator nhận cảnh báo.
      expect(outboxModel.updateOne).not.toHaveBeenCalled();
      expect(notifications.notify).toHaveBeenCalledWith(expect.objectContaining({
        recipientRole: UserRole.SHIPPING_COORDINATOR,
        severity: 'warning',
        message: expect.stringContaining('Chưa tạo được vận đơn GHN cho kiện 1: Số nhà/đường không thuộc phường') as string,
      }));
    });

    it('AOFP-325 (AC3) — cờ mô phỏng tắt → không trả trạng thái mô phỏng (web ẩn nút "Mô phỏng GHN")', () => {
      expect(service.simulatableCarrierStatuses().length).toBeGreaterThan(0);
      config['carrier.manualStatusEnabled'] = false;
      expect(service.simulatableCarrierStatuses()).toEqual([]);
    });

    it('vận đơn hãng đã HUỶ → tạo lại dùng đúng document, lần đặt 2, client_order_code có R2', async () => {
      shipmentModel.findOne.mockResolvedValue(liveShipment({ status: ShipmentStatus.CANCELLED, booking_round: 1 }));
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve(liveShipment(u.$set)));
      shipmentModel.findById.mockResolvedValue(liveShipment({ status: ShipmentStatus.AWAITING_PICKUP }));

      await service.startDelivery(groupId.toString(), actor, undefined, undefined, { carrierCode: 'GHN', serviceCode: 'LIGHT' });

      expect(shipmentModel.create).not.toHaveBeenCalled();
      const [filter, update] = shipmentModel.findOneAndUpdate.mock.calls[0] as [Record<string, unknown>, { $set: { booking_round: number; carrier_parcels: { client_order_code: string }[] } }];
      expect(filter.status).toBe(ShipmentStatus.CANCELLED);
      expect(update.$set.booking_round).toBe(2);
      expect(update.$set.carrier_parcels[0]?.client_order_code).toBe('SHP-X-R2-1');
    });
  });

  it('nút G1 (giao thành công) bị chặn với vận đơn do hãng quản lý', async () => {
    shipmentModel.findById.mockResolvedValue(liveShipment({ status: ShipmentStatus.OUT_FOR_DELIVERY }));
    await expect(service.markDelivered(shipmentId.toString(), 0, actor)).rejects.toMatchObject({ errorCode: SHIPMENT_ERROR_CODES.MANAGED_BY_CARRIER });
  });

  describe('C5 — sự kiện của hãng', () => {
    const evt = (status: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
      OrderCode: 'GHN1', Type: 'switch_status', Status: status, Time: '2026-10-14T03:00:00.000Z', ...extra,
    });

    it('picked → in_transit, ghi CARRIER_STATUS kèm nguồn; nhóm đơn giữ shipped', async () => {
      shipmentModel.findOne.mockResolvedValue(liveShipment());
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve(liveShipment(u.$set)));

      const result = await service.processCarrierEvent(evt('picked'), 'carrier_webhook', actor);

      expect(result).toBe('applied:awaiting_pickup->in_transit');
      const created = (eventModel.create.mock.calls[0] as [Record<string, unknown>[]])[0][0];
      expect(created).toMatchObject({ event_type: ShipmentEventType.CARRIER_STATUS, source: 'carrier_webhook', carrier_status: 'picked' });
      expect(orderGroupsService.transitionFulfillmentStatus).not.toHaveBeenCalled();
    });

    it('delivered → vận đơn delivered + nhóm đơn delivered', async () => {
      shipmentModel.findOne.mockResolvedValue(liveShipment({ status: ShipmentStatus.OUT_FOR_DELIVERY }));
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve(liveShipment(u.$set)));

      await service.processCarrierEvent(evt('delivered'), 'carrier_simulated', actor);

      expect(orderGroupsService.transitionFulfillmentStatus).toHaveBeenCalledWith(groupId.toString(), GroupFulfillmentStatus.DELIVERED, 5, expect.anything());
    });

    it('2 kiện: 1 kiện giao xong, kiện kia đang trung chuyển → vận đơn CHƯA delivered', async () => {
      shipmentModel.findOne.mockResolvedValue(liveShipment({
        status: ShipmentStatus.IN_TRANSIT,
        carrier_parcels: [
          { parcel_no: 1, order_id: orderId, client_order_code: 'SHP-X-1', carrier_order_code: 'GHN1', carrier_status: 'transporting' },
          { parcel_no: 2, order_id: orderId, client_order_code: 'SHP-X-2', carrier_order_code: 'GHN2', carrier_status: 'transporting' },
        ],
      }));

      const result = await service.processCarrierEvent(evt('delivered'), 'carrier_webhook', actor);

      expect(result).toContain('recorded:in_transit');
      expect(shipmentModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(orderGroupsService.transitionFulfillmentStatus).not.toHaveBeenCalled();
    });

    it('sự kiện trùng (GHN gửi lại) → bỏ qua, không đọc vận đơn', async () => {
      webhookEventModel.create.mockRejectedValue({ code: 11000 });
      expect(await service.processCarrierEvent(evt('picked'), 'carrier_webhook', actor)).toBe('duplicate');
      expect(shipmentModel.findOne).not.toHaveBeenCalled();
    });

    it('AOFP-324 AC1: delivered lúc 10:00, nhận delivering Time 09:30 → giữ nguyên, sổ ghi ignored:stale', async () => {
      shipmentModel.findOne.mockResolvedValue(liveShipment({
        status: ShipmentStatus.DELIVERED,
        carrier_parcels: [{ parcel_no: 1, order_id: orderId, client_order_code: 'SHP-X-1', carrier_order_code: 'GHN1', carrier_status: 'delivered', carrier_status_at: new Date('2026-10-14T10:00:00.000Z') }],
      }));
      const result = await service.processCarrierEvent(evt('delivering', { Time: '2026-10-14T09:30:00.000Z' }), 'carrier_webhook', actor);
      expect(result).toBe('ignored:stale');
      expect(shipmentModel.updateOne).not.toHaveBeenCalled();
      expect(shipmentModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(webhookEventModel.updateOne).toHaveBeenCalledWith(expect.anything(), { $set: { result: 'ignored:stale', shipment_id: shipmentId } });
    });

    it('AOFP-324: sự kiện mới hơn trạng thái kiện vẫn được áp dụng', async () => {
      shipmentModel.findOne.mockResolvedValue(liveShipment({
        carrier_parcels: [{ parcel_no: 1, order_id: orderId, client_order_code: 'SHP-X-1', carrier_order_code: 'GHN1', carrier_status: 'ready_to_pick', carrier_status_at: new Date('2026-10-14T02:00:00.000Z') }],
      }));
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve(liveShipment(u.$set)));
      expect(await service.processCarrierEvent(evt('picked'), 'carrier_webhook', actor)).toContain('applied:');
    });

    it('AOFP-324 AC2: xung đột phiên bản liên tục → webhook trả 503 (GHN gửi lại), bản ghi chống trùng bị xoá', async () => {
      shipmentModel.findOne.mockResolvedValue(liveShipment());
      shipmentModel.findOneAndUpdate.mockResolvedValue(null); // __v luôn lệch
      const err: unknown = await service.handleGhnWebhook({ ...evt('picked'), ShopID: 227609 }, 's3cret').catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AppException);
      expect((err as AppException).getStatus()).toBe(503);
      expect(webhookEventModel.deleteOne).toHaveBeenCalled();
    });

    it('AOFP-324: bản ghi kẹt processing quá 5 phút → xử lý lại; còn mới → trùng', async () => {
      webhookEventModel.create.mockRejectedValue({ code: 11000 });
      const stuckId = new Types.ObjectId();
      webhookEventModel.findOneAndUpdate.mockResolvedValueOnce({ _id: stuckId });
      shipmentModel.findOne.mockResolvedValue(liveShipment());
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve(liveShipment(u.$set)));
      expect(await service.processCarrierEvent(evt('picked'), 'carrier_webhook', actor)).toContain('applied:');
      const filter = (webhookEventModel.findOneAndUpdate.mock.calls[0] as [{ result: string; updated_at: { $lt: Date } }])[0];
      expect(filter.result).toBe('processing');
      expect(Date.now() - filter.updated_at.$lt.getTime()).toBeGreaterThanOrEqual(5 * 60 * 1000 - 50);
      expect(webhookEventModel.updateOne).toHaveBeenCalledWith({ _id: stuckId }, expect.anything());

      webhookEventModel.findOneAndUpdate.mockResolvedValueOnce(null);
      expect(await service.processCarrierEvent(evt('picked'), 'carrier_webhook', actor)).toBe('duplicate');
    });

    it('xử lý lỗi tạm thời → xoá bản ghi chống trùng để GHN gửi lại được', async () => {
      shipmentModel.findOne.mockRejectedValue(new Error('db down'));
      await expect(service.processCarrierEvent(evt('picked'), 'carrier_webhook', actor)).rejects.toThrow('db down');
      expect(webhookEventModel.deleteOne).toHaveBeenCalled();
    });

    it('sự cố "lost" → gắn cờ, ghi CARRIER_INCIDENT, không đổi trạng thái', async () => {
      shipmentModel.findOne.mockResolvedValue(liveShipment({ status: ShipmentStatus.IN_TRANSIT }));
      const result = await service.processCarrierEvent(evt('lost', { Reason: 'Thất lạc tại kho' }), 'carrier_webhook', actor);
      expect(result).toBe('incident:lost');
      expect(eventTypes()).toEqual([ShipmentEventType.CARRIER_INCIDENT]);
      expect(shipmentModel.findOneAndUpdate).not.toHaveBeenCalled();
      // AOFP-338 F-52 — loại thông báo riêng, không phải "đang hoàn về kho".
      expect(notifications.notify).toHaveBeenCalledWith(expect.objectContaining({ type: NotificationType.CARRIER_INCIDENT }));
      // Điều phối xác minh trước; Chủ cửa hàng chỉ nhận tin khi Điều phối đã xác nhận mất.
      expect(notifications.notify.mock.calls.map((c) => (c as [{ recipientRole: number }])[0].recipientRole)).toEqual([UserRole.SHIPPING_COORDINATOR]);
    });

    it('hãng báo thêm về kiện ĐÃ xác nhận mất → chỉ ghi sổ và báo Điều phối, không đổi vận đơn', async () => {
      shipmentModel.findOne.mockResolvedValue(liveShipment({
        status: ShipmentStatus.OUT_FOR_DELIVERY,
        carrier_parcels: [
          { parcel_no: 1, order_id: orderId, carrier_order_code: 'GHN1', carrier_status: 'lost', lost_confirmed_at: new Date() },
          { parcel_no: 2, order_id: orderId, carrier_order_code: 'GHN2', carrier_status: 'delivering' },
        ],
      }));
      expect(await service.processCarrierEvent(evt('delivered'), 'carrier_webhook', actor)).toBe('recorded:lost_confirmed');
      expect(shipmentModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(shipmentModel.updateOne).not.toHaveBeenCalled();
      expect(outboxModel.updateOne).not.toHaveBeenCalled();
      expect(eventTypes()).toEqual([ShipmentEventType.CARRIER_INCIDENT]);
      expect(notifications.notify).toHaveBeenCalledTimes(1);
    });

    it('một kiện đã xác nhận mất, kiện còn lại giao xong → vận đơn giao xong', async () => {
      const current = liveShipment({
        status: ShipmentStatus.OUT_FOR_DELIVERY,
        carrier_parcels: [
          { parcel_no: 1, order_id: orderId, carrier_order_code: 'GHN1', carrier_status: 'delivering' },
          { parcel_no: 2, order_id: orderId, carrier_order_code: 'GHN2', carrier_status: 'lost', lost_confirmed_at: new Date() },
        ],
      });
      shipmentModel.findOne.mockResolvedValue(current);
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve({ ...current, ...u.$set }));
      await service.processCarrierEvent(evt('delivered'), 'carrier_webhook', actor);
      expect((shipmentModel.findOneAndUpdate.mock.calls[0] as [unknown, { $set: Record<string, unknown> }])[1].$set.status).toBe(ShipmentStatus.DELIVERED);
    });

    it('delivery_fail → delivery_failed, lý do GHN-DFC1A4 → customer_unreachable', async () => {
      shipmentModel.findOne.mockResolvedValue(liveShipment({ status: ShipmentStatus.OUT_FOR_DELIVERY }));
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve(liveShipment(u.$set)));
      await service.processCarrierEvent(evt('delivery_fail', { ReasonCode: 'GHN-DFC1A4' }), 'carrier_webhook', actor);
      const set = (shipmentModel.findOneAndUpdate.mock.calls[0] as [unknown, { $set: Record<string, unknown> }])[1].$set;
      expect(set.status).toBe(ShipmentStatus.DELIVERY_FAILED);
      expect(set.last_failure_reason).toBe('customer_unreachable');
    });

    it('webhook sai khoá bí mật → 401, không xử lý', async () => {
      await expect(service.handleGhnWebhook(evt('picked'), 'wrong')).rejects.toMatchObject({ errorCode: SHIPMENT_ERROR_CODES.WEBHOOK_UNAUTHORIZED });
      expect(webhookEventModel.create).not.toHaveBeenCalled();
    });

    it('nút mô phỏng tắt (CARRIER_MANUAL_STATUS_ENABLED khác true) → 403', async () => {
      config['carrier.manualStatusEnabled'] = false;
      await expect(service.simulateCarrierStatus(shipmentId.toString(), 'picked', actor)).rejects.toMatchObject({ errorCode: SHIPMENT_ERROR_CODES.CARRIER_SIMULATION_DISABLED });
    });

    it('nút mô phỏng bật → dựng payload GHN cho từng kiện, đi qua cùng hàm xử lý', async () => {
      shipmentModel.findById.mockResolvedValue(liveShipment());
      shipmentModel.findOne.mockResolvedValue(liveShipment());
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve(liveShipment(u.$set)));
      await service.simulateCarrierStatus(shipmentId.toString(), 'picked', actor);
      const rec = (webhookEventModel.create.mock.calls[0] as [Record<string, unknown>[]])[0][0];
      expect(rec).toMatchObject({ source: 'carrier_simulated', order_code: 'GHN1', status: 'picked' });
    });

    it('shipper quét nhãn 1 kiện → chỉ kiện đó đổi trạng thái; mã lạ → 409', async () => {
      const twoParcels = (over: Record<string, unknown> = {}): Record<string, unknown> => liveShipment({
        carrier_parcels: [
          { parcel_no: 1, order_id: orderId, client_order_code: 'SHP-X-1', carrier_order_code: 'GHN1', carrier_status: 'ready_to_pick' },
          { parcel_no: 2, order_id: orderId, client_order_code: 'SHP-X-2', carrier_order_code: 'GHN2', carrier_status: 'ready_to_pick' },
        ],
        ...over,
      });
      shipmentModel.findById.mockResolvedValue(twoParcels());
      shipmentModel.findOne.mockResolvedValue(twoParcels());
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve(twoParcels(u.$set)));
      await service.simulateCarrierStatus(shipmentId.toString(), 'picked', actor, undefined, undefined, 'ghn2');
      const codes = webhookEventModel.create.mock.calls.map((c) => (c as [Record<string, unknown>[]])[0][0]?.order_code);
      expect(codes).toEqual(['GHN2']);
      await expect(service.simulateCarrierStatus(shipmentId.toString(), 'picked', actor, undefined, undefined, 'KHAC')).rejects.toMatchObject({
        errorCode: SHIPMENT_ERROR_CODES.CARRIER_NOT_BOOKED,
      });
    });
  });

  describe('01/12/2026 — webhook Ahamove (giao hỏa tốc)', () => {
    const ahaShipment = (over: Record<string, unknown> = {}): Record<string, unknown> => liveShipment({
      carrier_code: 'AHAMOVE',
      carrier_name: 'Ahamove (giao hỏa tốc)',
      carrier_parcels: [{ parcel_no: 1, order_id: orderId, client_order_code: 'SHP-X-1', carrier_order_code: '26AHA1', carrier_status: 'ready_to_pick' }],
      ...over,
    });
    const body = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
      _id: '26AHA1',
      status: 'ACCEPTED',
      sub_status: 'BOARDED',
      accept_time: 1764560000,
      supplier_id: '84901234567',
      supplier_name: 'Tài xế A',
      path: [{ address: 'Kho' }, { address: 'Khách', tracking_number: 'SHP-X-1', status: '' }],
      ...over,
    });

    beforeEach(() => {
      config['carrier.ahamove.webhookSecret'] = 'aha-secret';
    });

    it('sai / thiếu khoá → 401, không xử lý', async () => {
      await expect(service.handleAhamoveWebhook(body() as never, { apikey: 'sai' })).rejects.toMatchObject({ errorCode: SHIPMENT_ERROR_CODES.WEBHOOK_UNAUTHORIZED });
      await expect(service.handleAhamoveWebhook(body() as never, {})).rejects.toMatchObject({ errorCode: SHIPMENT_ERROR_CODES.WEBHOOK_UNAUTHORIZED });
      expect(webhookEventModel.create).not.toHaveBeenCalled();
    });

    it('ACCEPTED → sự kiện "picking" (vận đơn vẫn chờ lấy), ghi tài xế lên vận đơn, sổ ghi hãng ahamove', async () => {
      shipmentModel.findOne.mockResolvedValue(ahaShipment());
      const res = await service.handleAhamoveWebhook(body(), { authorization: 'Bearer aha-secret' });
      expect(res.ok).toBe(true);
      const rec = (webhookEventModel.create.mock.calls[0] as [Record<string, unknown>[]])[0][0];
      expect(rec).toMatchObject({ carrier: 'ahamove', order_code: '26AHA1', status: 'picking', source: 'carrier_webhook' });
      expect(shipmentModel.updateOne).toHaveBeenCalledWith(
        { 'carrier_parcels.carrier_order_code': '26AHA1' },
        { $set: { shipper_name: 'Tài xế A', shipper_phone: '0901234567' } },
      );
    });

    it('COMPLETED + điểm giao COMPLETED → delivered; nhóm đơn delivered', async () => {
      shipmentModel.findOne.mockResolvedValue(ahaShipment({ status: ShipmentStatus.OUT_FOR_DELIVERY }));
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve(ahaShipment(u.$set)));
      const res = await service.handleAhamoveWebhook(
        body({ status: 'COMPLETED', sub_status: '', complete_time: 1764563600, path: [{ address: 'Kho' }, { address: 'Khách', tracking_number: 'SHP-X-1', status: 'COMPLETED' }] }),
        { apikey: 'aha-secret' },
      );
      expect(res.result).toBe('applied:out_for_delivery->delivered');
      expect(orderGroupsService.transitionFulfillmentStatus).toHaveBeenCalledWith(groupId.toString(), GroupFulfillmentStatus.DELIVERED, 5, expect.anything());
    });

    it('không có tài xế nhận → Ahamove tự huỷ → kiện "cancel", vận đơn cancelled, nhóm đơn về packed để đặt lại', async () => {
      shipmentModel.findOne.mockResolvedValue(ahaShipment());
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve(ahaShipment(u.$set)));
      const res = await service.handleAhamoveWebhook(
        body({ status: 'CANCELLED', sub_status: '', cancel_time: 1764560600, cancel_comment: 'Auto cancel, no driver accepted', supplier_id: '', supplier_name: '' }),
        { apikey: 'aha-secret' },
      );
      expect(res.result).toBe('applied:awaiting_pickup->cancelled');
      expect(orderGroupsService.transitionFulfillmentStatus).toHaveBeenCalledWith(groupId.toString(), GroupFulfillmentStatus.PACKED, 5, expect.anything());
      expect(shipmentModel.updateOne).not.toHaveBeenCalledWith({ 'carrier_parcels.carrier_order_code': '26AHA1' }, expect.anything());
    });

    it('trạng thái lạ → 200, bỏ qua', async () => {
      const res = await service.handleAhamoveWebhook(body({ status: 'SOMETHING_NEW' }), { apikey: 'aha-secret' });
      expect(res).toEqual({ ok: true, result: 'ignored:unknown_status' });
      expect(webhookEventModel.create).not.toHaveBeenCalled();
    });
  });

  describe('C4 — huỷ ở hãng', () => {
    it('chờ lấy hàng → hãng huỷ được → vận đơn cancelled, nhóm đơn shipped -> packed', async () => {
      shipmentModel.findById.mockResolvedValue(liveShipment());
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve(liveShipment(u.$set)));

      const result = await service.cancelCarrier(shipmentId.toString(), actor, 'GHN-CO001');

      expect(adapter.cancelShipment).toHaveBeenCalledWith('GHN1', 'GHN-CO001');
      expect(result.status).toBe(ShipmentStatus.CANCELLED);
      expect(eventTypes()).toEqual([ShipmentEventType.CARRIER_CANCELLED]);
      expect(orderGroupsService.transitionFulfillmentStatus).toHaveBeenCalledWith(groupId.toString(), GroupFulfillmentStatus.PACKED, 5, expect.anything());
    });

    it('đã lấy hàng (in_transit) → không cho huỷ', async () => {
      shipmentModel.findById.mockResolvedValue(liveShipment({ status: ShipmentStatus.IN_TRANSIT }));
      await expect(service.cancelCarrier(shipmentId.toString(), actor)).rejects.toMatchObject({ errorCode: SHIPMENT_ERROR_CODES.CARRIER_CANCEL_NOT_ALLOWED });
      expect(adapter.cancelShipment).not.toHaveBeenCalled();
    });

    it('hãng từ chối huỷ → 409, vận đơn giữ nguyên', async () => {
      shipmentModel.findById.mockResolvedValue(liveShipment());
      adapter.cancelShipment.mockResolvedValue({ carrier_order_code: 'GHN1', cancelled: false, message: 'Đơn đã lấy' });
      await expect(service.cancelCarrier(shipmentId.toString(), actor)).rejects.toMatchObject({ errorCode: SHIPMENT_ERROR_CODES.CARRIER_CANCEL_REJECTED });
      expect(shipmentModel.findOneAndUpdate).not.toHaveBeenCalled();
    });
  });

  //!=============================================
  // G2 (28/10/2026) — nhóm gộp 2 đơn = 2 vận đơn GHN: báo sàn trạng thái của TỪNG đơn.
  //!=============================================
  describe('G2 — báo sàn theo từng đơn', () => {
    const orderB = new Types.ObjectId();
    const twoOrders = (a: string, b: string, over: Record<string, unknown> = {}): Record<string, unknown> => liveShipment({
      status: ShipmentStatus.IN_TRANSIT,
      carrier_parcels: [
        { parcel_no: 1, order_id: orderId, client_order_code: 'SHP-X-1', carrier_order_code: 'GHN1', carrier_status: a },
        { parcel_no: 2, order_id: orderB, client_order_code: 'SHP-X-2', carrier_order_code: 'GHN2', carrier_status: b },
      ],
      ...over,
    });
    const keys = (): string[] => outboxModel.updateOne.mock.calls.map((c) => (c as [{ idempotency_key: string }])[0].idempotency_key);
    const evt = (code: string, status: string): Record<string, unknown> => ({
      OrderCode: code, Type: 'switch_status', Status: status, Time: '2026-10-28T03:00:00.000Z',
    });

    it('kiện đơn A giao xong, kiện đơn B còn chạy → vận đơn giữ nguyên, nhưng đơn A được báo "delivered"', async () => {
      shipmentModel.findOne.mockResolvedValue(twoOrders('delivering', 'transporting'));
      const result = await service.processCarrierEvent(evt('GHN1', 'delivered'), 'carrier_webhook', actor);
      expect(result).toContain('recorded:in_transit');
      expect(keys()).toEqual([`ord:${orderId.toString()}:delivered:1.${String(Date.parse('2026-10-28T03:00:00.000Z'))}`]);
    });

    it('kiện cuối giao xong → chỉ báo đơn của kiện đó, KHÔNG báo "delivered" gộp cho cả vận đơn', async () => {
      shipmentModel.findOne.mockResolvedValue(twoOrders('delivered', 'delivering', { status: ShipmentStatus.OUT_FOR_DELIVERY }));
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve(twoOrders('delivered', 'delivered', u.$set)));
      await service.processCarrierEvent(evt('GHN2', 'delivered'), 'carrier_webhook', actor);
      expect(keys()).toEqual([`ord:${orderB.toString()}:delivered:1.${String(Date.parse('2026-10-28T03:00:00.000Z'))}`]);
    });

    it('sự kiện cũ "đang giao" tới sau khi đơn đã giao → không báo lùi', async () => {
      shipmentModel.findOne.mockResolvedValue(twoOrders('delivered', 'transporting'));
      await service.processCarrierEvent(evt('GHN1', 'delivering'), 'carrier_webhook', actor);
      expect(outboxModel.updateOne).not.toHaveBeenCalled();
    });

    it('orderWritebackChange: chỉ trả khi trạng thái của đơn thật sự đổi', () => {
      const parcels = (twoOrders('transporting', 'transporting').carrier_parcels) as never;
      expect(orderWritebackChange(parcels, 'GHN1', 'delivery_fail')).toEqual([{ orderId, status: 'failed_delivery' }]);
      expect(orderWritebackChange(parcels, 'GHN1', 'sorting')).toEqual([]); // vẫn trung chuyển
      expect(orderWritebackChange(parcels, 'KHONG_CO', 'delivered')).toEqual([]);
    });

    it('AOFP-224: kiện gộp 2 đơn giao xong → báo sàn cho cả 2 đơn', () => {
      const [a, b] = [new Types.ObjectId(), new Types.ObjectId()];
      const parcels = [
        { order_id: a, order_ids: [a, b], carrier_order_code: 'GHN9', carrier_status: 'delivering' },
      ] as never;
      expect(orderWritebackChange(parcels, 'GHN9', 'delivered')).toEqual([
        { orderId: a, status: 'delivered' },
        { orderId: b, status: 'delivered' },
      ]);
    });
  });

  //!=============================================
  // AOFP-326 — vận đơn nhiều kiện: huỷ lẻ / hoàn lẻ tính theo từng kiện, từng đơn.
  //!=============================================
  describe('AOFP-326 — huỷ lẻ, hoàn lẻ theo kiện', () => {
    const orderB = new Types.ObjectId();
    const twoParcels = (a: string, b: string, over: Record<string, unknown> = {}): Record<string, unknown> => liveShipment({
      status: ShipmentStatus.OUT_FOR_DELIVERY,
      carrier_parcels: [
        { parcel_no: 1, order_id: orderId, order_ids: [orderId], client_order_code: 'SHP-X-1', carrier_order_code: 'GHN1', carrier_status: a },
        { parcel_no: 2, order_id: orderB, order_ids: [orderB], client_order_code: 'SHP-X-2', carrier_order_code: 'GHN2', carrier_status: b },
      ],
      ...over,
    });
    const evt = (code: string, status: string): Record<string, unknown> => ({
      OrderCode: code, Type: 'switch_status', Status: status, Time: '2026-11-19T03:00:00.000Z',
    });
    const keys = (): string[] => outboxModel.updateOne.mock.calls.map((c) => (c as [{ idempotency_key: string }])[0].idempotency_key);

    it('AC1 — kiện 2 đã huỷ, kiện 1 giao xong → nhóm KHÔNG delivered, có sự cố "Kiện 2 đã hủy"', async () => {
      shipmentModel.findOne.mockResolvedValue(twoParcels('delivering', 'cancel'));

      const result = await service.processCarrierEvent(evt('GHN1', 'delivered'), 'carrier_webhook', actor);

      expect(result).toContain('recorded:out_for_delivery');
      expect(shipmentModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(orderGroupsService.transitionFulfillmentStatus).not.toHaveBeenCalled();
      const set = (shipmentModel.updateOne.mock.calls.at(-1) as [unknown, { $set: Record<string, unknown> }])[1].$set;
      expect(set.carrier_incident).toBe('Kiện 2 đã hủy');
    });

    it('AC2 — kiện 2 đã huỷ (vận đơn đang chạy) → "Tạo lại ở hãng" đặt lại kiện 2 với client_order_code mới', async () => {
      const current = twoParcels('delivering', 'cancel', { carrier_incident: 'Kiện 2 đã hủy' });
      shipmentModel.findById.mockResolvedValue(current);
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve({ ...current, ...u.$set }));
      shippingService.parcelsOfGroup.mockResolvedValue([
        { orderId: orderId.toString(), cartonIndex: 0, parcelNo: 1, actualG: 300, outer: { length_mm: 300, width_mm: 250, height_mm: 40 } },
        { orderId: orderB.toString(), cartonIndex: 0, parcelNo: 2, actualG: 300, outer: { length_mm: 300, width_mm: 250, height_mm: 40 } },
      ]);
      liveCarrier.bookParcel.mockResolvedValue({
        result: { carrier_order_code: 'GHN2B', sort_code: null, fee: { total: 20000 }, expected_delivery_at: null },
        carrierParcel: { weight_g: 300, length_cm: 30, width_cm: 25, height_cm: 4 },
      });

      const updated = await service.bookCarrierParcels(shipmentId.toString());

      expect(liveCarrier.bookParcel).toHaveBeenCalledTimes(1);
      const input = (liveCarrier.bookParcel.mock.calls[0] as [{ clientOrderCode: string }])[0];
      expect(input.clientOrderCode).not.toBe('SHP-X-2');
      const parcels = updated.carrier_parcels as unknown as { parcel_no: number; carrier_order_code: string; client_order_code: string; carrier_status: string }[];
      expect(parcels[1]).toMatchObject({ carrier_order_code: 'GHN2B', client_order_code: input.clientOrderCode, carrier_status: 'ready_to_pick' });
      expect(parcels[0]).toMatchObject({ carrier_order_code: 'GHN1', carrier_status: 'delivering' });
      const set = (shipmentModel.findOneAndUpdate.mock.calls[0] as [unknown, { $set: Record<string, unknown> }])[1].$set;
      expect(set.carrier_incident).toBeNull();
      expect(set.carrier_status).toBeUndefined(); // vận đơn đang giao — không kéo lùi về "ready_to_pick"
    });

    it('AOFP-771 — đặt lại kiện đã huỷ: kiện đã bàn giao giữ nguyên giờ bàn giao, kiện đặt lại thì xoá', async () => {
      const handedAt = new Date('2026-11-19T01:00:00Z');
      const current = twoParcels('ready_to_pick', 'cancel', { status: ShipmentStatus.AWAITING_PICKUP });
      const parcelsIn = current.carrier_parcels as Record<string, unknown>[];
      Object.assign(parcelsIn[0] ?? {}, { handed_over_at: handedAt, handed_over_by: 'u9' });
      Object.assign(parcelsIn[1] ?? {}, { handed_over_at: handedAt, handed_over_by: 'u9' });
      shipmentModel.findById.mockResolvedValue(current);
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve({ ...current, ...u.$set }));
      shippingService.parcelsOfGroup.mockResolvedValue([
        { orderId: orderB.toString(), cartonIndex: 0, parcelNo: 2, actualG: 300, outer: { length_mm: 300, width_mm: 250, height_mm: 40 } },
      ]);
      liveCarrier.bookParcel.mockResolvedValue({
        result: { carrier_order_code: 'GHN2B', sort_code: null, fee: { total: 20000 }, expected_delivery_at: null },
        carrierParcel: { weight_g: 300, length_cm: 30, width_cm: 25, height_cm: 4 },
      });

      const updated = await service.bookCarrierParcels(shipmentId.toString());

      const parcels = updated.carrier_parcels as unknown as { handed_over_at: Date | null; handed_over_by: string | null }[];
      expect(parcels[0]).toMatchObject({ handed_over_at: handedAt, handed_over_by: 'u9' });
      expect(parcels[1]).toMatchObject({ handed_over_at: null, handed_over_by: null });
    });

    it('AC3 — kiện 1 (đơn A) đã giao, kiện 2 (đơn B) hoàn → phiếu hoàn chỉ đơn B, chỉ đơn B báo "returned", nhóm giữ "đã giao"', async () => {
      const current = twoParcels('delivered', 'returned', { status: ShipmentStatus.RETURNING_TO_WAREHOUSE });
      shipmentModel.findById.mockResolvedValue(current);
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve({ ...current, ...u.$set }));

      await service.receiveReturn(shipmentId.toString(), 0, actor);

      expect(returnsService.createFromFailedDelivery).toHaveBeenCalledWith(groupId.toString(), shipmentId.toString(), actor.userId, expect.anything(), [orderB], null);
      expect(orderGroupsService.transitionFulfillmentStatus).toHaveBeenCalledWith(groupId.toString(), GroupFulfillmentStatus.DELIVERED, 5, expect.anything());
      expect(keys()).toHaveLength(1);
      expect(keys()[0]).toMatch(new RegExp(`^ord:${orderB.toString()}:returned:`));
    });

    it('đơn 2 kiện chỉ kiện 2 về → phiếu hoàn nhận đúng món trong kiện 2, không phải cả đơn', async () => {
      const current = twoParcels('delivered', 'returned', { status: ShipmentStatus.RETURNING_TO_WAREHOUSE });
      (current.carrier_parcels as Record<string, unknown>[]).forEach((p) => { p.order_id = orderId; p.order_ids = [orderId]; });
      shipmentModel.findById.mockResolvedValue(current);
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve({ ...current, ...u.$set }));
      const inParcel = [{ sku: 'AO', quantity: 1 }];
      shippingService.itemsOfParcels.mockResolvedValue(inParcel);

      await service.receiveReturn(shipmentId.toString(), 0, actor);

      expect(shippingService.itemsOfParcels).toHaveBeenCalledWith(groupId.toString(), [2]);
      expect(returnsService.createFromFailedDelivery).toHaveBeenCalledWith(groupId.toString(), shipmentId.toString(), actor.userId, expect.anything(), [orderId], inParcel);
    });

    it('kiện 2 bị mất, kiện 1 giao xong → vận đơn và nhóm KHÔNG thành "đã giao"; đơn A vẫn báo đã giao, đơn B không báo gì', async () => {
      shipmentModel.findOne.mockResolvedValue(twoParcels('delivering', 'lost'));

      const result = await service.processCarrierEvent(evt('GHN1', 'delivered'), 'carrier_webhook', actor);

      expect(result).toContain('recorded:out_for_delivery');
      expect(shipmentModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(orderGroupsService.transitionFulfillmentStatus).not.toHaveBeenCalled();
      expect(keys()).toHaveLength(1);
      expect(keys()[0]).toMatch(new RegExp(`^ord:${orderId.toString()}:delivered:`));
    });

    it('mọi kiện hoàn → nhóm returned, báo "returned" cho từng đơn', async () => {
      const current = twoParcels('returned', 'returned', { status: ShipmentStatus.RETURNING_TO_WAREHOUSE });
      shipmentModel.findById.mockResolvedValue(current);
      shipmentModel.findOneAndUpdate.mockImplementation((_f: unknown, u: { $set: Record<string, unknown> }) => Promise.resolve({ ...current, ...u.$set }));

      await service.receiveReturn(shipmentId.toString(), 0, actor);

      expect(returnsService.createFromFailedDelivery).toHaveBeenCalledWith(groupId.toString(), shipmentId.toString(), actor.userId, expect.anything(), [orderId, orderB], null);
      expect(orderGroupsService.transitionFulfillmentStatus).toHaveBeenCalledWith(groupId.toString(), GroupFulfillmentStatus.RETURNED, 5, expect.anything());
      expect(keys().map((k) => k.split(':').slice(0, 3).join(':')).sort()).toEqual([`ord:${orderB.toString()}:returned`, `ord:${orderId.toString()}:returned`].sort());
    });
  });
});
