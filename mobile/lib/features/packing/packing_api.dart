/// Lời gọi BE của trang Đóng gói, khớp `fe/src/api/packing-plan.api.ts`.
/// Mọi thao tác gửi `expected_version` của kế hoạch; BE trả 409 khi dữ liệu vừa bị người khác đổi.
library;

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../core/json.dart';
import '../../core/network/api_client.dart';
import '../../core/network/api_exception.dart';
import '../../shared/admin_kit.dart';
import '../offline/pending_action.dart';

class PackingApi {
  const PackingApi(this.api);

  final ApiClient api;

  String _path(String groupId, [String suffix = '']) =>
      '/order-groups/${Uri.encodeComponent(groupId)}/packing-plan$suffix';

  Future<List<Map<String, dynamic>>> listGroups([Map<String, dynamic> query = const {}]) async =>
      rowsOf(await api.get('/order-groups', query: query.isEmpty ? null : query));

  Future<Map<String, dynamic>> group(String id) async =>
      asMap(await api.get('/order-groups/${Uri.encodeComponent(id)}')) ??
      (throw const ApiException(message: 'Server không trả đủ dữ liệu nhóm đơn.'));

  /// `summaries`: số kiện theo kế hoạch. `groups`: người nhận, mã đơn sàn, món — để nhận ra nhóm.
  Future<({Map<String, Map<String, dynamic>> plans, Map<String, Map<String, dynamic>> groups})> summaries(
      List<String> ids) async {
    if (ids.isEmpty) return (plans: <String, Map<String, dynamic>>{}, groups: <String, Map<String, dynamic>>{});
    final res = await api.get('/packing-plans/summary', query: {'group_ids': ids.take(200).join(',')});
    Map<String, Map<String, dynamic>> byGroup(String key) =>
        {for (final s in rowsOf(asMap(res)?[key])) pickString(s, ['orderGroupId']): s};
    return (plans: byGroup('summaries'), groups: byGroup('groups'));
  }

  Future<Map<String, dynamic>?> labelCodes(String groupId) async =>
      asMap(await api.get('/documents/shipping-label/${Uri.encodeComponent(groupId)}/codes'));

  Future<Map<String, dynamic>?> plan(String groupId) async => asMap(asMap(await api.get(_path(groupId)))?['plan']);

  /// POST trả `{ plan }`.
  Future<Map<String, dynamic>> write(String groupId, String suffix, [Map<String, dynamic> body = const {}]) async =>
      _planOf(await api.post(_path(groupId, suffix), body: body));

  Map<String, dynamic> _planOf(Object? res) =>
      asMap(asMap(res)?['plan']) ?? (throw const ApiException(message: 'Máy chủ không trả kế hoạch đóng gói.'));

  Future<({Map<String, dynamic> plan, Map<String, dynamic> scan})> scan(
    String groupId,
    int parcelNo,
    Map<String, dynamic> body,
  ) async {
    final res = await api.post(_path(groupId, '/parcels/$parcelNo/scan'), body: body);
    return (plan: _planOf(res), scan: asMap(asMap(res)?['scan']) ?? const {});
  }

  /// Lần quét lưu lại khi mất mạng: cùng `client_event_id` nên BE không ghi trùng.
  PendingAction scanAction(String groupId, int parcelNo, Map<String, dynamic> body) => PendingAction(
        id: pickString(body, ['client_event_id']),
        kind: 'pack_scan',
        label: 'Quét ${pickString(body, ['code'])} vào kiện $parcelNo',
        path: _path(groupId, '/parcels/$parcelNo/scan'),
        body: body,
        createdAt: DateTime.now(),
      );

  /// AOFP-474 — PDF phiếu đơn hàng của 1 kiện (mỗi đơn trong kiện 1 tờ).
  static String slipPath(String groupId, int parcelNo) =>
      '/documents/packing-slip/${Uri.encodeComponent(groupId)}?parcel=$parcelNo';

  /// AOFP-474 — ghi nhận đã in phiếu (bỏ `parcelNo` = mọi kiện chờ niêm phong). Trả version mới của kế hoạch.
  Future<int> markSlipsPrinted(String groupId, int expectedVersion, [int? parcelNo]) async {
    final res = await api.post(_path(groupId, '/slips-printed'),
        body: {'expected_version': expectedVersion, 'parcel_no': ?parcelNo});
    return pickInt(asMap(asMap(res)?['plan']), ['version'], expectedVersion + 1);
  }

  Future<bool> pack(String groupId, int expectedVersion, List<Map<String, dynamic>> parcels) async {
    final res = await api.post(_path(groupId, '/pack'), body: {'expected_version': expectedVersion, 'parcels': parcels});
    return asMap(res)?['completed'] == true;
  }

  Future<Map<String, dynamic>> boxSources(String groupId) async =>
      asMap(await api.get(_path(groupId, '/box-sources'))) ?? const {};

  Future<List<Map<String, dynamic>>> replacementWarehouses(String groupId) async =>
      rowsOf(await api.get(_path(groupId, '/replacement-warehouses')));

  /// BE trả nhóm sau quyết định; có `customerConfirmation` nghĩa là còn chờ khách.
  Future<Map<String, dynamic>> decidePartial(String groupId, bool approve, int expectedVersion) async =>
      asMap(await api.post(
        '/order-groups/${Uri.encodeComponent(groupId)}/fulfillment/decide-partial',
        body: {'approve': approve, 'expected_version': expectedVersion},
      )) ??
      const {};

  Future<List<Map<String, dynamic>>> materials() async => rowsOf(await api.get('/packaging-materials'));

  Future<List<Map<String, dynamic>>> staff() async => rowsOf(await api.get('/packing/staff'), 'staff');

  Future<Map<String, dynamic>> settings() async => asMap(asMap(await api.get('/packing/settings'))?['settings']) ?? const {};

  Future<({Map<String, dynamic> plan, bool savedAsExample})> rateGuide(
    String groupId,
    int parcelNo,
    bool helpful,
    String comment,
  ) async {
    final res = await api.post(_path(groupId, '/parcels/$parcelNo/guide/rating'), body: {
      'helpful': helpful,
      if (comment.trim().isNotEmpty) 'comment': comment.trim(),
    });
    return (plan: _planOf(res), savedAsExample: asMap(res)?['savedAsExample'] == true);
  }

  /// AOFP-490 — góp ý chờ Admin duyệt; `box_choice` gửi kèm mã thùng đề xuất, gửi được cả khi chưa có hướng dẫn.
  Future<void> sendGuideFeedback(String groupId, int parcelNo, String topic, String comment, [String? boxCode]) async {
    await api.post(_path(groupId, '/parcels/$parcelNo/guide/feedback'), body: {
      'topic': topic,
      'comment': comment.trim(),
      if (topic == 'box_choice' && boxCode != null) 'suggested_box_code': boxCode,
    });
  }

  Future<Map<String, dynamic>?> guideTrace(String groupId, int parcelNo) async =>
      asMap(asMap(await api.get(_path(groupId, '/parcels/$parcelNo/guide/trace')))?['trace']);
}

final packingApiProvider = Provider<PackingApi>((ref) => PackingApi(ref.watch(apiClientProvider)));
