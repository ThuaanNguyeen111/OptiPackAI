import { UserRole } from '@/features/auth/auth-models';
import { nativeRouteFor } from '@/features/notifications/notification-nav';
import { Outbox } from '@/features/picking/pick-outbox';
import { RETURN_TABS, followReturnTab, returnActions, readReturnList, tabForStatus } from '@/features/returns/returns-model';
import { findShipment, looksLikeGroupCode, pickupSlots, readShipmentList, retryNeedsReason, shipmentActions, shippingStepFor } from '@/features/shipping/shipping-model';
import type { PickGroup } from '@/features/picking/picking-model';
import {
  draftFor,
  inspectLines,
  missingBins,
  otherBinMessage,
  packagingInput,
  preferredReturnBin,
  receiveKey,
  type ReceiveWrite,
} from '@/features/warehouse-returns/warehouse-returns-model';
import { ApiError } from '@/lib/api/api-error';
import type { StockOverview } from '@/features/stock/stock-model';
import { mapReturnRequest, type ReturnRequest } from '@optipack/ops-core/returns';
import { mapShipment, type Shipment } from '@optipack/ops-core/shipments';

jest.mock('@/features/auth/auth-store', () => ({ api: {}, authStore: { getState: () => ({}) }, useAuth: jest.fn() }));

const shipment = (patch: Record<string, unknown>): Shipment => mapShipment({
  id: 'a'.repeat(24),
  shipmentCode: 'SHP-1',
  trackingCode: 'SHP-0001',
  orderGroupCode: 'NG-1',
  status: 'out_for_delivery',
  version: 3,
  carrierParcels: [{ parcelNo: 1, carrierOrderCode: 'GHN123' }],
  ...patch,
}) as Shipment;

const slip = (patch: Record<string, unknown>): ReturnRequest => mapReturnRequest({
  id: 'b'.repeat(24),
  rmaCode: 'RMA-1',
  status: 'requested',
  type: 'return_refund',
  version: 2,
  items: [{ sellerSku: 'AO-1', quantity: 2 }, { sellerSku: 'QUAN-1', quantity: 1 }],
  ...patch,
}) as ReturnRequest;

describe('Giao hàng', () => {
  it('quét mã nhóm: mã NG-… hoặc id 24 ký tự trên phiếu đơn hàng là mã nhóm; mã hãng thì không', () => {
    expect(looksLikeGroupCode('NG-261217-AF0ED6E558')).toBe(true);
    expect(looksLikeGroupCode(' 675a1b2c3d4e5f6a7b8c9d0e ')).toBe(true);
    expect(looksLikeGroupCode('GHN123')).toBe(false);
    expect(looksLikeGroupCode('SHP-0001')).toBe(false);
  });

  it('quét mã nhóm: có vận đơn thì mở vận đơn (in nhãn), đóng gói xong thì tạo vận đơn, chưa xong thì nói nhóm đang ở đâu', () => {
    const group = (status: string) => ({ id: 'g'.repeat(24), code: 'NG-1', status }) as PickGroup;
    expect(shippingStepFor(group('shipped'), [shipment({ status: 'cancelled', id: 'c'.repeat(24) }), shipment({})])).toEqual({ kind: 'shipment', id: 'a'.repeat(24) });
    expect(shippingStepFor(group('packed'), [])).toEqual({ kind: 'create', groupId: 'g'.repeat(24) });
    expect(shippingStepFor(group('packed'), [shipment({ status: 'cancelled' })])).toEqual({ kind: 'create', groupId: 'g'.repeat(24) });
    const wait = shippingStepFor(group('approved_for_packing'), []);
    expect(wait).toMatchObject({ kind: 'wait' });
    expect(wait.kind === 'wait' && wait.text).toContain('Đang đóng gói');
    expect(shippingStepFor(group('canceled'), [])).toMatchObject({ kind: 'wait', text: expect.stringContaining('đã huỷ') });
  });

  it('thao tác theo trạng thái + vai trò; hãng quản lý (GHN) không bấm giao tay', () => {
    const coordinator = UserRole.SHIPPING_COORDINATOR;
    expect(shipmentActions(shipment({}), coordinator)).toEqual(['deliver', 'fail']);
    expect(shipmentActions(shipment({ carrierManaged: true }), coordinator)).toEqual(['sync']);
    expect(shipmentActions(shipment({ status: 'delivery_failed' }), coordinator)).toEqual(['retry']);
    expect(shipmentActions(shipment({ status: 'awaiting_pickup' }), coordinator)).toEqual(['pickup']);
    expect(shipmentActions(shipment({ status: 'delivered', carrierManaged: true }), coordinator)).toEqual([]);
    // Nhận hàng hoàn theo @Roles của BE: kho + Admin, không phải điều phối.
    expect(shipmentActions(shipment({ status: 'returning_to_warehouse' }), coordinator)).toEqual([]);
    expect(shipmentActions(shipment({ status: 'returning_to_warehouse' }), UserRole.WAREHOUSE_STAFF)).toEqual(['receiveReturn']);
    expect(shipmentActions(shipment({}), UserRole.STORE_OWNER)).toEqual([]);
  });

  it('giao lại trước khoảng chờ thì phải ghi lý do', () => {
    const now = Date.parse('2026-12-17T10:00:00Z');
    expect(retryNeedsReason({ nextAttemptNotBefore: '2026-12-17T12:00:00Z' }, now)).toBe(true);
    expect(retryNeedsReason({ nextAttemptNotBefore: '2026-12-17T09:00:00Z' }, now)).toBe(false);
    expect(retryNeedsReason({ nextAttemptNotBefore: null }, now)).toBe(false);
  });

  it('mã quét khớp SHP, mã nhóm, mã hãng của kiện; danh sách đọc được cả mảng và { items }', () => {
    const rows = readShipmentList({ items: [{ id: 'a'.repeat(24), trackingCode: 'SHP-0001', orderGroupCode: 'NG-1', carrierParcels: [{ carrierOrderCode: 'GHN123' }] }] });
    expect(findShipment(rows, ' ghn123 ')?.trackingCode).toBe('SHP-0001');
    expect(findShipment(rows, 'ng-1')).not.toBeNull();
    expect(findShipment(rows, 'KHAC')).toBeNull();
    expect(readShipmentList([{ id: 'c'.repeat(24) }, { nope: 1 }])).toHaveLength(1);
    expect(() => readShipmentList({ items: 'x' })).toThrow(ApiError);
  });

  it('mốc hẹn lấy hàng chỉ ở tương lai (cách ≥30 phút)', () => {
    const labels = pickupSlots(new Date(2026, 11, 17, 15, 40)).map((slot) => slot.label);
    expect(labels).toEqual(['Hôm nay 17:00', 'Mai 9:00', 'Mai 14:00']);
  });
});

describe('Trả hàng', () => {
  it('duyệt/từ chối/hủy chỉ chủ shop + Admin; kho thấy nút sang màn nhận hàng', () => {
    expect(returnActions(slip({}), UserRole.STORE_OWNER)).toEqual(['approve', 'reject']);
    expect(returnActions(slip({}), UserRole.SHIPPING_COORDINATOR)).toEqual([]);
    expect(returnActions(slip({ status: 'awaiting_receipt' }), UserRole.ADMIN)).toEqual(['cancel', 'warehouse']);
    expect(returnActions(slip({ status: 'awaiting_receipt' }), UserRole.WAREHOUSE_STAFF)).toEqual(['warehouse']);
    expect(returnActions(slip({ status: 'closed', type: 'exchange', replacementStatus: 'failed' }), UserRole.STORE_OWNER)).toEqual(['replacement']);
  });

  it('có tab Hãng đang hoàn về; xử lý phiếu xong danh sách sang tab trạng thái mới (đọc một lần)', () => {
    expect(RETURN_TABS.map((tab) => tab.value)).toContain('carrier_returning');
    expect(tabForStatus('awaiting_receipt')).toBe('awaiting_receipt');
    expect(tabForStatus('la_la')).toBe('all');
    followReturnTab.set('rejected');
    expect(followReturnTab.take()).toBe('rejected');
    expect(followReturnTab.take()).toBeNull();
  });

  it('đọc { items, total } của GET /returns', () => {
    expect(readReturnList({ items: [{ id: 'b'.repeat(24) }], total: 7 })).toMatchObject({ total: 7, items: [{ id: 'b'.repeat(24) }] });
  });
});

describe('Hàng hoàn về kho', () => {
  it('gợi ý ô đang chứa SKU trong kho đã chọn, ưu tiên ô nhiều tồn còn hoạt động', () => {
    const warehouse = { id: 'a'.repeat(24), name: 'Kho A', code: 'KA' };
    const active = { id: 'b'.repeat(24), code: 'A-01', zoneId: 'd'.repeat(24), capacity: 50, active: true, occupancy: 'in_use' as const, quantity: 4 };
    const inactive = { ...active, id: 'c'.repeat(24), code: 'A-02', active: false, quantity: 20 };
    const item = { id: 'e'.repeat(24), binId: active.id, binCode: active.code, sku: 'AO-1', masterSku: '', platform: '', shop: '', quantity: 4, minQuantity: null };
    const stock: StockOverview = { warehouse, bins: [active, inactive], zones: [], items: [item, { ...item, binId: inactive.id, quantity: 20 }] };
    expect(preferredReturnBin('ao-1', stock)).toEqual({ warehouseId: warehouse.id, id: active.id, code: active.code });
    expect(preferredReturnBin('QUAN-1', stock)).toBeNull();
  });

  it('kiểm vật tư hoàn như web: dùng lại phải gỡ nhãn, loại bỏ không cần, gửi đúng kho', () => {
    const warehouseId = 'a'.repeat(24);
    const draft = { code: 'ctn-009', quantity: '2', usable: true, labelRemoved: false };
    expect(() => packagingInput(draft, warehouseId)).toThrow(/gỡ nhãn/);
    expect(() => packagingInput({ ...draft, quantity: '0' }, warehouseId)).toThrow(/số lượng/);
    expect(packagingInput({ ...draft, labelRemoved: true }, warehouseId)).toEqual([{ material_code: 'CTN-009', quantity: 2, grade: 'A', old_label_removed: true, warehouse_id: warehouseId }]);
    expect(packagingInput({ ...draft, usable: false }, warehouseId)).toEqual([{ material_code: 'CTN-009', quantity: 2, grade: 'C', warehouse_id: warehouseId }]);
    expect(packagingInput({ ...draft, code: '' }, undefined)).toEqual([]);
  });

  it('nhập lại ô phải có ô; loại bỏ không gửi ô', () => {
    const lines = draftFor(slip({ status: 'received' }));
    expect(missingBins(lines)).toEqual(['AO-1', 'QUAN-1']);
    const bin = { warehouseId: 'w'.repeat(24), id: 'd'.repeat(24), code: 'A-01' };
    const ready = [{ ...lines[0], bin }, { ...lines[1], result: 'discard' as const }];
    expect(missingBins(ready)).toEqual([]);
    expect(inspectLines(ready, true)).toEqual([
      { seller_sku: 'AO-1', quantity: 2, result: 'restock', warehouse_id: bin.warehouseId, bin_location_id: bin.id, confirm_other_bin: true },
      { seller_sku: 'QUAN-1', quantity: 1, result: 'discard' },
    ]);
  });

  it('SKU đã ở ô khác → câu hỏi xác nhận kèm mã ô; lỗi khác → null', () => {
    const err = new ApiError('x', { status: 409, errorCode: 'WH_SKU_IN_OTHER_BIN', details: { binCodes: ['B-02'] } });
    expect(otherBinMessage(err)).toBe('SKU này đã nằm ở ô khác (B-02). Vẫn nhập vào ô đã chọn?');
    expect(otherBinMessage(new ApiError('x', { status: 409, errorCode: 'RMA_STATE_CONFLICT' }))).toBeNull();
  });

  it('nhận hàng khi mất mạng: giữ lại, gửi khi có mạng; gửi trùng bị BE từ chối thì giữ lỗi cho người xem', async () => {
    const values = new Map<string, string>();
    const storage = {
      getAllKeys: async () => [...values.keys()],
      multiGet: async (keys: readonly string[]) => keys.map((key) => [key, values.get(key) ?? null] as const),
      setItem: async (key: string, value: string) => { values.set(key, value); },
      removeItem: async (key: string) => { values.delete(key); },
    };
    const queue = new Outbox<ReceiveWrite>(storage, 'test', 'receive', receiveKey);
    const write: ReceiveWrite = { groupId: 'a'.repeat(24), kind: 'shipment', version: 3, label: 'SHP-0001' };
    await queue.enqueue('kho-a', write);
    // Lượt quét lấy hàng nằm vùng khác, không lẫn.
    expect(await new Outbox(storage, 'test', 'pick', () => 'x').list('kho-a')).toEqual([]);

    const send = jest.fn()
      .mockRejectedValueOnce(ApiError.network(false))
      .mockRejectedValueOnce(new ApiError('Vận đơn đã đổi trạng thái.', { status: 409, errorCode: 'SHP_STATE_CONFLICT' }));
    expect((await queue.sync('kho-a', send, () => true)).waiting).toBe(true);
    expect(await queue.list('kho-a')).toHaveLength(1);
    expect((await queue.sync('kho-a', send, () => true)).waiting).toBe(false);
    const [failed] = await queue.list('kho-a');
    expect(failed.error).toBe('Vận đơn đã đổi trạng thái.');
    await queue.dismiss('kho-a', failed);
    expect(await queue.list('kho-a')).toEqual([]);
  });
});

it('thông báo vận chuyển/trả hàng mở màn của app; trang khác vẫn mở web', () => {
  expect(nativeRouteFor('/app/shipping')).toBe('/shipping');
  expect(nativeRouteFor('/app/shipping/schedule')).toBe('/pickup-schedule');
  expect(nativeRouteFor('/app/shipping?groupId=abc')).toBe('/shipment-new/abc');
  expect(nativeRouteFor('/app/admin/returns')).toBe('/returns');
  expect(nativeRouteFor('/app/warehouse?tab=returns')).toBe('/warehouse-returns');
  expect(nativeRouteFor('/app/warehouse?groupId=x')).toBeNull();
  expect(nativeRouteFor('/app/admin/roles')).toBeNull();
});
