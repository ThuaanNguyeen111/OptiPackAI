import { MasterSkusService } from './master-skus.service';
import { MASTER_SKU_ERROR_CODES as E } from './master-skus.errors';
import { MarketplacePlatform } from '../marketplace-integration/enums/platform.enum';

//!=============================================
// 18/12/2026 — "Thay thế SKU" đồng bộ mã mới sang website AURELLE / Chợ Phiên.
// Kho đổi nhãn trong transaction; website đổi mã biến thể cùng transaction; Lazada / Tiki phải sửa tay.
//!=============================================
describe('MasterSkusService — Thay thế SKU đồng bộ website', () => {
  const OLD = 'ATHUN-005-DEN-M';
  const NEW = 'ATHUN-005-TRANG-M';
  const variantId = 'variant-1';

  let skuModel: { create: jest.Mock; findOne: jest.Mock; findOneAndUpdate: jest.Mock; exists: jest.Mock };
  let mappingModel: { find: jest.Mock; updateMany: jest.Mock; updateOne: jest.Mock; findOne: jest.Mock };
  let productMasterModel: { findOne: jest.Mock; find: jest.Mock; exists: jest.Mock; updateOne: jest.Mock };
  let variants: { findOne: jest.Mock; exists: jest.Mock; findById: jest.Mock; updateOne: jest.Mock };
  let carts: { updateMany: jest.Mock };
  let service: MasterSkusService;
  let newSkuTakenOnWebsite = false;

  const skuDoc = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    master_sku: OLD, category_code: 'ATHUN', model_no: 5, color_code: 'DEN', size: 'M', name: 'Áo thun', gender: 'unisex',
    length_cm: null, width_cm: null, height_cm: null, weight_kg: null, is_fragile: false, is_active: true, replaced_by: null, ...over,
  });
  const mapping = (over: Record<string, unknown>): Record<string, unknown> => ({
    _id: 'm-aurelle', platform: MarketplacePlatform.AURELLE, shop_id: '200000000101', seller_sku: OLD, ...over,
  });

  const build = (mappings: Record<string, unknown>[]): void => {
    const lean = <T,>(value: T): { session: () => { lean: () => Promise<T> } } => ({ session: () => ({ lean: () => Promise.resolve(value) }) });
    variants = {
      findOne: jest.fn().mockImplementation((q: { sku: string }) => lean(q.sku === OLD ? { _id: variantId, color: 'Đen', size: 'M' } : null)),
      exists: jest.fn().mockImplementation(() => ({ session: () => Promise.resolve(newSkuTakenOnWebsite ? { _id: 'x' } : null) })),
      findById: jest.fn().mockReturnValue(lean({ color: 'Đen', size: 'M' })),
      updateOne: jest.fn().mockResolvedValue({}),
    };
    carts = { updateMany: jest.fn().mockResolvedValue({}) };
    skuModel = {
      create: jest.fn().mockImplementation((docs: Record<string, unknown>[]) => Promise.resolve(docs)),
      findOne: jest.fn().mockResolvedValue(skuDoc()),
      findOneAndUpdate: jest.fn().mockResolvedValue(skuDoc({ is_active: false, replaced_by: NEW })),
      exists: jest.fn().mockResolvedValue(null),
    };
    mappingModel = {
      find: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(mappings) }) }),
      updateMany: jest.fn().mockResolvedValue({ modifiedCount: mappings.length }),
      updateOne: jest.fn().mockResolvedValue({}),
      findOne: jest.fn().mockResolvedValue(null),
    };
    productMasterModel = {
      findOne: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue({ _id: 'pm' }) }) }),
      find: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) }) }),
      exists: jest.fn().mockReturnValue({ session: jest.fn().mockResolvedValue(null) }),
      updateOne: jest.fn().mockResolvedValue({}),
    };
    const colorModel = { findOne: jest.fn().mockResolvedValue({ code: 'TRANG', name: 'Trắng', is_active: true }) };
    const assignmentModel = {
      find: jest.fn().mockReturnValue({ session: jest.fn().mockResolvedValue([]) }),
      findOne: jest.fn().mockReturnValue({ session: jest.fn().mockResolvedValue(null) }),
      updateOne: jest.fn().mockResolvedValue({}), updateMany: jest.fn().mockResolvedValue({}), aggregate: jest.fn().mockResolvedValue([]),
    };
    const session = { withTransaction: jest.fn(async (fn: () => Promise<void>) => fn()), endSession: jest.fn() };
    const connection = {
      startSession: jest.fn().mockResolvedValue(session),
      // AURELLE dùng tên model gốc (store-collections.ts → storeModel).
      models: { StorefrontProductVariant: variants, StorefrontCartItem: carts },
    };
    service = new MasterSkusService(
      colorModel as never, skuModel as never, mappingModel as never, productMasterModel as never,
      { getActiveLevel2: jest.fn().mockResolvedValue({ code: 'ATHUN', size_scale: ['S', 'M', 'L'] }) } as never,
      connection as never, assignmentModel as never, { create: jest.fn().mockResolvedValue([]) } as never,
    );
  };

  beforeEach(() => {
    newSkuTakenOnWebsite = false;
  });

  it('đổi màu: website AURELLE đổi mã + màu + liên kết + dòng sản phẩm; Lazada phải sửa tay', async () => {
    build([mapping({}), mapping({ _id: 'm-lazada', platform: MarketplacePlatform.LAZADA, shop_id: '201182096267', seller_sku: 'ATD-M-01' })]);

    const r = await service.replace(OLD, { color_code: 'TRANG', reason: 'Đặt nhầm màu' }, 'admin-1');

    expect(r.website.renames).toEqual([expect.objectContaining({ platform: 'aurelle', oldSellerSku: OLD, newSellerSku: NEW })]);
    expect(r.website.manual).toEqual([expect.objectContaining({ platform: 'lazada', sellerSku: 'ATD-M-01' })]);
    expect(variants.updateOne).toHaveBeenCalledWith(
      { _id: variantId },
      { $set: { sku: NEW, color: 'Trắng', size: 'M', variant_name: 'Trắng / M', sku_color_code: 'TRANG' } },
      expect.anything(),
    );
    expect(carts.updateMany).toHaveBeenCalledWith({ variant_id: variantId }, { $set: { sku: NEW } }, expect.anything());
    // Liên kết của website theo mã mới (để đẩy tồn tìm đúng biến thể); liên kết Lazada giữ mã sàn.
    expect(mappingModel.updateOne).toHaveBeenCalledTimes(1);
    expect(mappingModel.updateOne).toHaveBeenCalledWith({ _id: 'm-aurelle' }, { $set: { seller_sku: NEW, seller_sku_normalized: NEW } }, expect.anything());
    // Dòng sản phẩm AURELLE đổi tên tại chỗ → giữ hồ sơ đo / đóng gói.
    expect(productMasterModel.updateOne).toHaveBeenCalledWith(
      { platform: 'aurelle', shop_id: '200000000101', seller_sku: OLD },
      { $set: { seller_sku: NEW } },
      expect.anything(),
    );
  });

  it('mã mới đã có trên website → 409, KHÔNG đổi gì ở kho lẫn website', async () => {
    build([mapping({})]);
    newSkuTakenOnWebsite = true;

    await expect(service.replace(OLD, { color_code: 'TRANG', reason: 'Đặt nhầm màu' }, 'admin-1'))
      .rejects.toMatchObject({ errorCode: E.REPLACE_WEBSITE_CONFLICT });
    expect(skuModel.create).not.toHaveBeenCalled();
    expect(variants.updateOne).not.toHaveBeenCalled();
    expect(mappingModel.updateMany).not.toHaveBeenCalled();
  });

  it('đổi danh mục hoặc số mẫu → không tự đổi website, báo sửa tay', async () => {
    build([mapping({})]);

    const r = await service.replace(OLD, { model_no: 6, reason: 'Sai số mẫu' }, 'admin-1');

    expect(r.website.renames).toHaveLength(0);
    expect(r.website.manual).toEqual([expect.objectContaining({ platform: 'aurelle', reason: expect.stringContaining('danh mục hoặc số mẫu') as string })]);
    expect(variants.updateOne).not.toHaveBeenCalled();
    expect(mappingModel.updateOne).not.toHaveBeenCalled();
  });

  it('mã trên website không trùng SKU nội bộ cũ (biến thể không theo quy tắc) → báo sửa tay', async () => {
    build([mapping({ seller_sku: 'SF-LEGACY-1' })]);

    const r = await service.replace(OLD, { color_code: 'TRANG', reason: 'Đặt nhầm màu' }, 'admin-1');

    expect(r.website.renames).toHaveLength(0);
    expect(r.website.manual[0]?.reason).toContain('không theo quy tắc');
    expect(variants.updateOne).not.toHaveBeenCalled();
  });

  it('dòng sản phẩm sàn mã mới đã có → ngừng dùng dòng cũ thay vì đổi tên', async () => {
    build([mapping({})]);
    productMasterModel.exists.mockReturnValue({ session: jest.fn().mockResolvedValue({ _id: 'dup' }) });

    await service.replace(OLD, { color_code: 'TRANG', reason: 'Đặt nhầm màu' }, 'admin-1');

    expect(productMasterModel.updateOne).toHaveBeenCalledWith(
      { platform: 'aurelle', shop_id: '200000000101', seller_sku: OLD },
      { $set: { retired: true, retired_at: expect.any(Date) as Date } },
      expect.anything(),
    );
  });

  it('xem trước: nêu website tự đổi gì và sàn nào sửa tay, KHÔNG ghi gì', async () => {
    build([mapping({}), mapping({ _id: 'm-tiki', platform: MarketplacePlatform.TIKI, shop_id: '365980', seller_sku: OLD })]);

    const r = await service.previewReplace(OLD, { color_code: 'TRANG', reason: 'Đặt nhầm màu' });

    expect(r.newMasterSku).toBe(NEW);
    expect(r.mappingCount).toBe(2);
    expect(r.website.renames).toHaveLength(1);
    expect(r.website.manual).toEqual([expect.objectContaining({ platform: 'tiki' })]);
    expect(skuModel.create).not.toHaveBeenCalled();
    expect(variants.updateOne).not.toHaveBeenCalled();
  });

  it('xem trước: SKU nội bộ mới đã tồn tại → có chặn', async () => {
    build([mapping({})]);
    skuModel.exists.mockResolvedValue({ _id: 'exists' });

    const r = await service.previewReplace(OLD, { color_code: 'TRANG', reason: 'Đặt nhầm màu' });

    expect(r.skuExists).toBe(true);
    expect(r.website.blockers[0]).toContain(NEW);
  });
});
