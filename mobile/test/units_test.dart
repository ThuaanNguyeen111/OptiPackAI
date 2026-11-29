import 'package:flutter_test/flutter_test.dart';
import 'package:optipack_mobile/core/format/units.dart';
import 'package:optipack_mobile/features/shipping/shipment_detail_screen.dart';

void main() {
  test('AOFP-358: đổi mm ↔ cm, g ↔ kg; hiển thị cm/kg', () {
    expect(cmToMm(30), 300);
    expect(cmToMm(12.35), 124);
    expect(kgToG(0.3), 300);
    expect(mmToCm(356), 35.6);
    expect(gToKg(350), 0.35);
    expect(formatDimsCm(mmToCm(300), mmToCm(200), mmToCm(20)), '30 × 20 × 2 cm');
    expect(formatGAsKg(300), '0,3 kg');
  });

  test('AOFP-358: thùng 35 × 25 × 20 cm, cân 1,2 kg, hệ số 5000 → quy đổi 3,5 kg, tính cước 3,5 kg', () {
    final plan = {
      'parcels': [
        {
          'actualWeightKg': 1.2,
          'estimatedWeightG': 1100,
          'volumetricWeightG': 3500,
          'billableWeightG': 3500,
          'box': {
            'outerMm': {'lengthMm': 350, 'widthMm': 250, 'heightMm': 200},
          },
        },
      ],
    };
    final t = planTotals(plan);
    expect(t.actualKg, 1.2);
    expect(t.actualIsEstimate, isFalse);
    expect(t.volumetricKg, 3.5);
    expect(t.billableKg, 3.5);
    expect(t.boxSizes, ['35 × 25 × 20 cm']);
    expect(planWeightsLine(plan),
        'Nặng thật 1,2 kg · thùng 35 × 25 × 20 cm · tính phí ship theo 3,5 kg — thùng to so với hàng, phí tính theo kích thước');
  });
}
