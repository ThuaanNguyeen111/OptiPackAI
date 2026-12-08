enum ShipmentStatus {
  awaitingPickup('awaiting_pickup', 'Chờ hãng lấy hàng'),
  inTransit('in_transit', 'Đang trung chuyển'),
  outForDelivery('out_for_delivery', 'Đang giao'),
  deliveryFailed('delivery_failed', 'Giao thất bại'),
  returningToWarehouse('returning_to_warehouse', 'Đang hoàn về kho'),
  delivered('delivered', 'Đã giao'),
  returnedToWarehouse('returned_to_warehouse', 'Đã về kho'),
  cancelled('cancelled', 'Đã huỷ ở hãng');

  const ShipmentStatus(this.code, this.label);

  /// Giá trị `status` của BE.
  final String code;
  final String label;

  static ShipmentStatus? fromCode(String code) =>
      ShipmentStatus.values.where((s) => s.code == code).firstOrNull;

  bool get isFinal => this == delivered || this == returnedToWarehouse || this == cancelled;
}

/// Khớp `DELIVERY_FAILURE_REASONS` của BE.
enum FailureReason {
  customerUnreachable('customer_unreachable', 'Không liên lạc được khách'),
  customerRescheduled('customer_rescheduled', 'Khách hẹn lại'),
  wrongAddress('wrong_address', 'Sai địa chỉ'),
  areaInaccessible('area_inaccessible', 'Không vào được khu vực'),
  customerRefused('customer_refused', 'Khách từ chối nhận'),
  other('other', 'Khác (bắt buộc ghi chú)');

  const FailureReason(this.code, this.label);
  final String code;
  final String label;
}

const maxDeliveryAttempts = 2;

/// Luật của BE: thất bại lần thứ 2, hoặc khách từ chối nhận, thì **tự chuyển hoàn về kho**
/// (shipper không có nút hoàn sớm). Còn lại ở trạng thái "giao thất bại" để giao lại.
ShipmentStatus statusAfterFailure({required int attempt, required FailureReason reason}) {
  if (reason == FailureReason.customerRefused || attempt >= maxDeliveryAttempts) {
    return ShipmentStatus.returningToWarehouse;
  }
  return ShipmentStatus.deliveryFailed;
}

class ShipGroup {
  const ShipGroup({
    required this.id,
    required this.shortId,
    required this.platform,
    required this.recipientName,
    required this.address,
    required this.parcelCount,
    this.isExpress = false,
    this.deadline,
    this.requiresExpressCarrier = false,
  });

  final String id;
  final String shortId;
  final String platform;
  final String recipientName;
  final String address;
  final int parcelCount;
  final bool isExpress;
  final DateTime? deadline;

  final bool requiresExpressCarrier;
  bool get marketplacePickup => platform.toLowerCase() == 'tiki';
  bool get needsCarrierChoice => !requiresExpressCarrier && !marketplacePickup;
}

class CarrierQuote {
  const CarrierQuote({
    required this.code,
    required this.name,
    required this.service,
    required this.feeVnd,
    required this.eta,
    this.unavailableReason,
  });

  final String code;
  final String name;
  final String service;
  final int feeVnd;
  final String eta;

  /// Hãng không báo giá được (VD địa chỉ không hợp lệ) → không chọn được.
  final String? unavailableReason;
}

class ShipmentView {
  const ShipmentView({
    required this.id,
    required this.code,
    required this.groupShortId,
    required this.recipientName,
    required this.status,
    required this.carrierName,
    required this.trackingCode,
    this.groupId = '',
    this.attempt = 1,
    this.dueAt,
    this.failureReason,
    this.managedByCarrier = false,
    this.version = 0,
    this.recipientPhone,
    this.recipientAddress,
    this.codVnd = 0,
    this.nextAttemptAt,
    this.shipperName,
    this.tripCode,
    this.overdueFlag = false,
  });

  final String id;
  final String code;
  final String groupShortId;
  final String recipientName;
  final ShipmentStatus status;
  final String carrierName;
  final String trackingCode;

  final String groupId;
  final int attempt;
  final DateTime? dueAt;
  final FailureReason? failureReason;

  /// Vận đơn API như GHN và Ahamove nhận trạng thái từ hãng.
  final bool managedByCarrier;

  /// `version` của vận đơn: gửi làm `expected_version`.
  final int version;

  /// AOFP-336 — người nhận để shipper gọi / tìm đường, và tiền phải thu (0 = đã trả trước).
  final String? recipientPhone;
  final String? recipientAddress;
  final int codVnd;

  /// Sau giao thất bại: chưa tới giờ này mà giao lại thì phải nêu lý do (`override_reason`).
  final DateTime? nextAttemptAt;

  /// Còn phải chờ tới [nextAttemptAt] mới được giao lại (theo [now]).
  bool retryTooEarly(DateTime now) => nextAttemptAt != null && now.isBefore(nextAttemptAt!);

  final String? shipperName;
  final String? tripCode;
  final bool overdueFlag;

  /// Giống `isShipmentDeliveryOverdue` của web, thêm cờ BE đã đánh dấu.
  bool isOverdueAt(DateTime now) =>
      !status.isFinal && (overdueFlag || (dueAt != null && dueAt!.isBefore(now)));

  bool get canRetry => status == ShipmentStatus.deliveryFailed && attempt < maxDeliveryAttempts;

  ShipmentView copyWith({ShipmentStatus? status, int? attempt, FailureReason? failureReason}) => ShipmentView(
        id: id,
        code: code,
        groupShortId: groupShortId,
        recipientName: recipientName,
        status: status ?? this.status,
        carrierName: carrierName,
        trackingCode: trackingCode,
        groupId: groupId,
        attempt: attempt ?? this.attempt,
        dueAt: dueAt,
        failureReason: failureReason ?? this.failureReason,
        managedByCarrier: managedByCarrier,
        version: version,
        recipientPhone: recipientPhone,
        recipientAddress: recipientAddress,
        codVnd: codVnd,
        nextAttemptAt: nextAttemptAt,
        shipperName: shipperName,
        tripCode: tripCode,
        overdueFlag: overdueFlag,
      );
}

/// Địa chỉ người nhận gửi hãng (`to_location`). Ô trống thì không gửi.
class ShipLocation {
  const ShipLocation({this.street = '', this.wardName = '', this.provinceName = '', this.phone = ''});
  final String street;
  final String wardName;
  final String provinceName;
  final String phone;

  Map<String, String> toBody() => {
        if (street.trim().isNotEmpty) 'street': street.trim(),
        if (wardName.trim().isNotEmpty) 'ward_name': wardName.trim(),
        if (provinceName.trim().isNotEmpty) 'province_name': provinceName.trim(),
        if (phone.trim().isNotEmpty) 'phone': phone.trim(),
      };

  bool get isEmpty => toBody().isEmpty;
}

/// Địa chỉ BE sẽ gửi hãng (`GET /shipping/recipients/:groupId`).
class RecipientDraft {
  const RecipientDraft({this.location = const ShipLocation(), this.isDemo = false, this.error});
  final ShipLocation location;

  /// Đơn bị che dữ liệu: BE dùng địa chỉ mô phỏng.
  final bool isDemo;

  /// BE chưa dựng được địa chỉ → người dùng nhập tay.
  final String? error;
}

class ShippingException implements Exception {
  const ShippingException(this.message, {this.code});
  final String message;
  final String? code;
  @override
  String toString() => message;
}

abstract class ShippingRepository {
  Future<List<ShipGroup>> readyToShip();
  Future<List<CarrierQuote>> quote(String groupId, {ShipLocation? location});
  /// [carrierCode] = `HÃNG|DỊCH_VỤ`. Hỏa tốc và Tiki để trống để backend chọn cách giao.
  Future<ShipmentView> create(String groupId, String? carrierCode, {String? note, ShipLocation? location});
  Future<RecipientDraft> recipient(String groupId);
  Future<List<ShipmentView>> shipments();
  Future<ShipmentView> deliver(String id, {List<String> photoUrls = const []});
  Future<ShipmentView> fail(String id, FailureReason reason, {String? note, List<String> photoUrls = const [], DateTime? rescheduleAt});
  /// [overrideReason] bắt buộc khi giao lại sớm hơn [ShipmentView.nextAttemptAt].
  Future<ShipmentView> retry(String id, {String? overrideReason});

}

class MockShippingRepository implements ShippingRepository {
  MockShippingRepository() {
    final now = DateTime.now();
    _ready = [
      ShipGroup(
        id: 'sg1',
        shortId: '6ae76ee49b',
        platform: 'aurelle',
        recipientName: 'Nguyễn Văn An',
        address: '47/10 Nguyễn Văn Đậu, Phường Gia Định, TP Hồ Chí Minh',
        parcelCount: 2,
        isExpress: true,
        requiresExpressCarrier: true,
        deadline: now.add(const Duration(hours: 2)),
      ),
      const ShipGroup(
        id: 'sg2',
        shortId: '9c01ab33d2',
        platform: 'lazada',
        recipientName: 'T**h',
        address: 'Phường Long Bình, TP Hồ Chí Minh',
        parcelCount: 1,
      ),
    ];
    _shipments = [
      ShipmentView(
        id: 'ship40',
        code: 'SHP-261109-000040',
        groupShortId: '5d2e8b1f07',
        recipientName: 'Phạm Minh Đức',
        status: ShipmentStatus.outForDelivery,
        carrierName: 'Ahamove',
        trackingCode: 'SHP-261109-000040',
        dueAt: now.add(const Duration(minutes: 50)),
        managedByCarrier: true,
      ),
      ShipmentView(
        id: 'ship41',
        code: 'SHP-261109-000041',
        groupShortId: '7f3a1c9e00',
        recipientName: 'Lê Thị Bích',
        status: ShipmentStatus.outForDelivery,
        carrierName: 'Tiki',
        trackingCode: 'TIKI88K7P',
        dueAt: now.subtract(const Duration(minutes: 18)),
      ),
      const ShipmentView(
        id: 'ship42',
        code: 'SHP-261109-000042',
        groupShortId: '2b9d4e7a11',
        recipientName: 'Trần Quốc Cường',
        status: ShipmentStatus.deliveryFailed,
        carrierName: 'Tiki',
        trackingCode: 'TIKI88K9Q',
        failureReason: FailureReason.customerUnreachable,
      ),
    ];
  }

  late List<ShipGroup> _ready;
  late List<ShipmentView> _shipments;
  var _seq = 43;

  Future<void> _latency() => Future<void>.delayed(const Duration(milliseconds: 200));

  ShipmentView _get(String id) => _shipments.firstWhere(
        (s) => s.id == id,
        orElse: () => throw const ShippingException('Không tìm thấy vận đơn.', code: 'SHP_NOT_FOUND'),
      );

  void _set(ShipmentView v) {
    _shipments = [for (final s in _shipments) s.id == v.id ? v : s];
  }

  @override
  Future<List<ShipGroup>> readyToShip() async {
    await _latency();
    return List.unmodifiable(_ready);
  }

  @override
  Future<RecipientDraft> recipient(String groupId) async {
    await _latency();
    return const RecipientDraft();
  }

  @override
  Future<List<CarrierQuote>> quote(String groupId, {ShipLocation? location}) async {
    await _latency();
    final group = _ready.firstWhere((g) => g.id == groupId);
    if (group.marketplacePickup) return const [];
    return group.requiresExpressCarrier
        ? const [CarrierQuote(code: 'AHAMOVE|BIKE', name: 'Ahamove', service: 'Xe máy', feeVnd: 28000, eta: 'Trong ngày')]
        : const [CarrierQuote(code: 'GHN|LIGHT', name: 'GHN', service: 'Hàng nhẹ', feeVnd: 20900, eta: 'Giao trong ngày')];
  }

  @override
  Future<ShipmentView> create(String groupId, String? carrierCode, {String? note, ShipLocation? location}) async {
    await _latency();
    final group = _ready.firstWhere(
      (g) => g.id == groupId,
      orElse: () => throw const ShippingException('Nhóm đơn không còn ở bước chờ giao.', code: 'SHP_GROUP_NOT_PACKED'),
    );
    if (group.needsCarrierChoice && carrierCode == null) {
      throw const ShippingException('Chọn hãng và dịch vụ giao hàng.', code: 'SHP_CARRIER_REQUIRED');
    }
    final carrier = group.marketplacePickup ? 'Tiki' : (carrierCode ?? 'AHAMOVE|BIKE').split('|').first;
    final n = _seq++;
    final v = ShipmentView(
      id: 'ship$n',
      code: 'SHP-261109-${n.toString().padLeft(6, '0')}',
      groupShortId: group.shortId,
      recipientName: group.recipientName,
      groupId: groupId,
      status: group.marketplacePickup ? ShipmentStatus.outForDelivery : ShipmentStatus.awaitingPickup,
      carrierName: carrier,
      managedByCarrier: !group.marketplacePickup,
      trackingCode: 'OPK-${n.toString().padLeft(10, '0')}',
    );
    _ready = [for (final g in _ready) if (g.id != groupId) g];
    _shipments = [v, ..._shipments];
    return v;
  }

  @override
  Future<List<ShipmentView>> shipments() async {
    await _latency();
    return List.unmodifiable(_shipments);
  }

  @override
  Future<ShipmentView> deliver(String id, {List<String> photoUrls = const []}) async {
    await _latency();
    final s = _manualShipment(id);
    if (s.status != ShipmentStatus.outForDelivery) {
      throw const ShippingException('Vận đơn không ở trạng thái đang giao.', code: 'SHP_INVALID_TRANSITION');
    }
    final v = s.copyWith(status: ShipmentStatus.delivered);
    _set(v);
    return v;
  }

  @override
  Future<ShipmentView> fail(String id, FailureReason reason, {String? note, List<String> photoUrls = const [], DateTime? rescheduleAt}) async {
    await _latency();
    final s = _manualShipment(id);
    if (s.status != ShipmentStatus.outForDelivery) {
      throw const ShippingException('Vận đơn không ở trạng thái đang giao.', code: 'SHP_INVALID_TRANSITION');
    }
    if (reason == FailureReason.other && (note == null || note.trim().isEmpty)) {
      throw const ShippingException('Lý do "Khác" bắt buộc ghi chú.', code: 'SHP_FAIL_NOTE_REQUIRED');
    }
    final v = s.copyWith(
      status: statusAfterFailure(attempt: s.attempt, reason: reason),
      failureReason: reason,
    );
    _set(v);
    return v;
  }

  ShipmentView _manualShipment(String id) {
    final shipment = _get(id);
    if (shipment.managedByCarrier) {
      throw const ShippingException('Vận đơn do hãng cập nhật trạng thái.', code: 'SHP_MANAGED_BY_CARRIER');
    }
    return shipment;
  }

  @override
  Future<ShipmentView> retry(String id, {String? overrideReason}) async {
    await _latency();
    final s = _manualShipment(id);
    if (!s.canRetry) {
      throw const ShippingException('Không giao lại được (đã đủ lần giao hoặc đang hoàn về).', code: 'SHP_RETRY_NOT_ALLOWED');
    }
    final v = s.copyWith(status: ShipmentStatus.outForDelivery, attempt: s.attempt + 1);
    _set(v);
    return v;
  }
}
