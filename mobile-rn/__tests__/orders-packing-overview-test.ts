import { createElement } from 'react';
import { isPlainText } from '@/components/ui/plain-text';
import { UserRole } from '@/features/auth/auth-models';
import { nativeRouteFor } from '@/features/notifications/notification-nav';
import { canReassignPicker, canSplitOrder, groupPlatforms, mergeStage, nextStepRoute, ownWorkRoute, readTimeline, splitNoteError } from '@/features/order-groups/order-groups-model';
import { canCancelOrder, orderPlatformsLabel, readOrder, readOrderList } from '@/features/orders/orders-model';
import { changeRate, chartMax, percent, rangeFor, readPackingReport } from '@/features/overview/overview-model';
import {
  canApprove,
  canDecidePartial,
  canFinish,
  needsGuide,
  needsOverrideReason,
  nextParcel,
  parcelItems,
  readPlan,
  sealBlocker,
  type PackingPlan,
  type PlanParcel,
} from '@/features/packing/packing-model';
import { ApiError } from '@/lib/api/api-error';
import { mapOrderGroup, type OrderGroup } from '@optipack/ops-core/order-groups';
import { weightPrefillValue } from '@optipack/ops-core/packing';

const group = (patch: Record<string, unknown>): OrderGroup =>
  mapOrderGroup({ id: 'a'.repeat(24), platform: 'chophien', fulfillmentStatus: 'pending_approval', version: 4, createdAt: '2026-12-17T01:00:00Z', ...patch }) as OrderGroup;

const parcel = (patch: Partial<PlanParcel>): PlanParcel => ({
  parcelNo: 1,
  box: { code: 'CTN-001', name: 'Thùng nhỏ' },
  status: 'pending',
  estimatedWeightG: 850,
  actualWeightKg: null,
  materials: [],
  ...patch,
});

const plan = (patch: Partial<PackingPlan>): PackingPlan => ({
  id: 'p1',
  version: 3,
  status: 'ready',
  failureReason: null,
  orders: [{ overParcelLimit: false }],
  parcels: [parcel({})],
  totals: { parcels: 1, estimatedWeightG: 850 },
  ...patch,
});

describe('Đơn hàng', () => {
  it('đọc danh sách + con trỏ; dòng thiếu id bị bỏ; BE trả sai dạng thì báo lỗi', () => {
    expect(readOrderList({ orders: [{ id: 'o1' }, { x: 1 }], nextCursor: '2026-12-01' })).toMatchObject({ orders: [{ id: 'o1' }], nextCursor: '2026-12-01' });
    expect(readOrderList({ orders: [], nextCursor: null }).nextCursor).toBeNull();
    expect(() => readOrderList([])).toThrow(ApiError);
    expect(readOrder({ id: 'o1', platform: 'aurelle' }).items).toEqual([]);
  });

  it('hủy phía người bán: chỉ chủ shop/Admin, chỉ đơn website còn chưa giao', () => {
    const order = readOrder({ id: 'o1', platform: 'aurelle', status: 'pending', items: [] });
    expect(canCancelOrder(order, UserRole.STORE_OWNER)).toBe(true);
    expect(canCancelOrder(order, UserRole.WAREHOUSE_STAFF)).toBe(false);
    expect(canCancelOrder({ ...order, platform: 'lazada' }, UserRole.ADMIN)).toBe(false);
    expect(canCancelOrder({ ...order, status: 'shipped' }, UserRole.ADMIN)).toBe(false);
    expect(canCancelOrder({ ...order, origin: 'replacement' }, UserRole.ADMIN)).toBe(false);
  });

  it('đơn của nhóm gộp đa sàn ghi thêm sàn các đơn cùng nhóm, sàn của đơn đứng đầu', () => {
    const row = (id: string, platform: string, groupId: string | null) => ({ id, platform, consolidatedGroupId: groupId });
    const others = [row('o1', 'chophien', 'g1'), row('o2', 'aurelle', 'g1'), row('o3', 'AURELLE', 'g1'), row('o4', 'lazada', 'g2')];
    expect(orderPlatformsLabel(row('o1', 'chophien', 'g1'), others)).toBe('Chợ Phiên + AURELLE');
    expect(orderPlatformsLabel(row('o4', 'lazada', 'g2'), others)).toBe('Lazada');
    expect(orderPlatformsLabel(row('o9', 'aurelle', null), others)).toBe('AURELLE');
  });
});

describe('Nhóm đơn', () => {
  it('gộp các trạng thái của chặng: bỏ trùng, mới nhất trước, ẩn nhóm đã gộp vào nhóm khác', () => {
    const a = group({ id: 'a'.repeat(24), createdAt: '2026-12-17T01:00:00Z' });
    const b = group({ id: 'b'.repeat(24), createdAt: '2026-12-17T03:00:00Z' });
    const merged = group({ id: 'c'.repeat(24), mergedIntoGroupId: 'b'.repeat(24) });
    expect(mergeStage([[a, merged], [b, a]]).map((g) => g.id)).toEqual(['b'.repeat(24), 'a'.repeat(24)]);
  });

  it('bước kế tiếp mở màn app theo trạng thái; Admin mới đổi được người lấy', () => {
    expect(nextStepRoute(group({ fulfillmentStatus: 'picking' }))?.label).toBe('Mở lượt lấy hàng');
    expect(nextStepRoute(group({ fulfillmentStatus: 'pending_approval' }))?.label).toBe('Mở đóng gói');
    expect(nextStepRoute(group({ fulfillmentStatus: 'packed' }))?.label).toBe('Tạo vận đơn');
    expect(nextStepRoute(group({ fulfillmentStatus: 'canceled' }))).toBeNull();
    expect(canReassignPicker(group({ fulfillmentStatus: 'picking' }), UserRole.ADMIN)).toBe(true);
    expect(canReassignPicker(group({ fulfillmentStatus: 'picking' }), UserRole.WAREHOUSE_STAFF)).toBe(false);
    expect(canReassignPicker(group({ fulfillmentStatus: 'packed' }), UserRole.ADMIN)).toBe(false);
  });

  it('nhóm gộp nhiều sàn ghi đủ tên sàn nối bằng +, không lặp; BE trả consolidation thì theo đó', () => {
    const mixed = group({ platform: 'chophien', orders: [{ id: 'o1', platform: 'chophien' }, { id: 'o2', platform: 'aurelle' }, { id: 'o3', platform: 'aurelle' }] });
    expect(groupPlatforms(mixed)).toBe('Chợ Phiên + AURELLE');
    expect(groupPlatforms(group({ platform: 'lazada' }))).toBe('Lazada');
    expect(groupPlatforms(group({ platform: 'chophien', consolidation: { platforms: ['aurelle', 'chophien'] } }))).toBe('AURELLE + Chợ Phiên');
  });

  it('tách đơn: Admin/điều phối/chủ shop, nhóm chưa lấy xong, còn ≥ 2 đơn; lý do 3–300 ký tự', () => {
    const two = [{ id: 'o1' }, { id: 'o2' }];
    expect(canSplitOrder(group({ fulfillmentStatus: 'picking', orders: two }), UserRole.SHIPPING_COORDINATOR)).toBe(true);
    expect(canSplitOrder(group({ fulfillmentStatus: 'picking', orders: two }), UserRole.WAREHOUSE_STAFF)).toBe(false);
    expect(canSplitOrder(group({ fulfillmentStatus: 'packed', orders: two }), UserRole.ADMIN)).toBe(false);
    expect(canSplitOrder(group({ fulfillmentStatus: 'awaiting_packaging', orders: [{ id: 'o1' }] }), UserRole.ADMIN)).toBe(false);
    expect(splitNoteError('')).toBeNull();
    expect(splitNoteError('ab')).toBe('Cần ít nhất 3 ký tự.');
    expect(splitNoteError('gộp nhầm khách')).toBeNull();
    expect(splitNoteError('x'.repeat(301))).toBe('Tối đa 300 ký tự.');
  });

  it('lịch sử: mới nhất trước, bỏ mốc thiếu giờ/nội dung', () => {
    const rows = readTimeline({ items: [
      { id: '1', occurredAt: '2026-12-17T01:00:00Z', summary: 'Tạo nhóm' },
      { id: '2', occurred_at: '2026-12-17T02:00:00Z', summary: 'Bắt đầu lấy', actor: { name: 'Kho A' } },
      { id: '3', summary: 'thiếu giờ' },
    ] });
    expect(rows.map((r) => [r.summary, r.actor])).toEqual([['Bắt đầu lấy', 'Kho A'], ['Tạo nhóm', '']]);
    expect(readTimeline(null)).toEqual([]);
  });
});

describe('Tổng quan', () => {
  it('Hôm nay bắt đầu từ 0 giờ giờ Việt Nam; 7/30 ngày lùi đủ N×24 giờ', () => {
    const now = Date.parse('2026-12-17T03:30:00Z'); // 10:30 giờ VN
    expect(rangeFor('today', now)).toEqual({ from: '2026-12-16T17:00:00.000Z', to: '2026-12-17T03:30:00.000Z' });
    expect(rangeFor('7d', now).from).toBe('2026-12-10T03:30:00.000Z');
    // 23:30 giờ VN vẫn là cùng ngày VN.
    expect(rangeFor('today', Date.parse('2026-12-17T16:30:00Z')).from).toBe('2026-12-16T17:00:00.000Z');
  });

  it('trục biểu đồ ≥2, số chẵn; tỉ lệ đổi null khi kỳ trước = 0; phần trăm kiểu Việt', () => {
    expect(chartMax([])).toBe(2);
    expect(chartMax([{ date: '2026-12-01', ordersReceived: 7, ordersDelivered: 3, revenuePlacedVnd: 0, revenueDeliveredVnd: 0 }])).toBe(8);
    expect(changeRate(5, 0)).toBeNull();
    expect(changeRate(15, 10)).toBe(0.5);
    expect(percent(0.1234)).toBe('12,3%');
    expect(percent(null)).toBe('—');
  });

  it('báo cáo đóng gói: cộng 3 loại sự cố; thiếu report → null', () => {
    expect(readPackingReport({ report: { parcels: 9, groups: 4, issues: { damaged: 1, missing: 2, wrongItem: 0 } } })).toEqual({ parcels: 9, groups: 4, issues: 3 });
    expect(readPackingReport({})).toBeNull();
  });
});

describe('Đóng gói', () => {
  it('đọc { plan }: null = chưa có kế hoạch; sai dạng thì lỗi', () => {
    expect(readPlan({ plan: null })).toBeNull();
    expect(readPlan({ plan: { id: 'p1', parcels: [] } })?.orders).toEqual([]);
    expect(() => readPlan({})).toThrow(ApiError);
    expect(() => readPlan({ plan: { id: 'p1' } })).toThrow(ApiError);
  });

  it('chấp nhận khi kế hoạch ready + nhóm chờ chấp nhận; vượt số kiện thì bắt lý do', () => {
    expect(canApprove(plan({}), group({}))).toBe(true);
    expect(canApprove(plan({ status: 'computing' }), group({}))).toBe(false);
    expect(canApprove(plan({}), group({ fulfillmentStatus: 'picked' }))).toBe(false);
    expect(needsOverrideReason(plan({ orders: [{ overParcelLimit: false }, { overParcelLimit: true }] }))).toBe(true);
  });

  it('kiện đang làm = kiện chờ đầu tiên còn hiệu lực; hoàn tất khi mọi kiện còn hiệu lực đã niêm phong', () => {
    const parcels = [parcel({ parcelNo: 1, status: 'sealed' }), parcel({ parcelNo: 2, status: 'voided' }), parcel({ parcelNo: 3 })];
    expect(nextParcel(plan({ status: 'packing', parcels }))?.parcelNo).toBe(3);
    expect(canFinish(plan({ status: 'packing', parcels }))).toBe(false);
    expect(canFinish(plan({ status: 'packing', parcels: [parcels[0], parcels[1]] }))).toBe(true);
    expect(canFinish(plan({ status: 'packed', parcels: [parcels[0]] }))).toBe(false);
  });

  it('niêm phong theo thứ tự: in phiếu → cân hợp lệ → ảnh (khi bắt buộc)', () => {
    const ok = { weight: '0,85', slipPrinted: true, photos: 1, requirePhoto: true };
    expect(sealBlocker({ ...ok, slipPrinted: false })).toBe('In phiếu đơn hàng trước khi niêm phong.');
    expect(sealBlocker({ ...ok, weight: '' })).toBe('Nhập cân của kiện.');
    expect(sealBlocker({ ...ok, weight: '150' })).toBe('Cân phải là số từ 0,001 đến 100 kg.');
    expect(sealBlocker({ ...ok, photos: 0 })).toBe('Chụp ít nhất 1 ảnh kiện đã đóng.');
    expect(sealBlocker({ ...ok, photos: 0, requirePhoto: false })).toBeNull();
    expect(sealBlocker(ok)).toBeNull();
  });

  it('cân điền sẵn chỉ ở lần cân đầu (đã cân thì phải cân lại thật)', () => {
    expect(weightPrefillValue(parcel({}))).toBe('0,85');
    expect(weightPrefillValue(parcel({ weighings: [{ weightKg: 1, kind: 'seal', isAbnormal: true }] }))).toBe('');
    expect(weightPrefillValue(parcel({ actualWeightKg: 1.2345 }))).toBe('1,235');
  });

  it('món trong kiện gộp theo SKU; hướng dẫn chưa viết thì phải nhờ BE viết trước', () => {
    const p = parcel({ placements: [{ itemKey: '1', sku: 'AO-1' }, { itemKey: '2', sku: 'AO-1' }, { itemKey: '3', sku: 'QUAN-1' }] });
    expect(parcelItems(p)).toEqual([{ sku: 'AO-1', quantity: 2 }, { sku: 'QUAN-1', quantity: 1 }]);
    expect(needsGuide(plan({ status: 'packing' }), p)).toBe(true);
    expect(needsGuide(plan({ status: 'packing' }), { ...p, guide: { steps: [] } })).toBe(false);
    expect(needsGuide(plan({ status: 'packed' }), p)).toBe(false);
  });

  it('quyết định thiếu hàng bị khoá khi đang chờ khách trả lời', () => {
    expect(canDecidePartial(group({ fulfillmentStatus: 'partial_needs_review' }))).toBe(true);
    expect(canDecidePartial(group({ fulfillmentStatus: 'partial_needs_review', customerConfirmation: { deadlineAt: '2026-12-18T00:00:00Z' } }))).toBe(false);
  });
});

it('link web của đơn, nhóm đơn, đóng gói, tổng quan mở màn app', () => {
  expect(nativeRouteFor('/app/admin/orders/abc')).toBe('/order/abc');
  expect(nativeRouteFor('/app/orders')).toBe('/orders');
  expect(nativeRouteFor('/app/order-groups?groupId=g1')).toBe('/order-group/g1');
  expect(nativeRouteFor('/app/packing')).toBe('/packing');
  expect(nativeRouteFor('/app')).toBe('/overview');
  expect(nativeRouteFor('/app/admin/history')).toBeNull();
});

it('chữ ghép với biến ("Kiện {n}") vẫn được bọc Text, phần tử JSX thì không', () => {
  expect(isPlainText('Lưu')).toBe(true);
  expect(isPlainText(['Xác nhận niêm phong kiện ', 1])).toBe(true);
  expect(isPlainText(['Kiện ', createElement('b')])).toBe(false);
  expect(isPlainText(null)).toBe(false);
});

describe('trang Nhóm đơn của nhân viên kho / đóng gói', () => {
  const at = (fulfillmentStatus: string) => ({ id: 'g1', fulfillmentStatus });

  it('chỉ có nút mở trang làm việc của chính họ', () => {
    expect(ownWorkRoute(at('picking'), UserRole.WAREHOUSE_STAFF)?.label).toBe('Mở trang lấy hàng');
    expect(ownWorkRoute(at('approved_for_packing'), UserRole.WAREHOUSE_STAFF)).toBeNull();
    expect(ownWorkRoute(at('approved_for_packing'), UserRole.PACKAGING_STAFF)?.label).toBe('Mở trạm đóng gói');
    expect(ownWorkRoute(at('delivered'), UserRole.PACKAGING_STAFF)).toBeNull();
    expect(ownWorkRoute(at('picking'), UserRole.ADMIN)).toBeNull();
  });
});
