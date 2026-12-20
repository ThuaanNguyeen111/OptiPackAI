import { HttpStatus } from '@nestjs/common';
import { MasterSkusService } from './master-skus.service';
import { MASTER_SKU_ERROR_CODES as E } from './master-skus.errors';
import { AppException } from '../../common/exceptions/app-exception';

//!=============================================
// 20/12/2026 — Thay thế SKU: chỉ khi SKU đang hoạt động, CHƯA nối sàn, chỉ đổi danh mục /
// số mẫu, mã mới chưa có. Mỗi lý do chặn có mã lỗi + HTTP riêng; replace-check trả cả danh sách.
//!=============================================
describe('MasterSkusService — luật Thay thế SKU', () => {
  const skuDoc = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    master_sku: 'ATHUN-005-DEN-M', category_code: 'ATHUN', model_no: 5, color_code: 'DEN', size: 'M', name: 'Áo thun', gender: 'unisex',
    length_cm: null, width_cm: null, height_cm: null, weight_kg: null, is_fragile: false, is_active: true, replaced_by: null, ...over,
  });
  let skuModel: { create: jest.Mock; findOne: jest.Mock; findOneAndUpdate: jest.Mock };
  let mappingModel: { find: jest.Mock; countDocuments: jest.Mock; updateMany: jest.Mock };
  let categoriesService: { getActiveLevel2: jest.Mock };
  let assignmentModel: { updateMany: jest.Mock };
  let links: Record<string, unknown>[];
  let existingNew: Record<string, unknown> | null;
  let service: MasterSkusService;

  beforeEach(() => {
    links = [];
    existingNew = null;
    skuModel = {
      create: jest.fn().mockImplementation((docs: Record<string, unknown>[]) => Promise.resolve(docs)),
      findOne: jest.fn().mockImplementation((q: { master_sku: string }) => Promise.resolve(q.master_sku === 'ATHUN-005-DEN-M' ? skuDoc() : existingNew)),
      findOneAndUpdate: jest.fn().mockResolvedValue(skuDoc({ is_active: false, replaced_by: 'ATHUN-006-DEN-M' })),
    };
    mappingModel = {
      find: jest.fn().mockImplementation(() => ({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(links) }) })),
      countDocuments: jest.fn().mockResolvedValue(0),
      updateMany: jest.fn(),
    };
    categoriesService = { getActiveLevel2: jest.fn().mockResolvedValue({ code: 'ATHUN', size_scale: ['S', 'M', 'L'] }) };
    assignmentModel = { updateMany: jest.fn().mockResolvedValue({}) };
    const colorModel = { findOne: jest.fn().mockResolvedValue({ code: 'DEN', is_active: true }) };
    const session = { withTransaction: jest.fn(async (fn: () => Promise<void>) => fn()), endSession: jest.fn() };
    service = new MasterSkusService(
      colorModel as never, skuModel as never, mappingModel as never, { find: jest.fn() } as never, categoriesService as never,
      { startSession: jest.fn().mockResolvedValue(session) } as never, assignmentModel as never, { create: jest.fn() } as never,
    );
  });

  const replace = (body: Record<string, unknown>): Promise<unknown> =>
    service.replace('ATHUN-005-DEN-M', { reason: 'Đặt nhầm số mẫu', ...body }, 'admin-1');

  it('hợp lệ: đổi số mẫu -> SKU mới, chuyển tồn, khóa SKU cũ, KHÔNG chạm liên kết sàn', async () => {
    const r = (await replace({ model_no: 6 })) as { newSku: { master_sku: string }; movedMappings: number };
    expect(r.newSku.master_sku).toBe('ATHUN-006-DEN-M');
    expect(r.movedMappings).toBe(0);
    expect(mappingModel.updateMany).not.toHaveBeenCalled();
    expect(assignmentModel.updateMany).toHaveBeenCalledWith({ master_sku: 'ATHUN-005-DEN-M' }, { $set: { master_sku: 'ATHUN-006-DEN-M' } }, expect.anything());
  });

  it('SKU đã được thay -> 409 MSKU_INACTIVE, nêu mã thay thế', async () => {
    skuModel.findOne.mockResolvedValueOnce(skuDoc({ is_active: false, replaced_by: 'ATHUN-009-DEN-M' }));
    await expect(replace({ model_no: 6 })).rejects.toMatchObject({ errorCode: E.INACTIVE, message: expect.stringContaining('ATHUN-009-DEN-M') as unknown });
  });

  it('SKU đang tắt -> 409 MSKU_INACTIVE "bật lại trước"', async () => {
    skuModel.findOne.mockResolvedValueOnce(skuDoc({ is_active: false }));
    await expect(replace({ model_no: 6 })).rejects.toMatchObject({ errorCode: E.INACTIVE, message: expect.stringContaining('bật lại') as unknown });
  });

  it('SKU đang nối sàn -> 409 MSKU_REPLACE_HAS_MAPPINGS kèm danh sách sàn', async () => {
    links = [{ platform: 'aurelle', shop_id: 'a1', seller_sku: 'ATHUN-005-DEN-M' }, { platform: 'tiki', shop_id: 't1', seller_sku: 'ATD-M' }];
    const err = (await replace({ model_no: 6 }).catch((e: unknown) => e)) as AppException;
    expect(err.errorCode).toBe(E.REPLACE_HAS_MAPPINGS);
    expect(err.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(err.message).toContain('2 SKU sàn');
    expect(err.details).toEqual({ mappings: [
      { platform: 'aurelle', shopId: 'a1', sellerSku: 'ATHUN-005-DEN-M' },
      { platform: 'tiki', shopId: 't1', sellerSku: 'ATD-M' },
    ] });
    expect(skuModel.create).not.toHaveBeenCalled();
  });

  it('gửi màu khác -> 400 MSKU_REPLACE_COLOR_SIZE_LOCKED; gửi đúng màu/size hiện tại thì không sao', async () => {
    await expect(replace({ model_no: 6, color_code: 'TRANG' })).rejects.toMatchObject({ errorCode: E.REPLACE_COLOR_SIZE_LOCKED });
    await expect(replace({ size: 'L' })).rejects.toMatchObject({ errorCode: E.REPLACE_COLOR_SIZE_LOCKED });
    await expect(replace({ model_no: 6, color_code: 'DEN', size: 'M' })).resolves.toBeTruthy();
  });

  it('không đổi gì -> 400 MSKU_REPLACE_SAME', async () => {
    await expect(replace({ model_no: 5 })).rejects.toMatchObject({ errorCode: E.REPLACE_SAME });
  });

  it('danh mục mới lỗi (cấp 1 / đã tắt / không có) -> giữ mã lỗi của danh mục', async () => {
    categoriesService.getActiveLevel2.mockRejectedValue(new AppException('CAT_NOT_LEVEL_2', '"AO" là danh mục cấp 1', HttpStatus.BAD_REQUEST));
    await expect(replace({ category_code: 'AO' })).rejects.toMatchObject({ errorCode: 'CAT_NOT_LEVEL_2' });
  });

  it('size cũ không thuộc thang size danh mục mới -> 400 MSKU_SIZE_NOT_IN_SCALE', async () => {
    categoriesService.getActiveLevel2.mockResolvedValue({ code: 'QJEAN', size_scale: ['28', '29', '30'] });
    await expect(replace({ category_code: 'QJEAN' })).rejects.toMatchObject({ errorCode: E.SIZE_NOT_IN_SCALE, message: expect.stringContaining('28, 29, 30') as unknown });
  });

  it('mã mới đã có (kể cả đã tắt) -> 409 MSKU_ALREADY_EXISTS, kiểm TRƯỚC khi ghi', async () => {
    existingNew = skuDoc({ master_sku: 'ATHUN-006-DEN-M', is_active: false });
    await expect(replace({ model_no: 6 })).rejects.toMatchObject({ errorCode: E.ALREADY_EXISTS, message: expect.stringContaining('đã tắt') as unknown });
    expect(skuModel.create).not.toHaveBeenCalled();
  });

  it('có người nối sàn đúng lúc đổi -> kiểm lại trong giao dịch, 409, không tạo SKU mới', async () => {
    mappingModel.countDocuments.mockResolvedValue(1);
    await expect(replace({ model_no: 6 })).rejects.toMatchObject({ errorCode: E.REPLACE_HAS_MAPPINGS });
    expect(skuModel.create).not.toHaveBeenCalled();
  });

  it('replace-check trả cả danh sách lý do + mã mới, không ném lỗi', async () => {
    links = [{ platform: 'lazada', shop_id: 'l1', seller_sku: 'X-1' }];
    existingNew = skuDoc({ master_sku: 'ATHUN-006-DEN-M' });
    const r = await service.checkReplace('ATHUN-005-DEN-M', { model_no: 6 });
    expect(r.allowed).toBe(false);
    expect(r.newSku).toBe('ATHUN-006-DEN-M');
    expect(r.issues.map((x) => x.code)).toEqual([E.REPLACE_HAS_MAPPINGS, E.ALREADY_EXISTS]);
    expect(r.mappings).toEqual([{ platform: 'lazada', shopId: 'l1', sellerSku: 'X-1' }]);
    links = [];
    existingNew = null;
    const ok = await service.checkReplace('ATHUN-005-DEN-M', { model_no: 7 });
    expect(ok).toMatchObject({ allowed: true, newSku: 'ATHUN-007-DEN-M', issues: [] });
  });
});
