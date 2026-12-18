import { Types } from 'mongoose';
import { ShipmentsService } from './shipments.service';
import { SHIPMENT_ERROR_CODES } from './shipments.errors';
import { GroupFulfillmentStatus } from '../order-groups/enums/group-fulfillment-status.enum';
import { UserRole } from '../../common/enums/user-role.enum';

//!=============================================
// 01/12/2026 — bỏ shop tự giao: nhóm hỏa tốc AURELLE (hẹn 3 giờ) chỉ giao qua Ahamove, không gộp
// chuyến; Ahamove không nhận nhóm thường; mọi vận đơn phải chọn hãng (19/12/2026: cả đơn Tiki).
// (Trước 01/12: hỏa tốc shop tự giao, bắt chọn shipper — 29/10/2026.)
//!=============================================
describe('ShipmentsService — hỏa tốc qua Ahamove, không còn tự giao', () => {
  const groupId = new Types.ObjectId();
  const actor = { userId: 'coord-2', role: UserRole.SHIPPING_COORDINATOR };
  const expressGroup = { _id: groupId, requires_express_carrier: true, fulfillment_status: GroupFulfillmentStatus.PACKED, __v: 3 };
  const normalGroup = { _id: groupId, requires_express_carrier: false, fulfillment_status: GroupFulfillmentStatus.PACKED, __v: 1 };

  function build(group: Record<string, unknown> = expressGroup) {
    const shipmentModel = { findById: jest.fn(), exists: jest.fn().mockResolvedValue(null) };
    const orderGroupsService = { findOrderGroupById: jest.fn().mockResolvedValue(group) };
    const shippingService = {
      countParcelsToUnpack: jest.fn().mockResolvedValue(0),
      expressCarrierChoice: jest.fn().mockResolvedValue({ carrierCode: 'AHAMOVE', serviceCode: 'BIKE' }),
      // Dừng sau bước chọn hãng — đủ để kiểm hãng nào được báo giá.
      quoteChosenService: jest.fn().mockRejectedValue(new Error('stop-after-quote')),
    };
    const service = new ShipmentsService(
      shipmentModel as never, {} as never, orderGroupsService as never, {} as never, {} as never, {} as never,
      shippingService as never,
    );
    return { service, shipmentModel, shippingService };
  }

  const codeOf = async (p: Promise<unknown>): Promise<string | undefined> =>
    p.then(() => undefined, (e: unknown) => (e as { getResponse?: () => { error_code?: string } }).getResponse?.().error_code);

  it('nhóm hỏa tốc chọn GHN → EXPRESS_CARRIER_REQUIRED', async () => {
    const { service } = build();
    expect(await codeOf(service.startDelivery(String(groupId), actor, undefined, 3, { carrierCode: 'GHN', serviceCode: 'LIGHT' })))
      .toBe(SHIPMENT_ERROR_CODES.EXPRESS_CARRIER_REQUIRED);
  });

  it('nhóm hỏa tốc không chọn hãng → tự chọn Ahamove rồi báo giá Ahamove', async () => {
    const { service, shippingService } = build();
    await expect(service.startDelivery(String(groupId), actor, undefined, 3)).rejects.toThrow('stop-after-quote');
    expect(shippingService.expressCarrierChoice).toHaveBeenCalled();
    expect(shippingService.quoteChosenService).toHaveBeenCalledWith(String(groupId), 'AHAMOVE', 'BIKE', undefined);
  });

  it('nhóm thường chọn Ahamove → AHAMOVE_EXPRESS_ONLY (cả tạo lẻ lẫn gộp chuyến)', async () => {
    const { service } = build(normalGroup);
    const aha = { carrierCode: 'AHAMOVE', serviceCode: 'BIKE' };
    expect(await codeOf(service.startDelivery(String(groupId), actor, undefined, 1, aha))).toBe(SHIPMENT_ERROR_CODES.AHAMOVE_EXPRESS_ONLY);
    expect(await codeOf(service.createBatch([String(groupId)], aha, undefined, actor))).toBe(SHIPMENT_ERROR_CODES.AHAMOVE_EXPRESS_ONLY);
  });

  it('nhóm thường không chọn hãng (shop tự giao cũ) → 400 CARRIER_REQUIRED, không tạo vận đơn', async () => {
    const { service, shipmentModel } = build(normalGroup);
    expect(await codeOf(service.startDelivery(String(groupId), actor, undefined, 1))).toBe(SHIPMENT_ERROR_CODES.CARRIER_REQUIRED);
    expect(shipmentModel.exists).not.toHaveBeenCalled();
  });

  it('gộp nhóm hỏa tốc vào chuyến chung → EXPRESS_CARRIER_REQUIRED', async () => {
    const { service } = build();
    expect(await codeOf(service.createBatch([String(groupId)], { carrierCode: 'GHN', serviceCode: 'LIGHT' }, undefined, actor)))
      .toBe(SHIPMENT_ERROR_CODES.EXPRESS_CARRIER_REQUIRED);
  });

  it('đơn Tiki chọn GHN → đi tiếp tới báo giá như đơn thường (19/12/2026, bỏ shipper Tiki tới lấy)', async () => {
    const { service, shippingService } = build({ ...normalGroup, platform: 'tiki' });
    await expect(service.startDelivery(String(groupId), actor, undefined, 1, { carrierCode: 'GHN', serviceCode: 'LIGHT' })).rejects.toThrow('stop-after-quote');
    expect(shippingService.quoteChosenService).toHaveBeenCalledWith(String(groupId), 'GHN', 'LIGHT', undefined);
  });

  it('đơn Tiki không chọn hãng → 400 CARRIER_REQUIRED như đơn thường', async () => {
    const { service, shipmentModel } = build({ ...normalGroup, platform: 'tiki' });
    expect(await codeOf(service.startDelivery(String(groupId), actor, undefined, 1))).toBe(SHIPMENT_ERROR_CODES.CARRIER_REQUIRED);
    expect(shipmentModel.exists).not.toHaveBeenCalled();
  });

  it('đơn Tiki gộp chuyến → không còn bị chặn MARKETPLACE_PICKUP', async () => {
    const { service } = build({ ...normalGroup, platform: 'tiki' });
    expect(await codeOf(service.createBatch([String(groupId)], { carrierCode: 'GHN', serviceCode: 'LIGHT' }, undefined, actor)))
      .not.toBe(SHIPMENT_ERROR_CODES.MARKETPLACE_PICKUP);
  });
});
