import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optipack_mobile/app/colors.dart';
import 'package:optipack_mobile/app/theme.dart';
import 'package:optipack_mobile/shared/status_colors.dart';
import 'package:optipack_mobile/shared/widgets.dart';

double _contrast(Color a, Color b) {
  final la = a.computeLuminance(), lb = b.computeLuminance();
  return (la > lb ? la + 0.05 : lb + 0.05) / (la > lb ? lb + 0.05 : la + 0.05);
}

void main() {
  tearDown(() => AppColors.dark = false);

  for (final dark in [false, true]) {
    test('chữ nhãn đủ tương phản 4,5 trên thẻ, nền ${dark ? 'tối' : 'sáng'}', () {
      AppColors.dark = dark;
      final colors = {
        for (final tone in StatusTone.values) tone.name: toneColor(tone),
        'primary': AppColors.primary,
        'express': AppColors.express,
        'inkSubtle': AppColors.inkSubtle,
      };
      final low = <String>[];
      for (final entry in colors.entries) {
        final background = Color.alphaBlend(entry.value.withValues(alpha: 0.14), AppColors.surface);
        final ratio = _contrast(AppColors.onTint(entry.value), background);
        if (ratio < 4.5) low.add('${entry.key} ${ratio.toStringAsFixed(2)}');
      }
      expect(low, isEmpty);
    });
  }

  testWidgets('Pill tô chữ và icon bằng màu đậm hơn của nhãn', (tester) async {
    await tester.pumpWidget(MaterialApp(
      theme: buildTheme(),
      home: Scaffold(body: Pill('Sắp trễ', AppColors.warning, icon: Icons.schedule)),
    ));
    final ink = AppColors.onTint(AppColors.warning);
    expect(tester.widget<Text>(find.text('Sắp trễ')).style?.color, ink);
    expect(tester.widget<Icon>(find.byIcon(Icons.schedule)).color, ink);
  });

  test('màu trạng thái theo bước, trạng thái lạ dùng màu trung tính', () {
    expect(groupStatusColor('picking'), AppColors.stagePick);
    expect(groupStatusColor('pending_approval'), AppColors.stagePack);
    expect(groupStatusColor('packed'), AppColors.stageShip);
    expect(groupStatusColor('partial_needs_review'), AppColors.warning);
    expect(shipmentStatusColor('delivery_failed'), AppColors.danger);
    expect(shipmentStatusColor('returning_to_warehouse'), AppColors.stageReturn);
    expect(orderStatusColor('delivered'), AppColors.good);
    expect(returnStatusColor('rejected'), AppColors.danger);
    expect(groupStatusColor('moi_la'), AppColors.inkMuted);
  });
}
