import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optipack_mobile/core/config/env.dart';
import 'package:optipack_mobile/features/auth/auth_models.dart';
import 'package:optipack_mobile/features/auth/role_permissions.dart';
import 'package:optipack_mobile/features/home/app_shell.dart';
import 'package:optipack_mobile/features/proof/proof_photo_field.dart';
import 'package:optipack_mobile/features/proof/proof_photo_repository.dart';
import 'package:optipack_mobile/features/shipping/shipping_repository.dart';
import 'package:optipack_mobile/shared/admin_kit.dart';

void main() {
  testWidgets('ảnh niêm phong chỉ có nút mở camera', (tester) async {
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: ProofPhotoField(photos: const [], onChanged: (_) {}, cameraOnly: true),
      ),
    ));

    expect(find.text('Chụp ảnh'), findsOneWidget);
    expect(find.text('Chọn ảnh'), findsNothing);
  });

  testWidgets('bộ lọc trạng thái hiện hết và xuống dòng trên màn hẹp', (tester) async {
    String? selected;
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: SizedBox(
          width: 200,
          child: chipRow<String>(
            const [('requested', 'Chờ duyệt'), ('received', 'Chờ kiểm'), ('closed', 'Đã đóng phiếu')],
            'requested',
            (value) => selected = value,
          ),
        ),
      ),
    ));

    final first = find.text('Chờ duyệt');
    final last = find.text('Đã đóng phiếu');
    expect(tester.getCenter(last).dy, greaterThan(tester.getCenter(first).dy));
    await tester.tap(last);
    expect(selected, 'closed');
  });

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

  group('giao thành công vận đơn shop tự giao', () {
    test('thiếu ảnh thì bị chặn', () async {
      final repo = MockShippingRepository();
      final self = (await repo.shipments()).firstWhere((s) => s.selfDelivery);
      await expectLater(
        repo.deliver(self.id),
        throwsA(isA<ShippingException>().having((e) => e.code, 'code', 'SHP_PROOF_PHOTO_REQUIRED')),
      );
      final done = await repo.deliver(self.id, photoUrls: const ['https://res.cloudinary.com/x/a.jpg'], scannedCode: '${self.code}|TRIP-1');
      expect(done.status, ShipmentStatus.delivered);
    });

    // AOFP-315 — quét nhãn kiện.
    test('quét nhãn của vận đơn khác bị chặn; nhãn hỏng có lý do thì giao được', () async {
      final repo = MockShippingRepository();
      final self = (await repo.shipments()).firstWhere((s) => s.selfDelivery);
      const photos = ['https://res.cloudinary.com/x/a.jpg'];
      await expectLater(
        repo.deliver(self.id, photoUrls: photos),
        throwsA(isA<ShippingException>().having((e) => e.code, 'code', 'SHP_LABEL_SCAN_REQUIRED')),
      );
      await expectLater(
        repo.deliver(self.id, photoUrls: photos, scannedCode: 'SHP-KHAC|TRIP-1'),
        throwsA(isA<ShippingException>().having((e) => e.code, 'code', 'SHP_LABEL_SCAN_MISMATCH')),
      );
      final done = await repo.deliver(self.id, photoUrls: photos, scanSkippedReason: 'Tem rách không quét được');
      expect(done.status, ShipmentStatus.delivered);
    });

    test('vận đơn qua hãng không bắt ảnh', () async {
      final repo = MockShippingRepository();
      final carrier = (await repo.shipments())
          .firstWhere((s) => !s.selfDelivery && s.status == ShipmentStatus.outForDelivery);
      expect((await repo.deliver(carrier.id)).status, ShipmentStatus.delivered);
    });
  });
}
