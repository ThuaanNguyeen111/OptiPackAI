import { Types } from 'mongoose';
import { ReceiptSkuMatchService } from './receipt-sku-match.service';

const q = (rows: unknown[]): { select: () => { lean: () => Promise<unknown[]> } } => ({ select: () => ({ lean: () => Promise.resolve(rows) }) });

describe('ReceiptSkuMatchService.matchLines', () => {
  const wh = new Types.ObjectId();
  const bin = new Types.ObjectId();
  const assignment = new Types.ObjectId();

  function make(opts: { failMasters?: boolean } = {}): { service: ReceiptSkuMatchService; assignmentFind: jest.Mock } {
    const masters = [{ master_sku: 'ATHUN-021-TRANG-M', name: 'Áo thun basic', color_code: 'TRANG', size: 'M' }];
    const assignmentFind = jest.fn(() => q([{ _id: assignment, bin_location_id: bin, quantity_on_hand: 4, master_sku: 'ATHUN-021-TRANG-M' }]));
    const service = new ReceiptSkuMatchService(
      { find: jest.fn(() => (opts.failMasters ? { select: () => ({ lean: () => Promise.reject(new Error('db down')) }) } : q(masters))) } as never,
      { find: jest.fn(() => q([{ code: 'TRANG', name: 'Trắng' }])) } as never,
      { find: jest.fn(() => q([{ platform: 'lazada', shop_id: 's1', seller_sku: 'lz-quan-1', product_name: 'Quần short kaki be' }])) } as never,
      { find: jest.fn(() => q([])) } as never,
      { find: assignmentFind } as never,
      { find: jest.fn(() => q([{ _id: bin, bin_code: 'KA-D1-T01-T01-1' }])) } as never,
    );
    return { service, assignmentFind };
  }

  it('dò tên (có màu từ danh mục màu) → SKU nội bộ kèm ô ở kho; SKU sàn chưa nối; dòng không khớp → null', async () => {
    const { service, assignmentFind } = make();
    const out = await service.matchLines(
      [
        { text: 'Áo thun basic trắng M', code: null },
        { text: 'Quần short kaki be', code: null },
        { text: 'Nón lưỡi trai', code: null },
      ],
      wh.toString(),
    );
    expect(out[0]).toMatchObject({ kind: 'master', masterSku: 'ATHUN-021-TRANG-M', matchedBy: 'name', bins: [{ binCode: 'KA-D1-T01-T01-1', quantityOnHand: 4, assignmentId: assignment.toString() }] });
    expect(out[1]).toMatchObject({ kind: 'seller', sellerSku: 'lz-quan-1', masterSku: null, platform: 'lazada' });
    expect(out[2]).toBeNull();
    const filter = (assignmentFind.mock.calls[0] as unknown[])[0] as { warehouse_id: Types.ObjectId; $or: unknown[] };
    expect(filter.warehouse_id.toString()).toBe(wh.toString());
    expect(filter.$or).toEqual([{ master_sku: { $in: ['ATHUN-021-TRANG-M'] } }, { platform: 'lazada', shop_id: 's1', seller_sku_normalized: 'LZ-QUAN-1', master_sku: null }]);
  });

  it('không gửi kho → không tra ô; lỗi DB → mọi dòng null (không làm hỏng lần đọc phiếu)', async () => {
    const { service, assignmentFind } = make();
    const [hit] = await service.matchLines([{ text: 'Áo thun basic trắng M', code: null }]);
    expect(hit?.bins).toEqual([]);
    expect(assignmentFind).not.toHaveBeenCalled();
    expect(await make({ failMasters: true }).service.matchLines([{ text: 'Áo', code: null }], wh.toString())).toEqual([null]);
  });
});
