import 'package:flutter_test/flutter_test.dart';
import 'package:optipack_mobile/features/packing/packing_logic.dart';

void main() {
  final plan = <String, dynamic>{
    'orders': [
      {'orderId': 'o1', 'platformOrderId': '111'},
      {'orderId': 'o2', 'platformOrderId': '222'},
    ],
    'parcels': [
      {
        'parcelNo': 1,
        'status': 'pending',
        'orderIds': ['o1', 'o2'],
        'box': {'kind': 'mailer', 'code': 'MAIL-M', 'name': 'Túi niêm phong M'},
        'placements': [
          {'sku': 'AO', 'orderId': 'o1'},
          {'sku': 'AO', 'orderId': 'o1'},
          {'sku': 'QUAN', 'orderId': 'o2'},
        ],
      },
    ],
  };

  test('mỗi món ghi rõ đơn nào, sàn nào', () {
    final group = <String, dynamic>{
      'platform': 'lazada',
      'orders': [
        {'id': 'o2', 'platform': 'aurelle'},
      ],
    };
    final shown = withPlatforms(plan, group)!;
    expect(parcelItemLines(parcelsOf(shown).first, (shown['orders'] as List).cast()), [
      'Đơn Lazada 111 · AO ×2',
      'Đơn AURELLE 222 · QUAN ×1',
    ]);
  });

  test('kiện túi thì báo, kiện thùng thì không', () {
    expect(mailerNotice(plan), 'Đóng bằng túi, không dùng thùng. Kiện 1: Túi niêm phong M (MAIL-M)');
    expect(
      mailerNotice({
        'parcels': [
          {'parcelNo': 1, 'status': 'pending', 'box': {'kind': 'box', 'code': 'CTN-001', 'name': 'Thùng'}},
        ],
      }),
      isNull,
    );
  });
}
