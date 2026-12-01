/// Màu nhãn trạng thái theo bước xử lý, chép từ web `fe/src/lib/stage-colors.ts`.
/// Sửa bảng ở web thì sửa cả ở đây. Trạng thái lạ dùng màu trung tính.
library;

import 'package:flutter/material.dart';

import '../app/colors.dart';

enum StatusTone { pick, pack, ship, returns, danger, warning, success, neutral }

Color toneColor(StatusTone tone) => switch (tone) {
      StatusTone.pick => AppColors.stagePick,
      StatusTone.pack => AppColors.stagePack,
      StatusTone.ship => AppColors.stageShip,
      StatusTone.returns => AppColors.stageReturn,
      StatusTone.danger => AppColors.danger,
      StatusTone.warning => AppColors.warning,
      StatusTone.success => AppColors.good,
      StatusTone.neutral => AppColors.inkMuted,
    };

const groupStatusTones = <String, StatusTone>{
  'awaiting_packaging': StatusTone.pick,
  'picking': StatusTone.pick,
  'partial_needs_review': StatusTone.warning,
  'picked': StatusTone.pack,
  'pending_approval': StatusTone.pack,
  'approved_for_packing': StatusTone.pack,
  'packed': StatusTone.ship,
  'shipped': StatusTone.ship,
  'delivered': StatusTone.success,
  'returning': StatusTone.returns,
  'returned': StatusTone.returns,
  'canceled': StatusTone.neutral,
};

const shipmentStatusTones = <String, StatusTone>{
  'packed': StatusTone.ship,
  'awaiting_pickup': StatusTone.ship,
  'in_transit': StatusTone.ship,
  'out_for_delivery': StatusTone.ship,
  'delivered': StatusTone.success,
  'delivery_failed': StatusTone.danger,
  'returning_to_warehouse': StatusTone.returns,
  'returned_to_warehouse': StatusTone.returns,
  'cancelled': StatusTone.neutral,
};

const returnStatusTones = <String, StatusTone>{
  'requested': StatusTone.returns,
  'awaiting_receipt': StatusTone.returns,
  'received': StatusTone.returns,
  'closed': StatusTone.success,
  'rejected': StatusTone.danger,
  'canceled': StatusTone.neutral,
};

const orderStatusTones = <String, StatusTone>{
  'unpaid': StatusTone.warning,
  'pending': StatusTone.pick,
  'topack': StatusTone.pick,
  'packed': StatusTone.pack,
  'toship': StatusTone.ship,
  'ready_to_ship': StatusTone.ship,
  'shipped': StatusTone.ship,
  'delivered': StatusTone.success,
  'canceled': StatusTone.danger,
  'failed': StatusTone.danger,
  'lost': StatusTone.danger,
  'lost_by_3pl': StatusTone.danger,
  'damaged_by_3pl': StatusTone.danger,
  'failed_delivery': StatusTone.danger,
  'shipped_back_failed': StatusTone.danger,
  'package_scrapped': StatusTone.danger,
  'returned': StatusTone.returns,
  'shipped_back': StatusTone.returns,
  'shipped_back_success': StatusTone.returns,
};

Color _of(Map<String, StatusTone> table, String status) => toneColor(table[status] ?? StatusTone.neutral);

Color groupStatusColor(String status) => _of(groupStatusTones, status);
Color shipmentStatusColor(String status) => _of(shipmentStatusTones, status);
Color returnStatusColor(String status) => _of(returnStatusTones, status);
Color orderStatusColor(String status) => _of(orderStatusTones, status);
