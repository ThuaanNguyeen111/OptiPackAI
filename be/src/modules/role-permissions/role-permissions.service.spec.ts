import { FEATURE_VALUES } from '../../common/enums/feature.enum';
import { UserRole } from '../../common/enums/user-role.enum';
import { RolePermissionsService, effectiveFeatures } from './role-permissions.service';

/** AOFP-772 — trang mới thêm vào hệ thống vẫn đến được vai trò đã có bản ghi phân quyền riêng. */
describe('quyền trang của vai trò đã tuỳ chỉnh', () => {
  it('bản ghi lưu trước khi có trang Quy trình đóng gói: nhân viên đóng gói vẫn có trang đó', () => {
    expect(effectiveFeatures(UserRole.PACKAGING_STAFF, ['packing'], undefined)).toEqual(['packing', 'packing_procedure']);
  });

  it('bản ghi cũ của chủ shop có thêm Chi phí bao bì; không tự bật trang không thuộc mặc định của vai trò', () => {
    expect(effectiveFeatures(UserRole.STORE_OWNER, ['dashboard', 'orders'], undefined)).toEqual(['dashboard', 'orders', 'packaging_costs']);
    expect(effectiveFeatures(UserRole.SHIPPING_COORDINATOR, ['shipping'], undefined)).toEqual(['shipping']);
  });

  it('trang có sẵn lúc lưu mà Admin đã tắt thì vẫn tắt; Admin lưu lại sau khi có trang mới thì theo đúng lựa chọn', () => {
    // 'history' thuộc mặc định nhưng đã tồn tại lúc lưu bản ghi cũ: tắt là do Admin chủ động.
    expect(effectiveFeatures(UserRole.PACKAGING_STAFF, ['packing'], undefined)).not.toContain('history');
    expect(effectiveFeatures(UserRole.PACKAGING_STAFF, ['packing'], [...FEATURE_VALUES])).toEqual(['packing']);
  });

  it('getMatrix áp cho bản ghi đã lưu; setFeatures lưu kèm danh sách trang đang có', async () => {
    const rows = [{ role: UserRole.PACKAGING_STAFF, features: ['packing'] }];
    const updateOne = jest.fn().mockResolvedValue({});
    const model = { find: () => ({ select: () => ({ lean: () => Promise.resolve(rows) }) }), updateOne };
    const service = new RolePermissionsService(model as never, { create: jest.fn().mockResolvedValue({}) } as never);
    expect((await service.getMatrix())[UserRole.PACKAGING_STAFF]).toEqual(['packing', 'packing_procedure']);
    await service.setFeatures(UserRole.PACKAGING_STAFF, ['packing'], '6b3104159b2b754539b6c428');
    const [, update] = updateOne.mock.calls[0] as [unknown, { $set: { features: string[]; known_features: string[] } }];
    expect(update.$set.features).toEqual(['packing']);
    expect(update.$set.known_features).toEqual([...FEATURE_VALUES]);
  });
});
