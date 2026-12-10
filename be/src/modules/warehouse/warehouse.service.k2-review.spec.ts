import { Types } from 'mongoose';
import { WarehouseService } from './warehouse.service';
import { WAREHOUSE_ERROR_CODES } from './warehouse.errors';

//!=============================================
// Rà soát K2 (26/09/2026) — 2 lỗ hổng phát hiện khi review code K2:
// (1) ô đang chứa hàng vẫn đổi được danh mục/size/màu đăng ký;
// (2) route generate kiểu cũ vẫn sinh kệ mã cũ trong khu chuẩn mới.
//!=============================================
describe('WarehouseService — rà soát K2', () => {
  const warehouseId = new Types.ObjectId();
  const binId = new Types.ObjectId();
  let binModel: { findById: jest.Mock; updateOne: jest.Mock; bulkWrite: jest.Mock };
  let zoneModel: { findById: jest.Mock };
  let warehouseModel: { findById: jest.Mock };
  let assignmentModel: { aggregate: jest.Mock; find: jest.Mock };
  let categoriesService: { getActiveLevel2: jest.Mock };
  let service: WarehouseService;

  beforeEach(() => {
    binModel = { findById: jest.fn(), updateOne: jest.fn().mockResolvedValue({}), bulkWrite: jest.fn() };
    // 10/12/2026 — sửa sức chứa đọc loại khu (khu lấy hàng ≤ 30).
    zoneModel = { findById: jest.fn(() => ({ select: () => ({ lean: () => Promise.resolve({ zone_code: 'KA', zone_type: 'pick' }) }) })) };
    warehouseModel = { findById: jest.fn().mockResolvedValue({ _id: warehouseId, warehouse_code: 'WH-01', is_active: true }) };
    // 10.7 — sửa sức chứa đọc mức tối thiểu trong ô (ở đây: chưa đặt mức nào)
    assignmentModel = { aggregate: jest.fn(), find: jest.fn(() => ({ select: () => ({ lean: () => Promise.resolve([]) }) })) };
    categoriesService = { getActiveLevel2: jest.fn().mockResolvedValue({ code: 'ATHUN', size_scale: ['S', 'M', 'L'] }) };
    service = new WarehouseService(
      warehouseModel as never, zoneModel as never, binModel as never, assignmentModel as never,
      {} as never, {} as never, {} as never, categoriesService as never,
      { create: jest.fn().mockResolvedValue([{}]), find: jest.fn() } as never, // K3 movementModel
      { find: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) }) }) } as never, // K4b mappingModel (chưa nối gì -> đường lùi)
    );
  });

  describe('updateBin — ô đang có hàng', () => {
    const bin = { _id: binId, bin_code: 'KA-D1-P02-T03-1', designated: { category_code: 'ATHUN', size: 'L', color_code: 'DEN' } };

    it('đổi size khi ô còn hàng -> 409 WH_BIN_HAS_STOCK_DESIGNATION, không ghi gì', async () => {
      binModel.findById.mockResolvedValue(bin);
      assignmentModel.aggregate.mockResolvedValue([{ total: 7 }]);

      await expect(service.updateBin(binId.toString(), { designated_size: 'M' })).rejects.toMatchObject({
        errorCode: WAREHOUSE_ERROR_CODES.BIN_HAS_STOCK_DESIGNATION,
      });
      expect(binModel.updateOne).not.toHaveBeenCalled();
    });

    it('ô trống -> đổi size được', async () => {
      binModel.findById.mockResolvedValue(bin);
      assignmentModel.aggregate.mockResolvedValue([]);

      await service.updateBin(binId.toString(), { designated_size: 'M' });

      expect(binModel.updateOne).toHaveBeenCalledWith({ _id: binId }, { $set: { 'designated.size': 'M' } });
    });

    it('ô còn hàng nhưng CHỈ đổi sức chứa (không đụng đăng ký) -> vẫn cho', async () => {
      binModel.findById.mockResolvedValue(bin);
      assignmentModel.aggregate.mockResolvedValue([{ total: 7 }]);

      await service.updateBin(binId.toString(), { capacity: 25 });

      expect(binModel.updateOne).toHaveBeenCalledWith({ _id: binId }, { $set: { capacity: 25 } });
    });
  });

  it('route tạo ô kiểu cũ đã khoá (10.14) -> 410 WH_LEGACY_BIN_GENERATE_RETIRED, không đụng DB', () => {
    expect(() => service.generateBinLocations()).toThrow(
      expect.objectContaining({ errorCode: WAREHOUSE_ERROR_CODES.LEGACY_BIN_GENERATE_RETIRED }) as Error,
    );
    expect(binModel.bulkWrite).not.toHaveBeenCalled();
    expect(zoneModel.findById).not.toHaveBeenCalled();
  });
});
