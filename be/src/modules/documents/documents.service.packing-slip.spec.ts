import { Types } from 'mongoose';
import { DocumentsService } from './documents.service';
import * as renderers from './pdf/document-renderers';

//!=============================================
// AOFP-474 — phiếu đơn hàng in theo kiện (bước cuối trước khi niêm phong): mỗi đơn có hàng
// trong kiện 1 tờ, ghi đúng sàn của đơn (kiện gộp AURELLE + Chợ Phiên).
//!=============================================
describe('DocumentsService.buildPackingSlip — theo kiện', () => {
  const groupId = new Types.ObjectId();
  const recipient = { full_name: 'Lan', phone: '0901000001', address_line1: '12 Lê Lợi', ward: null, district: null, city: 'Hồ Chí Minh' };
  const item = { sku: 'TEE-M', name: 'Áo thun', variation: 'M', quantity: 1, status: 'pending' };
  const orderA = { _id: new Types.ObjectId(), platform: 'aurelle', platform_order_id: 'A-1', recipient, items: [item] };
  const orderB = { _id: new Types.ObjectId(), platform: 'chophien', platform_order_id: 'B-1', recipient, items: [item] };
  const a = orderA._id.toString();
  const b = orderB._id.toString();

  function setup(): { service: DocumentsService; render: jest.SpiedFunction<typeof renderers.renderPackingSlip> } {
    const render = jest.spyOn(renderers, 'renderPackingSlip').mockResolvedValue(Buffer.from('pdf'));
    const service = new DocumentsService(
      { find: jest.fn(() => ({ sort: jest.fn().mockResolvedValue([orderA, orderB]) })) } as never,
      {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never,
      { findOrderGroupById: jest.fn().mockResolvedValue({ _id: groupId, shop_name_snapshot: '200000000201', group_code: 'G-1' }) } as never,
      {} as never,
    );
    // Kiện 1 gộp A + B, kiện 2 chỉ có hàng của A.
    const view = (parcelNo: number, orderIds: string[]): Record<string, unknown> => ({ parcelNo, orderId: orderIds[0], orderIds, boxCode: 'CTN-001', boxName: null, estimatedWeightG: 500 });
    jest.spyOn(service as unknown as { parcelsByOrder: () => Promise<unknown> }, 'parcelsByOrder').mockResolvedValue(new Map([
      [a, [view(1, [a, b]), view(2, [a])]],
      [b, [view(1, [a, b])]],
    ]));
    return { service, render };
  }

  afterEach(() => jest.restoreAllMocks());

  it('kiện gộp: 2 tờ, mỗi tờ đúng sàn; kiện chỉ của A: 1 tờ', async () => {
    const { service, render } = setup();
    await service.buildPackingSlip(groupId.toString(), 1);
    expect(render.mock.calls[0]?.[0].orders.map((o) => `${o.platformName} · ${o.platformOrderId}`)).toEqual([
      'AURELLE · A-1',
      'Chợ Phiên · B-1',
    ]);
    await service.buildPackingSlip(groupId.toString(), 2);
    expect(render.mock.calls[1]?.[0].orders.map((o) => o.platformOrderId)).toEqual(['A-1']);
    // Đầu phiếu ghi tên sàn của các đơn trong tờ, không in mã số shop.
    expect(render.mock.calls[0]?.[0].shopName).toBe('AURELLE + Chợ Phiên');
    expect(render.mock.calls[1]?.[0].shopName).toBe('AURELLE');
  });

  it('không truyền kiện: mọi đơn của nhóm; kiện không có → DOC_PARCEL_NOT_FOUND', async () => {
    const { service, render } = setup();
    await service.buildPackingSlip(groupId.toString());
    expect(render.mock.calls[0]?.[0].orders).toHaveLength(2);
    await expect(service.buildPackingSlip(groupId.toString(), 9)).rejects.toMatchObject({ errorCode: 'DOC_PARCEL_NOT_FOUND' });
  });
});
