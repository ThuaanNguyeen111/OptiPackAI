import { Types } from 'mongoose';
import { toShipmentResponse } from './shipments.controller';
import type { ShipmentDocument } from './schemas/shipment.schema';

//!=============================================
// 21/12/2026 — Kiện gộp AURELLE + Chợ Phiên: response vận đơn phải trả ĐỦ mọi đơn có hàng trong kiện.
// Trước đây chỉ có `orderId` (đơn chủ), nên web nghĩ đơn kia đi vận đơn riêng.
//!=============================================
describe('toShipmentResponse — carrierParcels[].orderIds', () => {
  const chophien = new Types.ObjectId();
  const aurelle = new Types.ObjectId();

  const docWith = (parcel: Record<string, unknown>): ShipmentDocument =>
    ({
      _id: new Types.ObjectId(),
      order_group_id: new Types.ObjectId(),
      shipment_code: 'SHP-261221-9A730F',
      carrier_parcels: [{ parcel_no: 1, client_order_code: 'SHP-261221-9A730F-1', ...parcel }],
    }) as unknown as ShipmentDocument;

  it('kiện gộp: trả cả đơn chủ lẫn đơn kia', () => {
    const response = toShipmentResponse(docWith({ order_id: chophien, order_ids: [chophien, aurelle] }));
    expect(response.carrierParcels[0]?.orderId).toBe(chophien.toString());
    expect(response.carrierParcels[0]?.orderIds).toEqual([chophien.toString(), aurelle.toString()]);
  });

  it('vận đơn cũ chưa có order_ids: chỉ đơn chủ', () => {
    const response = toShipmentResponse(docWith({ order_id: chophien, order_ids: [] }));
    expect(response.carrierParcels[0]?.orderIds).toEqual([chophien.toString()]);
  });
});
