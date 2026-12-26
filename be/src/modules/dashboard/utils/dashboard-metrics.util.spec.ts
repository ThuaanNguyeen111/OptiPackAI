import { changeRate, ratio, resolveRange, returnsOfDelivered, shippingCostOf, vnDayKey, vnDaysBetween } from './dashboard-metrics.util';

describe('dashboard-metrics.util (28/10/2026)', () => {
  const now = new Date('2026-10-28T10:00:00.000Z');

  it('resolveRange: mặc định 30 ngày, kỳ trước cùng độ dài nối liền', () => {
    const r = resolveRange(undefined, undefined, now);
    expect(r?.to).toEqual(now);
    expect(r?.from.toISOString()).toBe('2026-09-28T10:00:00.000Z');
    expect(r?.previousTo).toEqual(r?.from);
    expect(r?.previousFrom.toISOString()).toBe('2026-08-29T10:00:00.000Z');
  });

  it('resolveRange: chưa hết ngày thì so cùng khung giờ, không so sáng với chiều tối', () => {
    const at = new Date('2026-12-26T04:26:00.000Z'); // 11:26 giờ Việt Nam
    const iso = (r: ReturnType<typeof resolveRange>): string[] => (r ? [r.previousFrom.toISOString(), r.previousTo.toISOString()] : []);
    // Hôm nay → 0:00–11:26 ngày 25/12
    expect(iso(resolveRange('2026-12-25T17:00:00.000Z', at.toISOString(), at))).toEqual(['2026-12-24T17:00:00.000Z', '2026-12-25T04:26:00.000Z']);
    // 7 ngày 20/12 – 26/12 → 13/12 0:00 đến 19/12 11:26
    expect(iso(resolveRange('2026-12-19T17:00:00.000Z', at.toISOString(), at))).toEqual(['2026-12-12T17:00:00.000Z', '2026-12-19T04:26:00.000Z']);
    // Tự chọn 1/12 – 5/12, trọn ngày → 26/11 – 30/11, nối liền
    expect(iso(resolveRange('2026-11-30T17:00:00.000Z', '2026-12-05T17:00:00.000Z', at))).toEqual(['2026-11-25T17:00:00.000Z', '2026-11-30T17:00:00.000Z']);
  });

  it('resolveRange: sai định dạng, from >= to, dài quá 1.830 ngày → null', () => {
    expect(resolveRange('abc', undefined, now)).toBeNull();
    expect(resolveRange('2026-10-28T00:00:00Z', '2026-10-27T00:00:00Z', now)).toBeNull();
    expect(resolveRange('2025-09-23T00:00:00Z', '2026-10-28T00:00:00Z', now)).not.toBeNull(); // 400 ngày
    expect(resolveRange('2021-10-01T00:00:00Z', '2026-10-28T00:00:00Z', now)).toBeNull();
  });

  it('ratio / changeRate: mẫu số 0 → null', () => {
    expect(ratio(1, 3)).toBe(0.333);
    expect(ratio(1, 0)).toBeNull();
    expect(changeRate(110, 100)).toBe(0.1);
    expect(changeRate(5, 0)).toBeNull();
  });

  it('ngày theo giờ Việt Nam: 18h UTC ngày 27 = ngày 28 ở VN', () => {
    expect(vnDayKey(new Date('2026-10-27T18:00:00.000Z'))).toBe('2026-10-28');
    expect(vnDaysBetween(new Date('2026-10-25T17:00:00.000Z'), new Date('2026-10-28T17:00:00.000Z'))).toEqual(['2026-10-26', '2026-10-27', '2026-10-28']);
  });

  it('shippingCostOf: phí thật từng kiện GHN (bỏ kiện huỷ / chưa có mã); không có → báo giá', () => {
    expect(shippingCostOf({
      estimated_cost_vnd: 50_000,
      carrier_parcels: [
        { carrier_order_code: 'A', carrier_status: 'delivered', fee: { total: 20_900 } },
        { carrier_order_code: 'B', carrier_status: 'cancel', fee: { total: 20_900 } },
        { carrier_order_code: null, carrier_status: null, fee: null },
        { carrier_order_code: 'C', carrier_status: 'transporting', fee: { total: 24_200 } },
      ],
    })).toBe(45_100);
    expect(shippingCostOf({ estimated_cost_vnd: 30_000, carrier_parcels: [] })).toBe(30_000);
    expect(shippingCostOf({ estimated_cost_vnd: null })).toBe(0);
  });

  it('AOFP-762 returnsOfDelivered: 1 đơn trả làm nhiều phiếu vẫn là 1 đơn, tỷ lệ không vượt 100%', () => {
    const delivered = [{ orderId: 'o1', groupId: 'g1', root: 'o1' }, { orderId: 'o2', groupId: 'g1', root: 'o2' }];
    const slip = (orderId: string | null, type = 'return_refund'): { type: string; orderId: string | null; groupId: string } => ({ type, orderId, groupId: 'g1' });
    expect(returnsOfDelivered([slip('o1'), slip('o1'), slip('o1', 'exchange')], delivered)).toEqual({
      closed: 3, rate: 0.5, byType: [{ type: 'return_refund', count: 2 }, { type: 'exchange', count: 1 }],
    });
    // Phiếu cũ không ghi đơn gốc: tính cho đơn đầu của nhóm. Phiếu của đơn ngoài kỳ: bỏ qua.
    expect(returnsOfDelivered([slip(null), slip('o1'), slip('khac')], delivered)).toMatchObject({ closed: 2, rate: 0.5 });
    expect(returnsOfDelivered([], [])).toEqual({ closed: 0, rate: null, byType: [] });
  });

  it('AOFP-762 returnsOfDelivered: đơn gửi lại vì mất kiện tính chung với đơn gốc', () => {
    const delivered = [{ orderId: 'goc', groupId: 'g1', root: 'goc' }, { orderId: 'gui-lai', groupId: 'g2', root: 'goc' }];
    const slips = ['goc', 'gui-lai'].map((orderId, i) => ({ type: 'exchange', orderId, groupId: `g${String(i + 1)}` }));
    expect(returnsOfDelivered(slips, delivered)).toMatchObject({ closed: 2, rate: 1 });
  });
});
