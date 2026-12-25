import { nativeRouteFor } from '@/features/notifications/notification-nav';
import { readGroupsLink } from '@/features/order-groups/order-groups-model';
import {
  STAGE_CARDS, URGENT_TILES, chartScale, dayBars, monthGrid, moneySides, notCountedText, overviewQueries, peakDay, percent, pickDay, shiftMonth, showsDate,
} from '@/features/overview/overview-model';
import { mapOrdersByDay, type OrdersDay } from '@optipack/ops-core/dashboard-money';

const day = (date: string, row: Record<string, unknown>): OrdersDay => mapOrdersByDay({ days: [{ date, ...row }] }).days[0];

describe('Tổng quan (AOFP-762): khoảng ngày như web', () => {
  const now = new Date('2026-12-25T06:00:00.000Z');

  it('7 ngày tính từ 0 giờ Việt Nam của 6 ngày trước', () => {
    expect(overviewQueries('7', '', '', '', now)?.query).toEqual({ from: '2026-12-18T17:00:00.000Z', to: '2026-12-25T06:00:00.000Z' });
  });
  it('Hôm nay: số của một ngày, biểu đồ vẽ 7 ngày; có lọc sàn', () => {
    const q = overviewQueries('today', '', '', 'tiki', now);
    expect(q?.singleDay).toBe(true);
    expect(q?.query).toEqual({ from: '2026-12-24T17:00:00.000Z', to: '2026-12-25T06:00:00.000Z', platform: 'tiki' });
    expect(q?.chartQuery.from).toBe('2026-12-18T17:00:00.000Z');
  });
  it('tự chọn gồm cả ngày cuối; chọn ngược thì không gọi', () => {
    expect(overviewQueries('custom', '2026-12-01', '2026-12-10', '', now)?.query.to).toBe('2026-12-10T17:00:00.000Z');
    expect(overviewQueries('custom', '2026-12-10', '2026-12-01', '', now)).toBeNull();
  });
});

describe('lịch chọn ngày', () => {
  it('tháng 12/2026 bắt đầu Thứ Ba, đủ 31 ngày, chia hết cho 7', () => {
    const cells = monthGrid('2026-12');
    expect(cells.slice(0, 2)).toEqual([null, '2026-12-01']);
    expect(cells.filter(Boolean)).toHaveLength(31);
    expect(cells.length % 7).toBe(0);
  });
  it('qua năm mới', () => expect([shiftMonth('2026-12', 1), shiftMonth('2027-01', -1)]).toEqual(['2027-01', '2026-12']));
  it('chạm hai lần là một khoảng, chạm ngược tự đổi chỗ, chạm lần ba chọn lại', () => {
    const once = pickDay({ from: '2026-12-01', to: '2026-12-05' }, '2026-12-10');
    expect(once).toEqual({ from: '2026-12-10', to: null });
    expect(pickDay(once, '2026-12-08')).toEqual({ from: '2026-12-08', to: '2026-12-10' });
  });
});

describe('biểu đồ', () => {
  const days = [day('2026-12-20', { ordersReceived: 20, ordersDelivered: 5, receivedVnd: 4_000_000, revenueNetVnd: -200_000 }), day('2026-12-21', { ordersReceived: 36, ordersDelivered: 18, receivedVnd: 2_000_000 })];

  it('trục chia mốc tròn, số đơn không có mốc lẻ', () => {
    expect(chartScale(36, true)).toEqual({ max: 40, ticks: [0, 10, 20, 30, 40] });
    expect(chartScale(3, true).ticks).toEqual([0, 1, 2, 3]);
    expect(chartScale(0, true).max).toBe(1);
  });
  it('ngày cao nhất theo đơn và theo tiền khác nhau; tiền âm vẽ bằng 0', () => {
    expect([peakDay(days, 'orders'), peakDay(days, 'money'), peakDay([], 'orders')]).toEqual([1, 0, null]);
    expect(dayBars(days[0], 'money')).toEqual([4, 0]);
  });
  it('kỳ 30 ngày ghi ngày cách 5 ngày một lần', () => {
    expect(Array.from({ length: 30 }, (_, i) => i).filter((i) => showsDate(i, 30))).toEqual([4, 9, 14, 19, 24, 29]);
    expect(showsDate(3, 7)).toBe(true);
  });
});

describe('khung tiền', () => {
  const totals = { revenue: 1_000_000, packaging: -60_000, return_shipping: -20_000, shipping_difference: -10_000, compensation: 0, box_recovered: 5_000, remaining: 915_000 };

  it('chênh lệch âm nằm bên Chi phí, dương nằm bên Khoản bù đắp; luôn cộng ra số còn lại', () => {
    const minus = moneySides(totals);
    expect([minus.costTotal, minus.offsetTotal]).toEqual([-90_000, 5_000]);
    const plus = moneySides({ ...totals, shipping_difference: 10_000, remaining: 935_000 });
    expect([plus.costTotal, plus.offsetTotal]).toEqual([-80_000, 15_000]);
    expect(totals.revenue + minus.costTotal + minus.offsetTotal).toBe(totals.remaining);
  });
  it('chỉ kể việc chưa ghi nhận có số', () => {
    expect(notCountedText({ ordersInTransit: 2, returnsNotInspected: 0, damagedUnits: 0, lostParcelsWithoutCompensation: 1, groupsMissingCarrierFee: 0 }))
      .toBe('2 đơn đang vận chuyển, 1 kiện mất hoặc hỏng chờ bồi thường');
    expect([percent(0.1234), percent(null)]).toEqual(['12,3%', '—']);
  });
});

describe('Tổng quan mở đúng danh sách đã lọc', () => {
  const route = (key: string) => nativeRouteFor([...URGENT_TILES.danger, ...URGENT_TILES.warning, ...STAGE_CARDS.flatMap((stage) => stage.rows)].find((tile) => tile.key === key)?.path ?? '');

  it('không còn ô ghi ngược sàn lỗi', () => expect(route('marketplaceWritebackFailed')).toBeNull());
  it('hỏa tốc, thiếu hàng, trạng thái và phiếu trả giữ bộ lọc', () => {
    expect(route('expressOverdue')).toBe('/order-groups?express=1&overdue=1');
    expect(route('expressDueSoon')).toBe('/order-groups?express=1&due_soon=1');
    expect(route('stockShortageGroups')).toBe('/order-groups?shortage=1');
    expect(route('picking')).toBe('/order-groups?status=picking');
    expect(route('returnsToInspect')).toBe('/returns?status=received');
    expect(route('ordersAwaitingCancelConfirm')).toBe('/orders?need_cancel_confirm=true');
    expect(nativeRouteFor('/app/orders')).toBe('/orders');
  });
  it('màn Nhóm đơn hiểu đúng bộ lọc', () => {
    expect(readGroupsLink({ express: '1' })).toEqual({ filter: 'express' });
    expect(readGroupsLink({ express: '1', due_soon: '1' })).toEqual({ filter: 'dueSoon' });
    expect(readGroupsLink({ express: '1', overdue: '1' })).toEqual({ filter: 'overdue' });
    expect(readGroupsLink({ shortage: '1' })).toEqual({ filter: 'shortage' });
    expect(readGroupsLink({ status: 'partial_needs_review' })).toEqual({ filter: 'review' });
    expect(readGroupsLink({ status: 'picking' })).toHaveProperty('stage');
    expect(readGroupsLink({ status: 'la_la' })).toBeNull();
    expect(readGroupsLink({})).toBeNull();
  });
});
