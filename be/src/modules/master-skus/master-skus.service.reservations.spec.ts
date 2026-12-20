import { Types } from 'mongoose';
import { MasterSkusService, pickSuccessorMapping } from './master-skus.service';
import { MarketplacePlatform } from '../marketplace-integration/enums/platform.enum';

//!=============================================
// 21/10/2026 — mục 5: nối / bỏ nối / thay SKU nội bộ chuyển luôn giữ chỗ (K5) sang khóa
// tồn mới trong cùng transaction. Trước đây giữ chỗ nằm lại ở khóa cũ → giữ 2 lần.
//!=============================================
describe('MasterSkusService — giữ chỗ đi theo khóa tồn', () => {
  const group = new Types.ObjectId();
  const wh = new Types.ObjectId();
  let reservationModel: { find: jest.Mock; findOne: jest.Mock; updateOne: jest.Mock; deleteOne: jest.Mock };
  let totalModel: { updateOne: jest.Mock };
  let mappingModel: { find: jest.Mock; findOne: jest.Mock; findById: jest.Mock; create: jest.Mock; updateMany: jest.Mock; countDocuments: jest.Mock; deleteOne: jest.Mock };
  let assignmentModel: { find: jest.Mock; aggregate: jest.Mock; updateMany: jest.Mock };
  let orderModel: { find: jest.Mock };
  let service: MasterSkusService;

  const resRow = (over: Record<string, unknown> = {}) => ({
    _id: 'r1', order_group_id: group, stock_key: 'S:lazada|s1|ATD-M-01', warehouse_id: wh, status: 'active',
    quantity_reserved: 2, quantity_needed: 2, quantity_picked: 0, seller_sku: 'atd-m-01', ...over,
  });

  beforeEach(() => {
    reservationModel = {
      find: jest.fn().mockReturnValue({ session: jest.fn().mockResolvedValue([resRow()]) }),
      findOne: jest.fn().mockReturnValue({ session: jest.fn().mockResolvedValue(null) }),
      updateOne: jest.fn().mockResolvedValue({}),
      deleteOne: jest.fn().mockResolvedValue({}),
    };
    totalModel = { updateOne: jest.fn().mockResolvedValue({}) };
    mappingModel = {
      find: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) }),
      findOne: jest.fn().mockResolvedValue(null),
      findById: jest.fn(),
      create: jest.fn().mockResolvedValue([{}]),
      updateMany: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
      countDocuments: jest.fn().mockReturnValue({ session: jest.fn().mockResolvedValue(0) }),
      deleteOne: jest.fn().mockResolvedValue({}),
    };
    const skuModel = {
      findOne: jest.fn().mockResolvedValue({ master_sku: 'ATHUN-005-DEN-M', is_active: true }),
    };
    const productMasterModel = { findOne: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue({ _id: 'pm' }) }) }) };
    assignmentModel = {
      find: jest.fn().mockReturnValue({ session: jest.fn().mockResolvedValue([]) }),
      aggregate: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({}),
    };
    orderModel = { find: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) }) }) };
    const session = { withTransaction: jest.fn(async (fn: () => Promise<void>) => fn()), endSession: jest.fn() };
    service = new MasterSkusService(
      {} as never, skuModel as never, mappingModel as never, productMasterModel as never, {} as never,
      { startSession: jest.fn().mockResolvedValue(session) } as never, assignmentModel as never, {} as never,
      undefined, reservationModel as never, totalModel as never, orderModel as never,
    );
  });

  it('nối SKU sàn → giữ chỗ khóa "S:..." chuyển sang "M:<SKU nội bộ>"', async () => {
    await service.createMapping('ATHUN-005-DEN-M', { platform: MarketplacePlatform.LAZADA, shop_id: 's1', seller_sku: 'ATD-M-01' }, 'admin');
    expect(reservationModel.find).toHaveBeenCalledWith({ stock_key: 'S:lazada|s1|ATD-M-01' });
    expect(reservationModel.updateOne).toHaveBeenCalledWith(
      { _id: 'r1' },
      { $set: { stock_key: 'M:ATHUN-005-DEN-M', master_sku: 'ATHUN-005-DEN-M' } },
      expect.anything(),
    );
    expect(totalModel.updateOne).toHaveBeenCalledWith({ _id: `${wh.toString()}|M:ATHUN-005-DEN-M` }, expect.objectContaining({ $inc: { reserved: 2 } }), expect.anything());
  });

  it('bỏ liên kết CUỐI CÙNG → chỉ giữ chỗ của đúng SKU sàn đó quay về khóa SKU sàn', async () => {
    const id = new Types.ObjectId();
    mappingModel.findById.mockResolvedValue({ _id: id, platform: MarketplacePlatform.LAZADA, shop_id: 's1', seller_sku: 'ATD-M-01', seller_sku_normalized: 'ATD-M-01', master_sku: 'ATHUN-005-DEN-M' });
    reservationModel.find.mockReturnValue({
      session: jest.fn().mockResolvedValue([
        resRow({ stock_key: 'M:ATHUN-005-DEN-M' }),
        resRow({ _id: 'r2', stock_key: 'M:ATHUN-005-DEN-M', seller_sku: 'KHAC-01' }),
      ]),
    });
    await service.deleteMapping(id.toString());
    expect(reservationModel.find).toHaveBeenCalledWith({ stock_key: 'M:ATHUN-005-DEN-M', platform: MarketplacePlatform.LAZADA, shop_id: 's1' });
    expect(reservationModel.updateOne).toHaveBeenCalledTimes(1);
    expect(reservationModel.updateOne).toHaveBeenCalledWith({ _id: 'r1' }, { $set: { stock_key: 'S:lazada|s1|ATD-M-01', master_sku: null } }, expect.anything());
  });

  describe('bỏ nối khi SKU nội bộ còn liên kết khác (20/12/2026)', () => {
    const id = new Types.ObjectId();
    const removed = { _id: id, platform: MarketplacePlatform.AURELLE, shop_id: '2001', seller_sku: 'SHORT-012-XANHDUONG-L', seller_sku_normalized: 'SHORT-012-XANHDUONG-L', master_sku: 'SHORT-017-XANHDUONG-L' };
    const remaining = { _id: new Types.ObjectId(), platform: MarketplacePlatform.AURELLE, shop_id: '2001', seller_sku: 'SHORT-017-XANHDUONG-L', seller_sku_normalized: 'SHORT-017-XANHDUONG-L', master_sku: 'SHORT-017-XANHDUONG-L', created_at: new Date('2026-12-19') };

    beforeEach(() => {
      mappingModel.findById.mockResolvedValue(removed);
      mappingModel.find.mockReturnValue({ lean: jest.fn().mockResolvedValue([remaining]) });
      mappingModel.countDocuments.mockReturnValue({ session: jest.fn().mockResolvedValue(1) });
      reservationModel.find.mockReturnValue({ lean: jest.fn().mockResolvedValue([]) });
    });

    it('còn hàng 500 cái nhưng vẫn còn liên kết khác → cho bỏ, dòng tồn đổi sang mã sàn của liên kết còn lại', async () => {
      assignmentModel.aggregate.mockResolvedValue([{ total: 500 }]);
      await service.deleteMapping(id.toString());

      expect(mappingModel.deleteOne).toHaveBeenCalledWith({ _id: id }, expect.anything());
      expect(assignmentModel.updateMany).toHaveBeenCalledWith(
        { master_sku: 'SHORT-017-XANHDUONG-L', platform: MarketplacePlatform.AURELLE, shop_id: '2001', seller_sku_normalized: 'SHORT-012-XANHDUONG-L' },
        { $set: { platform: MarketplacePlatform.AURELLE, shop_id: '2001', seller_sku: 'SHORT-017-XANHDUONG-L', seller_sku_normalized: 'SHORT-017-XANHDUONG-L' } },
        expect.anything(),
      );
      // Không gỡ nhãn SKU nội bộ khỏi dòng tồn: tồn vẫn gộp chung dưới SKU nội bộ.
      expect(assignmentModel.updateMany).not.toHaveBeenCalledWith({ master_sku: 'SHORT-017-XANHDUONG-L' }, { $set: { master_sku: null } }, expect.anything());
      expect(reservationModel.updateOne).not.toHaveBeenCalled();
    });

    it('SKU sàn còn đơn chưa xử lý xong đang giữ hàng → 409 MAP_HAS_PENDING_ORDERS, kèm mã đơn', async () => {
      const groupId = new Types.ObjectId();
      reservationModel.find.mockReturnValue({
        lean: jest.fn().mockResolvedValue([{ order_group_id: groupId, status: 'active', quantity_needed: 2, quantity_picked: 0 }]),
      });
      orderModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([
            { platform_order_id: '720000052', items: [{ sku: 'short-012-xanhduong-l' }] },
            { platform_order_id: '720000053', items: [{ sku: 'KHAC-01' }] },
          ]),
        }),
      });
      await expect(service.deleteMapping(id.toString())).rejects.toMatchObject({
        errorCode: 'MAP_HAS_PENDING_ORDERS',
        message: expect.stringContaining('720000052') as unknown,
      });
      expect(mappingModel.deleteOne).not.toHaveBeenCalled();
    });

    it('đơn đã lấy xong hết (đã quét đủ) thì không chặn', async () => {
      reservationModel.find.mockReturnValue({
        lean: jest.fn().mockResolvedValue([{ order_group_id: new Types.ObjectId(), status: 'active', quantity_needed: 2, quantity_picked: 2 }]),
      });
      await service.deleteMapping(id.toString());
      expect(mappingModel.deleteOne).toHaveBeenCalled();
      expect(orderModel.find).not.toHaveBeenCalled();
    });
  });

  describe('pickSuccessorMapping', () => {
    const m = (platform: string, shop: string, day: number) => ({ platform, shop_id: shop, created_at: new Date(2026, 11, day) });
    it('ưu tiên cùng sàn + cùng shop, rồi liên kết tạo gần nhất', () => {
      const removed = { platform: 'aurelle', shop_id: '1' };
      expect(pickSuccessorMapping(removed, [m('lazada', '9', 20), m('aurelle', '1', 5), m('aurelle', '1', 10)])).toMatchObject({ platform: 'aurelle', shop_id: '1', created_at: new Date(2026, 11, 10) });
      expect(pickSuccessorMapping(removed, [m('lazada', '9', 5), m('tiki', '2', 20)])).toMatchObject({ platform: 'tiki' });
      expect(pickSuccessorMapping(removed, [])).toBeNull();
    });
  });
});
