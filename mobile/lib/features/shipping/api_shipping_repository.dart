import '../../core/json.dart';
import '../../core/network/api_client.dart';
import '../../core/network/api_exception.dart';
import 'shipping_repository.dart';

String _short(String id) => id.length > 10 ? id.substring(id.length - 10) : id;

/// Một vận đơn của BE (`ShipmentResponse`) → [ShipmentView].
ShipmentView? parseShipment(Object? raw, {ShipmentView? previous}) {
  final m = asMap(raw);
  final id = pickString(m, ['id', '_id']);
  final status = ShipmentStatus.fromCode(pickString(m, ['status']));
  if (m == null || id.isEmpty || status == null) return null;
  final carrierCode = pickStringOrNull(m, ['carrierCode']);
  final failure = pickString(m, ['lastFailureReason']);
  final shipper = pickStringOrNull(m, ['shipperName']);
  return ShipmentView(
    id: id,
    code: pickString(m, ['shipmentCode'], id),
    groupShortId: _short(pickString(m, ['orderGroupId'])),
    groupId: pickString(m, ['orderGroupId']),
    recipientName: pickStringOrNull(m, ['recipientName']) ??
        previous?.recipientName ?? 'Nhóm ${_short(pickString(m, ['orderGroupId']))}',
    recipientPhone: pickStringOrNull(m, ['recipientPhone']) ?? previous?.recipientPhone,
    recipientAddress: pickStringOrNull(m, ['recipientAddress']) ?? previous?.recipientAddress,
    codVnd: previous?.codVnd ?? pickInt(m, ['recipientCodVnd']),
    nextAttemptAt: pickDate(m, ['nextAttemptNotBefore']),
    status: status,
    carrierName: pickString(m, ['carrierName'], carrierCode ?? ''),
    trackingCode: pickString(m, ['trackingCode'], pickString(m, ['shipmentCode'])),
    attempt: pickInt(m, ['attemptCount'], 1).clamp(1, 99),
    dueAt: pickDate(m, ['dueAt']),
    failureReason: FailureReason.values.where((r) => r.code == failure).firstOrNull,
    managedByCarrier: pickBool(m, ['carrierManaged']),
    version: pickInt(m, ['version']),
    shipperName: shipper,
    tripCode: pickStringOrNull(m, ['tripCode']),
    overdueFlag: pickBool(m, ['isOverdue']),
  );
}

ShipGroup parseShipGroup(Map<String, dynamic> row, {int parcelCount = 0, Map<String, dynamic>? summary}) {
  final id = pickString(row, ['id', '_id']);
  final names = row['recipientNames'] is List ? (row['recipientNames'] as List).join(', ') : '';
  final orders = summary?['orderNumbers'] is List ? (summary!['orderNumbers'] as List).join(', ') : '';
  return ShipGroup(
    id: id,
    shortId: _short(id),
    platform: pickString(row, ['platform']),
    recipientName: pickString(summary, ['recipientName'], names.isEmpty ? 'Người nhận' : names),
    address: orders.isEmpty ? '' : 'Đơn $orders',
    parcelCount: parcelCount,
    isExpress: row['orderPriority'] == 'express',
    deadline: pickDate(row, ['deliveryDeadline', 'packagingDeadline']),
    requiresExpressCarrier: pickBool(row, ['requiresExpressCarrier']),
  );
}

/// `?street=&ward_name=…` cho báo giá và so chi phí thùng.
Map<String, dynamic> locationQuery(ShipLocation? location) => {...?location?.toBody()};

/// Dòng đầu tiên dựng được địa chỉ; không có thì lấy lỗi để người dùng nhập tay (giống web).
RecipientDraft parseRecipientDraft(Object? raw) {
  final rows = [
    if (asMap(raw)?['recipients'] case final List list)
      for (final r in list) ?asMap(r),
  ];
  final ok = rows.where((r) => pickString(r, ['errorCode']).isEmpty).firstOrNull;
  final shown = ok ?? rows.firstOrNull;
  if (shown == null) return const RecipientDraft();
  return RecipientDraft(
    isDemo: pickBool(shown, ['isDemo']),
    error: ok != null ? null : pickStringOrNull(shown, ['errorMessage']),
    location: ShipLocation(
      street: pickString(ok, ['street']),
      wardName: pickString(ok, ['wardName']),
      provinceName: pickString(ok, ['provinceName']),
      phone: pickString(ok, ['phone']),
    ),
  );
}

/// Một dịch vụ của `GET /shipping/quote/:groupId` → [CarrierQuote]. Mã = `HÃNG|DỊCH_VỤ`.
CarrierQuote? parseQuote(Object? raw) {
  final m = asMap(raw);
  final carrier = pickString(m, ['carrierCode']);
  final service = pickString(m, ['serviceCode']);
  if (carrier.isEmpty || service.isEmpty) return null;
  final min = pickInt(m, ['etaMinDays']);
  final max = pickInt(m, ['etaMaxDays']);
  final reason = pickStringOrNull(m, ['unavailableReason']);
  return CarrierQuote(
    code: '$carrier|$service',
    name: pickString(m, ['carrierName'], carrier) + (m!['isSample'] == true ? ' (cước mẫu)' : ''),
    service: pickString(m, ['serviceName'], service),
    feeVnd: pickInt(m, ['totalCostVnd']),
    eta: max <= 0 ? 'Trong ngày' : (min == max ? '$max ngày' : '$min–$max ngày'),
    unavailableReason: reason == null || reason.isEmpty ? null : reason,
  );
}

/// Giao hàng gọi BE thật (`/shipping/quote`, `/shipments*`). Vận đơn gửi `expected_version`.
class ApiShippingRepository implements ShippingRepository {
  ApiShippingRepository({required this.api});

  final ApiClient api;

  final Map<String, ShipmentView> _known = {};

  Future<T> _guard<T>(Future<T> Function() call) async {
    try {
      return await call();
    } on ApiException catch (e) {
      throw ShippingException(e.message, code: e.errorCode);
    }
  }

  ShipmentView _keep(Object? raw, {ShipmentView? previous}) {
    final v = parseShipment(raw, previous: previous);
    if (v == null) throw const ShippingException('Máy chủ trả vận đơn không đọc được.');
    return _known[v.id] = v;
  }

  Future<int> _version(String id) async =>
      _known[id]?.version ?? _keep(await api.get('/shipments/${Uri.encodeComponent(id)}')).version;

  @override
  Future<List<ShipGroup>> readyToShip() => _guard(() async {
        final raw = await api.get('/order-groups', query: {'fulfillment_status': 'packed', 'limit': 50});
        final rows = [
          if (raw is List)
            for (final r in raw) ?asMap(r),
        ];
        if (rows.isEmpty) return const <ShipGroup>[];
        final ids = [for (final r in rows) pickString(r, ['id', '_id'])];
        final summary = asMap(await api.get('/packing-plans/summary', query: {'group_ids': ids.join(',')}));
        final parcels = <String, int>{
          for (final s in (summary?['summaries'] as List? ?? const []))
            pickString(asMap(s), ['orderGroupId']): pickInt(asMap(s), ['parcels']),
        };
        final info = <String, Map<String, dynamic>>{
          for (final m in [for (final g in (summary?['groups'] as List? ?? const [])) ?asMap(g)])
            pickString(m, ['orderGroupId']): m,
        };
        return [
          for (final r in rows)
            if (pickStringOrNull(r, ['id', '_id']) case final id?)
              parseShipGroup(r, parcelCount: parcels[id] ?? 0, summary: info[id]),
        ];
      });

  @override
  Future<RecipientDraft> recipient(String groupId) => _guard(() async =>
      parseRecipientDraft(await api.get('/shipping/recipients/${Uri.encodeComponent(groupId)}')));

  @override
  Future<List<CarrierQuote>> quote(String groupId, {ShipLocation? location}) => _guard(() async {
        final raw = asMap(await api.get('/shipping/quote/${Uri.encodeComponent(groupId)}',
            query: locationQuery(location)));
        return [
          for (final q in (raw?['quotes'] as List? ?? const [])) ?parseQuote(q),
        ];
      });

  @override
  Future<ShipmentView> create(String groupId, String? carrierCode, {String? note, ShipLocation? location}) =>
      _guard(() async {
        final parts = carrierCode?.split('|');
        if (parts != null && (parts.length != 2 || parts.any((part) => part.trim().isEmpty))) {
          throw const ShippingException('Chọn hãng và dịch vụ giao hàng.');
        }
        return _keep(await api.post('/shipments', body: {
          'order_group_id': groupId,
          if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
          if (parts != null) ...{'carrier_code': parts[0], 'service_code': parts[1]},
          if (parts != null && location != null && !location.isEmpty) 'to_location': location.toBody(),
        }));
      });

  @override
  Future<List<ShipmentView>> shipments() => _guard(() async {
        final raw = asMap(await api.get('/shipments', query: {'limit': 100}));
        final list = [
          for (final r in (raw?['items'] as List? ?? const [])) ?parseShipment(r),
        ];
        for (final v in list) {
          if ((_known[v.id]?.version ?? -1) <= v.version) _known[v.id] = v;
        }
        // Việc còn mở lên trước; đã xong thì để cuối.
        return [...list.where((v) => !v.status.isFinal), ...list.where((v) => v.status.isFinal)];
      });

  Future<ShipmentView> _act(String id, String action, Map<String, dynamic> extra) => _guard(() async {
        try {
          final version = await _version(id);
          return _keep(await api.post('/shipments/${Uri.encodeComponent(id)}/$action', body: {
            'expected_version': version,
            ...extra,
          }), previous: _known[id]);
        } on ApiException catch (e) {
          if (e.isConflict) _known.remove(id);
          rethrow;
        }
      });

  @override
  Future<ShipmentView> deliver(String id, {List<String> photoUrls = const []}) =>
      _act(id, 'deliver', {if (photoUrls.isNotEmpty) 'photo_urls': photoUrls});

  @override
  Future<ShipmentView> fail(String id, FailureReason reason, {String? note, List<String> photoUrls = const [], DateTime? rescheduleAt}) =>
      _act(id, 'fail', {
        'reason_code': reason.code,
        if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
        if (photoUrls.isNotEmpty) 'photo_urls': photoUrls,
        if (rescheduleAt != null) 'reschedule_at': rescheduleAt.toUtc().toIso8601String(),
      });

  @override
  Future<ShipmentView> retry(String id, {String? overrideReason}) => _act(id, 'retry', {
        if (overrideReason != null && overrideReason.trim().isNotEmpty) 'override_reason': overrideReason.trim(),
      });

}
