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

//!=============================================
// 21/12/2026 — Hàng đợi Giao hàng hiện sàn của từng vận đơn (nhóm gộp đa sàn có từ 2 sàn).
//!=============================================
describe('toShipmentResponse — platforms', () => {
  const doc = {
    _id: new Types.ObjectId(),
    order_group_id: new Types.ObjectId(),
    shipment_code: 'SHP-261221-9A730F',
    carrier_parcels: [],
  } as unknown as ShipmentDocument;

  it('trả các sàn của nhóm lấy từ người nhận', () => {
    const response = toShipmentResponse(doc, {
      name: 'An',
      phone: null,
      address: null,
      codAmountVnd: 0,
      platforms: ['aurelle', 'chophien'],
    });
    expect(response.platforms).toEqual(['aurelle', 'chophien']);
  });

  it('không có thông tin người nhận thì để trống', () => {
    expect(toShipmentResponse(doc).platforms).toEqual([]);
  });
});
