import { CategoriesService } from './categories.service';
import { CATEGORY_ERROR_CODES } from './categories.errors';

describe('CategoriesService (K2)', () => {
  let categoryModel: { findOne: jest.Mock; create: jest.Mock; countDocuments: jest.Mock; updateOne: jest.Mock; findOneAndUpdate: jest.Mock; exists: jest.Mock };
  let binModel: { countDocuments: jest.Mock };
  let service: CategoriesService;

  beforeEach(() => {
    categoryModel = { findOne: jest.fn(), create: jest.fn().mockResolvedValue({}), countDocuments: jest.fn(), updateOne: jest.fn(), findOneAndUpdate: jest.fn(), exists: jest.fn() };
    binModel = { countDocuments: jest.fn() };
    service = new CategoriesService(categoryModel as never, binModel as never);
  });

  it('cấp 2 không có thang size -> CAT_SIZE_SCALE_REQUIRED', async () => {
    categoryModel.findOne.mockResolvedValue({ code: 'AO', level: 1, is_active: true });
    await expect(service.create({ code: 'ATHUN', name: 'Áo thun', parent_code: 'AO' })).rejects.toMatchObject({
      errorCode: CATEGORY_ERROR_CODES.SIZE_SCALE_REQUIRED,
    });
  });

  it('cấp 1 có thang size -> CAT_SIZE_SCALE_NOT_ALLOWED', async () => {
    await expect(service.create({ code: 'AO', name: 'Áo', size_scale: ['S'] })).rejects.toMatchObject({
      errorCode: CATEGORY_ERROR_CODES.SIZE_SCALE_NOT_ALLOWED,
    });
  });

  it('cha là cấp 2 (định tạo cấp 3) -> CAT_PARENT_NOT_LEVEL_1', async () => {
    categoryModel.findOne.mockResolvedValue({ code: 'ATHUN', level: 2, is_active: true });
    await expect(service.create({ code: 'ATHUNX', name: 'X', parent_code: 'ATHUN', size_scale: ['S'] })).rejects.toMatchObject({
      errorCode: CATEGORY_ERROR_CODES.PARENT_NOT_LEVEL_1,
    });
  });

  it('tạo cấp 2 hợp lệ -> level 2', async () => {
    categoryModel.findOne.mockResolvedValue({ code: 'AO', level: 1, is_active: true });
    await service.create({ code: 'ATHUN', name: 'Áo thun', parent_code: 'AO', size_scale: ['S', 'M'] });
    expect(categoryModel.create).toHaveBeenCalledWith(expect.objectContaining({ level: 2, parent_code: 'AO' }));
  });

  it('bỏ size đang có ô kệ đăng ký -> CAT_SIZE_IN_USE, không ghi', async () => {
    categoryModel.findOne.mockResolvedValue({ code: 'ATHUN', level: 2, size_scale: ['S', 'M', 'L'], is_active: true });
    binModel.countDocuments.mockResolvedValue(3);
    await expect(service.update('ATHUN', { size_scale: ['S', 'M'] })).rejects.toMatchObject({ errorCode: CATEGORY_ERROR_CODES.SIZE_IN_USE });
    expect(categoryModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('tắt cấp 1 còn con đang bật -> CAT_HAS_ACTIVE_CHILDREN', async () => {
    categoryModel.findOne.mockResolvedValue({ code: 'AO', level: 1, is_active: true });
    categoryModel.countDocuments.mockResolvedValue(2);
    await expect(service.deactivate('AO')).rejects.toMatchObject({ errorCode: CATEGORY_ERROR_CODES.HAS_ACTIVE_CHILDREN });
  });

  it('gắn danh mục cấp 1 vào kệ -> CAT_NOT_LEVEL_2', async () => {
    categoryModel.findOne.mockResolvedValue({ code: 'AO', level: 1, is_active: true });
    await expect(service.getActiveLevel2('AO')).rejects.toMatchObject({ errorCode: CATEGORY_ERROR_CODES.NOT_LEVEL_2 });
  });

  describe('AOFP-368 — cờ allow_over_capacity (giày, dép, túi không xếp vượt sức chứa)', () => {
    it('tạo cấp 2 không gửi cờ → mặc định cho vượt (true); gửi false → lưu false', async () => {
      categoryModel.findOne.mockResolvedValue({ code: 'GIAYDEP', level: 1, is_active: true });
      await service.create({ code: 'GIAY', name: 'Giày', parent_code: 'GIAYDEP', size_scale: ['40', '41'] });
      expect(categoryModel.create).toHaveBeenLastCalledWith(expect.objectContaining({ allow_over_capacity: true }));
      await service.create({ code: 'DEP', name: 'Dép', parent_code: 'GIAYDEP', size_scale: ['40'], allow_over_capacity: false });
      expect(categoryModel.create).toHaveBeenLastCalledWith(expect.objectContaining({ allow_over_capacity: false }));
    });

    it('sửa chỉ cờ → ghi đúng 1 trường, không báo "không có gì để cập nhật"', async () => {
      categoryModel.findOne.mockResolvedValue({ code: 'TUI', level: 2, size_scale: ['F'], is_active: true });
      categoryModel.findOneAndUpdate.mockResolvedValue({ code: 'TUI', allow_over_capacity: false });
      await service.update('TUI', { allow_over_capacity: false });
      expect(categoryModel.findOneAndUpdate).toHaveBeenCalledWith({ code: 'TUI' }, { $set: { allow_over_capacity: false } }, expect.anything());
    });

    it('allowsOverCapacity: có 1 danh mục cứng → false; không có / bản ghi cũ thiếu cờ → true', async () => {
      categoryModel.exists.mockResolvedValueOnce({ _id: 'x' });
      await expect(service.allowsOverCapacity(['GIAY', 'ATHUN'])).resolves.toBe(false);
      expect(categoryModel.exists).toHaveBeenCalledWith({ code: { $in: ['GIAY', 'ATHUN'] }, allow_over_capacity: false });
      categoryModel.exists.mockResolvedValueOnce(null);
      await expect(service.allowsOverCapacity(['ATHUN'])).resolves.toBe(true);
      await expect(service.allowsOverCapacity([])).resolves.toBe(true);
    });
  });
});
