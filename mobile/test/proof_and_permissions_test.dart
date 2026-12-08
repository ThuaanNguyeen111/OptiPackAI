import 'package:flutter_test/flutter_test.dart';
import 'package:optipack_mobile/core/config/env.dart';
import 'package:optipack_mobile/features/auth/auth_models.dart';
import 'package:optipack_mobile/features/auth/role_permissions.dart';
import 'package:optipack_mobile/features/home/app_shell.dart';
import 'package:optipack_mobile/features/proof/proof_photo_repository.dart';
import 'package:optipack_mobile/features/shipping/shipping_repository.dart';

void main() {
  test('địa chỉ BE mặc định không có tiền tố /api', () {
    expect(Env.apiBaseUrl, isNot(endsWith('/api')));
  });

  group('quyền trang theo vai trò', () {
    test('đọc đúng danh sách trang của GET /role-permissions/me', () {
      expect(parseFeatures({'role': 1, 'features': ['picking', 'inventory', 7]}), {'picking', 'inventory'});
      expect(parseFeatures({'role': 1}), isNull);
    });

    test('mặc định giữ đúng các tab cũ', () {
      expect(tabLabelsFor(UserRole.warehouseStaff, defaultFeaturesFor(UserRole.warehouseStaff)),
          ['Lấy hàng', 'Kho', 'Hoàn hàng', 'Lịch sử', 'Thông báo']);
      expect(tabLabelsFor(UserRole.packagingStaff, defaultFeaturesFor(UserRole.packagingStaff)),
          ['Đóng gói', 'Lịch sử', 'Thông báo']);
      expect(tabLabelsFor(UserRole.shippingCoordinator, defaultFeaturesFor(UserRole.shippingCoordinator)),
          ['Giao hàng', 'Lịch sử', 'Thông báo']);
      expect(tabLabelsFor(UserRole.storeOwner, defaultFeaturesFor(UserRole.storeOwner)),
          ['Tổng quan', 'Duyệt hoàn', 'Lịch sử', 'Thêm', 'Thông báo']);
      expect(tabLabelsFor(UserRole.admin, allFeatures),
          ['Tổng quan', 'Lấy hàng', 'Đóng gói', 'Thêm', 'Thông báo']);
    });

    test('Admin tắt trang thì tab biến mất, bật thêm thì tab hiện', () {
      expect(tabLabelsFor(UserRole.warehouseStaff, {'inventory'}), ['Kho', 'Hoàn hàng', 'Thông báo']);
      expect(tabLabelsFor(UserRole.packagingStaff, {'packing', 'shipping'}), ['Đóng gói', 'Giao hàng', 'Thông báo']);
      expect(tabLabelsFor(UserRole.shippingCoordinator, const {}), ['Thông báo']);
    });
  });

  test('đọc link ảnh của POST /proof-photos', () {
    expect(
      parseProofPhotoUrls({
        'photos': [
          {'url': 'https://res.cloudinary.com/x/image/upload/optipack/proof/a.jpg'},
          {'url': ''},
        ],
      }),
      ['https://res.cloudinary.com/x/image/upload/optipack/proof/a.jpg'],
    );
    expect(parseProofPhotoUrls(null), isEmpty);
  });

  test('giao thành công cập nhật thủ công cho phép ảnh tùy chọn, Ahamove nhận trạng thái từ hãng', () async {
    final repo = MockShippingRepository();
    final shipments = await repo.shipments();
    final carrier = shipments.firstWhere((s) => s.managedByCarrier && s.status == ShipmentStatus.outForDelivery);
    final manual = shipments.firstWhere((s) => !s.managedByCarrier && s.status == ShipmentStatus.outForDelivery);
    await expectLater(
      repo.deliver(carrier.id),
      throwsA(isA<ShippingException>().having((e) => e.code, 'code', 'SHP_MANAGED_BY_CARRIER')),
    );
    expect((await repo.deliver(manual.id)).status, ShipmentStatus.delivered);
  });
}
