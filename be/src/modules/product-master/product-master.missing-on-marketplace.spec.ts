import { Types } from 'mongoose';
import { ProductMasterService } from './product-master.service';
import { MarketplacePlatform } from '../marketplace-integration/enums/platform.enum';

// 21/12/2026 — Lazada / Tiki xoá hẳn sản phẩm thì GetProducts không trả nữa,
// nên SKU cũ vẫn hiện ở "Nối SKU". Lần quét TOÀN BỘ ẩn SKU sàn không còn trả.
describe('ProductMasterService — ẩn SKU sàn không còn trên sàn', () => {
  const shopMongoId = new Types.ObjectId();
  let model: { find: jest.Mock; bulkWrite: jest.Mock; countDocuments: jest.Mock; updateMany: jest.Mock };
  let adapter: { listProductsPage: jest.Mock };
  let service: ProductMasterService;
  const lean = (rows: unknown[]): { select: jest.Mock } => ({
    select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(rows) }),
  });

  beforeEach(() => {
    model = {
      find: jest.fn().mockReturnValue(lean([])),
      bulkWrite: jest.fn().mockResolvedValue({ upsertedCount: 0, modifiedCount: 1 }),
      countDocuments: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ modifiedCount: 2 }),
    };
    adapter = { listProductsPage: jest.fn() };
    service = new ProductMasterService(
      model as never,
      {} as never,
      {} as never,
      {
        getConnectedShop: jest.fn().mockResolvedValue({ _id: shopMongoId, shop_id: 's', last_product_synced_at: null }),
        getValidAccessToken: jest.fn().mockResolvedValue('T'),
        markShopProductsSynced: jest.fn().mockResolvedValue(undefined),
      } as never,
      { [MarketplacePlatform.TIKI]: adapter } as never,
    );
  });

  it('quét toàn bộ: ẩn SKU không được chạm tới, bằng marketplace_status inactive', async () => {
    adapter.listProductsPage.mockResolvedValue({
      products: [{ item_id: '1', skus: [{ SellerSku: 'CON-LAI', Status: 'active' }] }],
      total: 1,
      hasMore: false,
    });
    model.countDocuments.mockResolvedValueOnce(2).mockResolvedValueOnce(10);

    const res = await service.syncCatalogForShop(MarketplacePlatform.TIKI, 's');

    expect(res.hiddenMissing).toBe(2);
    const [filter, update] = model.updateMany.mock.calls[0] as [Record<string, unknown>, { $set: Record<string, unknown> }];
    expect(filter).toMatchObject({ platform: MarketplacePlatform.TIKI, shop_id: 's', marketplace_status: { $ne: 'inactive' } });
    expect(update.$set.marketplace_status).toBe('inactive');
    expect(update.$set.missing_on_marketplace_at).toBeInstanceOf(Date);
  });

  it('sàn trả 0 sản phẩm: không ẩn gì', async () => {
    adapter.listProductsPage.mockResolvedValue({ products: [], total: 0, hasMore: false });
    const res = await service.syncCatalogForShop(MarketplacePlatform.TIKI, 's');
    expect(res.hiddenMissing).toBe(0);
    expect(model.updateMany).not.toHaveBeenCalled();
  });

  it('sắp ẩn quá nhiều (> 20 và > một nửa): không ẩn', async () => {
    adapter.listProductsPage.mockResolvedValue({
      products: [{ item_id: '1', skus: [{ SellerSku: 'A', Status: 'active' }] }],
      total: 1,
      hasMore: false,
    });
    model.countDocuments.mockResolvedValueOnce(30).mockResolvedValueOnce(40);
    const res = await service.syncCatalogForShop(MarketplacePlatform.TIKI, 's');
    expect(res.hiddenMissing).toBe(0);
    expect(model.updateMany).not.toHaveBeenCalled();
  });

  it('đồng bộ tăng dần: không ẩn (không biết SKU nào đã mất)', async () => {
    service = new ProductMasterService(
      model as never,
      {} as never,
      {} as never,
      {
        getConnectedShop: jest.fn().mockResolvedValue({ _id: shopMongoId, shop_id: 's', last_product_synced_at: new Date() }),
        getValidAccessToken: jest.fn().mockResolvedValue('T'),
        markShopProductsSynced: jest.fn().mockResolvedValue(undefined),
      } as never,
      { [MarketplacePlatform.TIKI]: adapter } as never,
    );
    adapter.listProductsPage.mockResolvedValue({ products: [{ item_id: '1', skus: [{ SellerSku: 'A' }] }], total: 1, hasMore: false });
    await service.syncCatalogForShop(MarketplacePlatform.TIKI, 's');
    expect(model.updateMany).not.toHaveBeenCalled();
  });

  it('Tiki còn trang dù trang trả ít hơn 50 sản phẩm: đi tiếp theo hasMore', async () => {
    adapter.listProductsPage
      .mockResolvedValueOnce({ products: [{ item_id: '1', skus: [{ SellerSku: 'A' }] }], total: 2, hasMore: true })
      .mockResolvedValueOnce({ products: [{ item_id: '2', skus: [{ SellerSku: 'B' }] }], total: 2, hasMore: false });
    model.countDocuments.mockResolvedValue(0);
    await service.syncCatalogForShop(MarketplacePlatform.TIKI, 's');
    expect(adapter.listProductsPage).toHaveBeenCalledTimes(2);
  });

  it('chạy thử: liệt kê SKU OptiPack còn hiện mà sàn không trả, không ghi gì', async () => {
    adapter.listProductsPage.mockResolvedValue({
      products: [{ item_id: '1', skus: [{ SellerSku: 'CON-LAI' }] }],
      total: 1,
      hasMore: false,
    });
    model.find.mockReturnValue(
      lean([
        { _id: new Types.ObjectId(), seller_sku: 'CON-LAI', last_synced_at: new Date() },
        { _id: new Types.ObjectId(), seller_sku: 'DA-XOA', last_synced_at: new Date() },
      ]),
    );
    const res = await service.previewMissingOnMarketplace(MarketplacePlatform.TIKI, 's');
    expect(res.missing.map((m) => m.seller_sku)).toEqual(['DA-XOA']);
    expect(model.updateMany).not.toHaveBeenCalled();
    expect(model.bulkWrite).not.toHaveBeenCalled();
  });
});
