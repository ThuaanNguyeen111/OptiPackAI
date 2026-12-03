import { Types } from 'mongoose';
import { PackagingMaterialsService } from './packaging-materials.service';

/** 27/11/2026 — gắn mô hình 3D cho vật tư. */
describe('PackagingMaterialsService — mô hình 3D của vật tư', () => {
  const modelId = new Types.ObjectId();
  const material = { code: 'CTN-003', kind: 'box', material_type: null, model_id: modelId };
  const materialModel = {
    findOne: jest.fn().mockResolvedValue(material),
    findOneAndUpdate: jest.fn().mockResolvedValue(material),
    find: jest.fn(() => ({ lean: jest.fn().mockResolvedValue([material]) })),
  };
  const productModel = {
    exists: jest.fn(),
    find: jest.fn(() => ({
      lean: jest.fn().mockResolvedValue([
        { _id: modelId, name: 'Thùng nâu', version: 2, source: 'upload', kind: 'rigid', file: { url: 'https://x/box.glb' }, primitive: null },
      ]),
    })),
  };
  const service = new PackagingMaterialsService(
    materialModel as never,
    {} as never,
    {} as never,
    undefined,
    undefined,
    productModel as never,
  );

  beforeEach(() => jest.clearAllMocks());

  it('từ chối mô hình không tồn tại / đã ngừng dùng', async () => {
    productModel.exists.mockResolvedValue(null);
    await expect(service.setModel('CTN-003', modelId.toString())).rejects.toMatchObject({ errorCode: 'PKG_MATERIAL_MODEL_NOT_USABLE' });
    expect(materialModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('gắn mô hình đang dùng; null = về hình mặc định', async () => {
    productModel.exists.mockResolvedValue({ _id: modelId });
    await service.setModel('CTN-003', modelId.toString());
    expect(materialModel.findOneAndUpdate).toHaveBeenLastCalledWith({ code: 'CTN-003' }, { $set: { model_id: modelId } }, expect.anything());
    await service.setModel('CTN-003', null);
    expect(materialModel.findOneAndUpdate).toHaveBeenLastCalledWith({ code: 'CTN-003' }, { $set: { model_id: null } }, expect.anything());
  });

  it('bảng mã → ảnh chụp mô hình kèm tên', async () => {
    const map = await service.modelMap();
    expect(map).toHaveLength(1);
    expect(map[0]).toMatchObject({ code: 'CTN-003', kind: 'box', material_type: null });
    expect(map[0]?.model).toMatchObject({ url: 'https://x/box.glb', version: 2, name: 'Thùng nâu' });
  });
});

/** 27/11/2026 — cấu hình hình 3D theo mã (kể cả túi zip ở packaging_bags). */
describe('PackagingMaterialsService — cấu hình hình 3D', () => {
  const look = { color: '#ff0000', opacity: null, fold: true, animate: false, speed: 1.5 };
  const materialModel = { findOne: jest.fn() };
  const bags = { findOne: jest.fn() };
  const lookModel = { updateOne: jest.fn().mockResolvedValue({}), find: jest.fn() };
  const service = new PackagingMaterialsService(
    materialModel as never,
    {} as never,
    { collection: () => bags } as never,
    undefined,
    undefined,
    undefined,
    lookModel as never,
  );

  beforeEach(() => jest.clearAllMocks());

  it('mã thùng: lưu kèm loại', async () => {
    materialModel.findOne.mockReturnValue({ lean: () => Promise.resolve({ kind: 'cushioning', material_type: 'foam_corner' }) });
    const row = await service.setLook('FOAM-1', look);
    expect(row).toMatchObject({ code: 'FOAM-1', kind: 'cushioning', material_type: 'foam_corner', animate: false });
    const [filter, update] = lookModel.updateOne.mock.calls[0] as [unknown, { $set: { speed: number } }];
    expect(filter).toEqual({ code: 'FOAM-1' });
    expect(update.$set.speed).toBe(1.5);
  });

  it('mã túi zip nằm ở packaging_bags', async () => {
    materialModel.findOne.mockReturnValue({ lean: () => Promise.resolve(null) });
    bags.findOne.mockResolvedValue({ _id: 1 });
    expect(await service.setLook('ZIP-S', look)).toMatchObject({ kind: 'zip' });
  });

  it('mã không tồn tại: 404, không ghi', async () => {
    materialModel.findOne.mockReturnValue({ lean: () => Promise.resolve(null) });
    bags.findOne.mockResolvedValue(null);
    await expect(service.setLook('NOPE', look)).rejects.toMatchObject({ errorCode: 'PKG_MATERIAL_NOT_FOUND' });
    expect(lookModel.updateOne).not.toHaveBeenCalled();
  });
});
