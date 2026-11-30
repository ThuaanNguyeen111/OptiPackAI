import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optipack_mobile/app/providers.dart';
import 'package:optipack_mobile/app/theme.dart';
import 'package:optipack_mobile/core/network/api_client.dart';
import 'package:optipack_mobile/features/admin/catalog_screen.dart';
import 'package:optipack_mobile/features/admin/order_groups_screen.dart';
import 'package:optipack_mobile/features/auth/auth_controller.dart';

class _SignedOut extends AuthController {
  @override
  AuthState build() => const AuthState(status: AuthStatus.signedOut);
}

class _FakeApi implements ApiClient {
  _FakeApi({this.group = const {}, this.profiles = const []});

  final Map<String, dynamic> group;
  final List<Map<String, dynamic>> profiles;
  final patches = <(String, Object?)>[];

  @override
  Future<Object?> get(String path, {Map<String, dynamic>? query, bool public = false}) async {
    if (path == '/product-master') return profiles;
    if (path.endsWith('/linked') || path.endsWith('/stock-reservation')) return <Object?>[];
    return group;
  }

  @override
  Future<Object?> patch(String path, {Object? body, bool public = false}) async {
    patches.add((path, body));
    return <String, dynamic>{};
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Future<void> _pump(WidgetTester tester, Widget screen, _FakeApi api) async {
  tester.view.physicalSize = const Size(360, 640);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(ProviderScope(
    overrides: [
      apiClientProvider.overrideWithValue(api),
      authControllerProvider.overrideWith(_SignedOut.new),
    ],
    child: MaterialApp(theme: buildTheme(), home: Scaffold(body: screen)),
  ));
  await tester.pumpAndSettle();
}

Map<String, dynamic> _row(String id, String platform) => {
      'id': id,
      'platform': platform,
      'shopId': '2001',
      'sellerSku': 'AO-001',
      'packagingProfileStatus': 'needs_measurement',
      'retired': false,
    };

Future<_FakeApi> _openProfileMenu(WidgetTester tester) async {
  final api = _FakeApi(profiles: [
    {..._row('p1', 'lazada'), 'platforms': [_row('p1', 'lazada'), _row('p2', 'aurelle')]},
  ]);
  await _pump(tester, const CatalogScreen(), api);
  await tester.scrollUntilVisible(find.text('AURELLE · shop 2001'), 200, scrollable: find.byType(Scrollable).last);
  expect(find.text('Lazada · shop 2001'), findsOneWidget);
  await _openMenu(tester);
  return api;
}

Future<void> _openMenu(WidgetTester tester) async {
  final menu = find.byTooltip('Thao tác');
  await tester.ensureVisible(menu);
  await tester.pumpAndSettle();
  await tester.tap(menu);
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('chi tiết nhóm đang chờ khách: hiện hạn, không còn nút giao phần có sẵn', (tester) async {
    final api = _FakeApi(group: {
      'id': 'aaaaaaaaaaaaaaaa11112222',
      'version': 2,
      'fulfillmentStatus': 'partial_needs_review',
      'customerConfirmation': {'deadlineAt': '2026-11-30T08:00:00Z'},
    });
    await _pump(tester, const OrderGroupDetailScreen(groupId: 'aaaaaaaaaaaaaaaa11112222'), api);

    expect(find.text('Chờ khách xác nhận'), findsOneWidget);
    expect(find.textContaining('Đang chờ khách xác nhận giao thiếu — hạn '), findsOneWidget);
    expect(find.text('Giao phần có sẵn'), findsNothing);
    expect(find.text('Trả hàng về kệ, lấy lại'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('ngừng dùng SKU gộp: cảnh báo mọi sàn, hủy thì không gửi', (tester) async {
    final api = await _openProfileMenu(tester);
    await tester.tap(find.text('Ngừng dùng SKU'));
    await tester.pumpAndSettle();

    expect(find.textContaining('MỌI sàn'), findsOneWidget);
    await tester.tap(find.text('Hủy'));
    await tester.pumpAndSettle();
    expect(api.patches, isEmpty);

    await _openMenu(tester);
    await tester.tap(find.text('Ngừng dùng SKU'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Ngừng dùng'));
    await tester.pumpAndSettle();
    expect(api.patches.single.$1, '/product-master/p1/retire');
    expect(api.patches.single.$2, {'retired': true});
    expect(tester.takeException(), isNull);
  });

  testWidgets('ngừng riêng một sàn gửi only_this với id của sàn đó', (tester) async {
    final api = await _openProfileMenu(tester);
    await tester.tap(find.text('Ngừng dùng riêng AURELLE · shop 2001'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Ngừng dùng'));
    await tester.pumpAndSettle();

    expect(api.patches.single.$1, '/product-master/p2/retire');
    expect(api.patches.single.$2, {'retired': true, 'only_this': true});
  });
}
