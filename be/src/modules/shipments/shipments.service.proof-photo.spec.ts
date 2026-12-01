import { Types } from 'mongoose';
import { ShipmentsService } from './shipments.service';
import { ShipmentStatus } from './enums/shipment-status.enum';
import { DeliveryFailureReason } from './enums/delivery-failure-reason.enum';
import { GroupFulfillmentStatus } from '../order-groups/enums/group-fulfillment-status.enum';

//!=============================================
// 10/11/2026 — ảnh bằng chứng giao hàng (BE_MOBILE_CHECKLIST mục 4): ảnh ghi vào lịch sử.
// 01/12/2026 — bỏ shop tự giao: ảnh không còn bắt buộc khi giao thành công.
//!=============================================
describe('ShipmentsService — ảnh bằng chứng', () => {
  const groupId = new Types.ObjectId();
  const shipmentId = new Types.ObjectId();
  const actor = { userId: 'coord-1', role: 3 };
  const photo = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/a.jpg';

  let shipmentModel: { findById: jest.Mock; findOneAndUpdate: jest.Mock };
  let eventModel: { create: jest.Mock };
  let service: ShipmentsService;

  const shipment = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    _id: shipmentId, order_group_id: groupId, shipment_code: 'SHP-X', status: ShipmentStatus.OUT_FOR_DELIVERY,
    attempt_count: 1, max_attempts: 2, carrier_code: null, __v: 0, ...over,
  });
  const firstEvent = (): Record<string, unknown> => (eventModel.create.mock.calls[0] as [[Record<string, unknown>]])[0][0];

  beforeEach(() => {
    shipmentModel = { findById: jest.fn(), findOneAndUpdate: jest.fn() };
    eventModel = { create: jest.fn().mockResolvedValue([{}]) };
    const orderGroupsService = {
      findOrderGroupById: jest.fn().mockResolvedValue({ _id: groupId, fulfillment_status: GroupFulfillmentStatus.SHIPPED, __v: 5 }),
      transitionFulfillmentStatus: jest.fn().mockResolvedValue({}),
    };
    const session = { withTransaction: jest.fn(async (fn: () => Promise<void>) => fn()), endSession: jest.fn() };
    service = new ShipmentsService(
      shipmentModel as never, eventModel as never, orderGroupsService as never,
      { startSession: jest.fn().mockResolvedValue(session) } as never,
      { createFromFailedDelivery: jest.fn().mockResolvedValue(undefined) } as never,
      { notify: jest.fn().mockResolvedValue({}) } as never,
      { countParcelsToUnpack: jest.fn().mockResolvedValue(0) } as never,
    );
  });

  it('01/12/2026 — bỏ shop tự giao: "Giao thành công" không bắt ảnh / quét nhãn', async () => {
    shipmentModel.findById.mockResolvedValue(shipment({ carrier_code: 'SAMPLE-EXPRESS' }));
    shipmentModel.findOneAndUpdate.mockResolvedValue(shipment({ status: ShipmentStatus.DELIVERED }));
    await expect(service.markDelivered(shipmentId.toString(), 0, actor)).resolves.toBeDefined();
    expect(firstEvent()).not.toHaveProperty('photo_urls');
  });

  it('có ảnh đính kèm → ghi vào lịch sử vận đơn', async () => {
    shipmentModel.findById.mockResolvedValue(shipment({ carrier_code: 'SAMPLE-EXPRESS' }));
    shipmentModel.findOneAndUpdate.mockResolvedValue(shipment({ status: ShipmentStatus.DELIVERED }));
    await service.markDelivered(shipmentId.toString(), 0, actor, undefined, undefined, [photo]);
    expect(firstEvent().photo_urls).toEqual([photo]);
  });

  it('giao thất bại: không bắt ảnh; có ảnh thì ghi vào sự kiện giao thất bại', async () => {
    shipmentModel.findById.mockResolvedValue(shipment());
    shipmentModel.findOneAndUpdate.mockResolvedValue(shipment({ status: ShipmentStatus.DELIVERY_FAILED }));
    await service.markFailed(shipmentId.toString(), 0, DeliveryFailureReason.CUSTOMER_UNREACHABLE, actor, undefined, undefined, [photo]);
    expect(firstEvent().photo_urls).toEqual([photo]);

    eventModel.create.mockClear();
    await service.markFailed(shipmentId.toString(), 0, DeliveryFailureReason.CUSTOMER_UNREACHABLE, actor);
    expect(firstEvent()).not.toHaveProperty('photo_urls');
  });
});
