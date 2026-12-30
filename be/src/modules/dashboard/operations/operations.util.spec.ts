import { GroupFulfillmentStatus } from '../../order-groups/enums/group-fulfillment-status.enum';
import {
  backlogOf, completionOf, livePicks, materialsOf, packWaitOf, pickMinutesOf, planOutcomes, roundKeepingTotal, shippingOf, staffOf, trendOf,
  type MaterialMovement, type PackedParcel, type PickMovement, type PickStart,
} from './operations.util';

const at = (time: string, day = '2026-12-22'): Date => new Date(`${day}T${time}:00+07:00`);
const pick = (time: string, actorId: string | null = 'a', units = 1, groupId = 'g'): PickMovement => ({ groupId, type: 'pick', actorId, units, at: at(time) });
const cancel = (time: string): PickMovement => ({ groupId: 'g', type: 'pick_cancel', actorId: 'a', units: 1, at: at(time) });
const start = (time: string, restarted = false): PickStart => ({ groupId: 'g', restarted, at: at(time) });

describe('thời gian lấy hàng', () => {
  it('từ lúc bấm bắt đầu tới lần quét cuối, nhóm quét một lần vẫn tính', () => {
    expect(pickMinutesOf([pick('09:02'), pick('09:08')], [start('09:00')])).toBe(8);
    expect(pickMinutesOf([pick('09:03')], [start('09:00')])).toBe(3);
  });
  it('lấy lại từ đầu: tính từ lần lấy lại gần nhất', () => {
    expect(pickMinutesOf([pick('10:05')], [start('09:00'), start('10:00', true)])).toBe(5);
    expect(pickMinutesOf([pick('11:04')], [start('09:00'), start('10:00', true), start('11:00', true)])).toBe(4);
  });
  it('không có giờ bắt đầu: lần quét đầu tới lần quét cuối, quét một lần thì bỏ', () => {
    expect(pickMinutesOf([pick('09:02'), pick('09:08')], [])).toBe(6);
    expect(pickMinutesOf([pick('09:02')], [])).toBeNull();
    expect(staffOf([pick('09:02')], [], []).pickMinutes).toBeNull();
  });
  it('giờ bắt đầu nằm sau lần quét cuối thì không dùng', () => {
    expect(pickMinutesOf([pick('09:02'), pick('09:08')], [start('12:00')])).toBe(6);
  });
});

describe('năng suất kho', () => {
  it('lượt bị hủy rồi lấy lại chỉ đếm một lần', () => {
    const rows = [pick('09:01', 'a', 3), cancel('09:30'), pick('10:02', 'a', 3)];
    expect(livePicks(rows)).toHaveLength(1);
    const { staff, pickMinutes } = staffOf(rows, [start('09:00'), start('10:00', true)], []);
    expect(staff[0]).toMatchObject({ id: 'a', units: 3, pickGroups: 1, pickMinutes: 2, pickDays: 1 });
    expect(pickMinutes).toBe(2);
  });
  it('hai người lấy chung: mỗi người đúng số món của mình, thời gian tính cho người quét cuối', () => {
    const { staff } = staffOf([pick('09:01', 'a', 2), pick('09:06', 'b', 5)], [start('09:00')], []);
    expect(staff.find((s) => s.id === 'a')).toMatchObject({ units: 2, pickGroups: 1, pickMinutes: null });
    expect(staff.find((s) => s.id === 'b')).toMatchObject({ units: 5, pickGroups: 1, pickMinutes: 6 });
  });
  it('kiện: người niêm phong, kiện cũ theo người đóng, không rõ ai thì vào dòng riêng đứng cuối; tổng không đổi', () => {
    const { staff, packMinutes } = staffOf([], [], [
      { packingStartedAt: at('09:00'), packedAt: at('09:10'), packedBy: 'a', parcels: [{ sealedBy: 'a', sealedAt: at('09:05') }, { sealedBy: 'b', sealedAt: at('09:10') }] },
      { packingStartedAt: null, packedAt: at('11:00', '2026-12-23'), packedBy: 'a', parcels: [{ sealedBy: null, sealedAt: null }] },
      { packingStartedAt: null, packedAt: at('12:00'), packedBy: null, parcels: [{ sealedBy: null, sealedAt: null }] },
    ]);
    expect(staff.map((s) => [s.id, s.parcels, s.packGroups, s.packMinutes, s.packDays])).toEqual([['a', 2, 2, null, 2], ['b', 1, 1, 10, 1], ['', 1, 1, null, 1]]);
    expect(packMinutes).toBe(10);
  });
  it('trung bình chung tính trên mọi nhóm, không phải trung bình của các trung bình', () => {
    const rows = [pick('09:02', 'a', 1, 'g1'), pick('09:04', 'a', 1, 'g2'), pick('09:12', 'b', 1, 'g3')];
    const starts = ['g1', 'g2', 'g3'].map((groupId) => ({ groupId, restarted: false, at: at('09:00') }));
    expect(staffOf(rows, starts, []).pickMinutes).toBe(6); // (2 + 4 + 12) / 3, không phải (3 + 12) / 2
  });
});

describe('vật liệu', () => {
  const parcel = (over: Partial<PackedParcel> = {}): PackedParcel => ({
    planId: 'p1', parcelNo: 1, box: { code: 'BOX-M', name: 'Thùng M', kind: 'box', priceVnd: 5_000 }, materials: [], materialsCostVnd: 0, zipBags: [], ...over,
  });
  const used = (code: string, over: Partial<MaterialMovement> = {}): MaterialMovement => ({ code, planId: 'p1', parcelNo: 1, reused: false, units: 1, savedVnd: 0, ...over });
  const catalog = new Map([['BOX-M', { name: 'Thùng M', kind: 'box' as const }], ['ZIP-S', { name: 'Túi zip S', kind: 'bag' as const }], ['GIAY', { name: 'Giấy chèn', kind: 'cushioning' as const }]]);

  it('thùng tái sử dụng vẫn tính đủ giá, tiền tiết kiệm chỉ để xem', () => {
    expect(materialsOf([parcel()], [used('BOX-M', { reused: true, savedVnd: 5_000 })], catalog)).toEqual([
      { code: 'BOX-M', name: 'Thùng M', kind: 'box', used: 1, fresh: 0, reused: 1, costVnd: 5_000, savedVnd: 5_000 },
    ]);
  });
  it('kiện đã ghi giá túi zip: tiền túi vào tổng; cùng mã ở kiện cũ chỉ đếm số lượng', () => {
    const rows = materialsOf([parcel({ zipBags: [{ code: 'ZIP-S', name: 'Túi zip S', costVnd: 1_600 }] }), parcel({ planId: 'p2' })], [used('ZIP-S', { units: 2 }), used('ZIP-S', { planId: 'p2' })], catalog);
    expect(rows.find((r) => r.code === 'ZIP-S')).toMatchObject({ used: 3, costVnd: 1_600 });
    expect(rows.reduce((sum, r) => sum + (r.costVnd ?? 0), 0)).toBe(11_600);
  });
  it('kiện làm tròn tiền vật tư: phần lẻ dồn vào vật tư cuối, không sinh dòng chưa rõ mã', () => {
    const rows = materialsOf([parcel({ materials: [{ code: 'GIAY', name: 'Giấy', costVnd: 333.4 }], materialsCostVnd: 333 })], [], catalog);
    expect(rows.map((r) => [r.code, r.costVnd])).toEqual([['BOX-M', 5_000], ['GIAY', 333]]);
  });
  it('túi zip của kiện chưa ghi giá túi thì không có tiền', () => {
    const rows = materialsOf([parcel()], [used('BOX-M'), used('ZIP-S', { units: 3 })], catalog);
    expect(rows[0]).toMatchObject({ code: 'ZIP-S', kind: 'bag', used: 3, costVnd: null });
  });
  it('cộng mọi loại bằng tổng tiền bao bì, kể cả tiền lẻ và vật tư không có mã', () => {
    const parcels = [
      parcel({ materials: [{ code: 'GIAY', name: 'Giấy', costVnd: 333.4 }, { code: null, name: 'Khác', costVnd: 100.4 }], materialsCostVnd: 433.8 }),
      parcel({ planId: 'p2', materials: [{ code: 'GIAY', name: 'Giấy', costVnd: 333.4 }], materialsCostVnd: 333.4 }),
    ];
    const rows = materialsOf(parcels, [], catalog);
    expect(rows.reduce((sum, r) => sum + (r.costVnd ?? 0), 0)).toBe(Math.round(10_000 + 433.8 + 333.4));
    expect(rows.find((r) => r.code === '')).toMatchObject({ name: 'Vật tư chưa rõ mã' });
    expect(rows.every((r) => r.used === 0)).toBe(true); // kế hoạch cũ không có dòng sổ
  });
  it('kiện đã tháo không tính là đã dùng', () => {
    expect(materialsOf([parcel()], [used('BOX-M'), used('BOX-M', { parcelNo: 2 })], catalog)[0]?.used).toBe(1);
  });
});

describe('thời gian hoàn thành đơn', () => {
  const full = { placedAt: at('08:00'), packedAt: at('10:00'), shippedAt: at('10:30'), deliveredAt: at('18:00') };
  it('ba chặng cộng lại bằng trung bình từ đặt tới giao; đơn thiếu mốc bị bỏ', () => {
    const c = completionOf([full, { ...full, placedAt: at('06:00') }, { ...full, packedAt: null }]);
    expect(c).toEqual({ orders: 2, placedToPacked: 180, packedToShipped: 30, shippedToDelivered: 450 });
  });
  it('mốc sau đứng trước mốc trước thì bỏ; không còn đơn nào thì null', () => {
    expect(completionOf([{ ...full, packedAt: at('07:00') }])).toBeNull();
    expect(completionOf([])).toBeNull();
  });
});

describe('kế hoạch, tiền theo ngày, làm tròn', () => {
  it('kế hoạch vừa chỉnh vừa bị từ chối chỉ vào ô từ chối', () => {
    expect(planOutcomes([{ rejected: true, adjusted: true }, { rejected: false, adjusted: true }, { rejected: false, adjusted: false }])).toEqual({ plans: 3, followed: 1, adjusted: 1, rejected: 1 });
  });
  it('đủ mọi ngày, tổng bằng tổng đã làm tròn', () => {
    const rows = trendOf(['2026-12-21', '2026-12-22', '2026-12-23'], [{ at: at('09:00'), costVnd: 100.5, orders: 2, parcels: 3, units: 5 }, { at: at('00:10', '2026-12-23'), costVnd: 200.4, orders: 1, parcels: 1, units: 2 }]);
    expect(rows.map((r) => [r.orders, r.parcels, r.units])).toEqual([[0, 0, 0], [2, 3, 5], [1, 1, 2]]);
    expect(rows.reduce((sum, r) => sum + r.costVnd, 0)).toBe(301);
  });
  it('vận chuyển: tách theo hãng và theo ngày, vận đơn không ghi hãng đứng cuối, hãng chưa giao xong thì giờ giao là null', () => {
    const ghn = { carrier: 'ghn', carrierName: 'GHN' };
    const none = { carrier: null, carrierName: null };
    const { byCarrier, trend } = shippingOf(
      ['2026-12-22', '2026-12-23'],
      [{ ...none, at: at('08:00'), feeVnd: 10_000, orders: 3 }, { ...none, at: at('08:30'), feeVnd: 0, orders: 0 }, { ...ghn, at: at('09:00'), feeVnd: 30_000, orders: 1 }],
      [{ ...ghn, at: at('10:00', '2026-12-23'), firstAttempt: true, hours: 20 }, { ...ghn, at: at('11:00', '2026-12-23'), firstAttempt: false, hours: 40 }],
    );
    expect(byCarrier).toEqual([
      { code: 'ghn', name: 'GHN', shipments: 1, feeVnd: 30_000, delivered: 2, firstAttempts: 1, avgDeliveryHours: 30 },
      { code: '', name: null, shipments: 2, feeVnd: 10_000, delivered: 0, firstAttempts: 0, avgDeliveryHours: null },
    ]);
    expect(trend).toEqual([
      { date: '2026-12-22', shipments: 3, orders: 4, feeVnd: 40_000, delivered: 0 },
      { date: '2026-12-23', shipments: 0, orders: 0, feeVnd: 0, delivered: 2 },
    ]);
  });
  it('làm tròn giữ tổng', () => {
    expect(roundKeepingTotal([1.4, 1.4, 1.4])).toEqual([2, 1, 1]);
    expect(roundKeepingTotal([])).toEqual([]);
  });
});

describe('đơn đang nằm ở khâu nào', () => {
  const at = (day: number, time: string): Date => new Date(`2026-12-${String(day)}T${time}:00+07:00`);
  const DAYS = ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'];
  const rows = (stays: Parameters<typeof backlogOf>[2], until = at(24, '00:00')) => backlogOf(DAYS, until, stays).map((d) => [d.toPack, d.toShip, d.delivering]);

  it('đứng ở khâu nào lúc hết ngày thì đếm ở khâu đó, tính theo giờ Việt Nam', () => {
    expect(rows([{ receivedAt: at(20, '23:30'), packedAt: at(21, '00:10'), shippedAt: at(22, '09:00'), closedAt: at(23, '10:00') }])).toEqual([[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]]);
  });
  it('nhận và giao xong trong một ngày thì không nằm lại ở khâu nào', () => {
    expect(rows([{ receivedAt: at(21, '08:00'), packedAt: at(21, '09:00'), shippedAt: at(21, '10:00'), closedAt: at(21, '18:00') }]).flat()).toEqual(Array(12).fill(0));
  });
  it('đơn nhận từ trước vẫn đếm từ ngày đầu; đơn đóng xong trước khoảng chỉ còn chờ gửi', () => {
    expect(rows([
      { receivedAt: at(10, '08:00'), packedAt: null, shippedAt: null, closedAt: null },
      { receivedAt: at(10, '08:00'), packedAt: at(12, '08:00'), shippedAt: at(21, '08:00'), closedAt: null },
      { receivedAt: at(10, '08:00'), packedAt: at(11, '08:00'), shippedAt: at(12, '08:00'), closedAt: at(13, '08:00') },
    ])).toEqual([[1, 1, 0], [1, 0, 1], [1, 0, 1], [1, 0, 1]]);
  });
  it('gửi đi mà không có giờ đóng thì qua thẳng đang giao; việc sau lúc xem chưa tính', () => {
    expect(rows([{ receivedAt: at(20, '08:00'), packedAt: null, shippedAt: at(21, '08:00'), closedAt: at(23, '15:00') }], at(23, '12:00'))).toEqual([[1, 0, 0], [0, 0, 1], [0, 0, 1], [0, 0, 1]]);
  });

  describe('đơn chờ đóng', () => {
    const G = GroupFulfillmentStatus;
    const stay = (receivedAt: Date, group: GroupFulfillmentStatus | null, packedAt: Date | null = null) => ({ receivedAt, packedAt, shippedAt: null, closedAt: null, group });
    const until = at(23, '12:00');
    it('đếm đơn chờ quá 3 ngày, đơn lâu nhất, và đang vướng việc nào; tổng khớp ngày cuối', () => {
      const stays = [
        stay(at(10, '08:00'), G.PENDING_APPROVAL), stay(at(20, '11:00'), G.PICKED), stay(at(20, '12:00'), G.APPROVED_FOR_PACKING),
        stay(at(23, '09:00'), G.PICKING), stay(at(23, '10:00'), null), stay(at(22, '10:00'), G.PARTIAL_NEEDS_REVIEW),
        stay(at(12, '08:00'), G.PACKED, at(13, '08:00')), stay(at(23, '13:00'), G.PICKING),
      ];
      expect(packWaitOf(until, stays, true)).toEqual({ total: 6, stuckAfterDays: 3, stuck: 2, oldestDays: 13, steps: { pick: 2, shortage: 1, approve: 2, pack: 1 } });
      expect(backlogOf(DAYS, until, stays).at(-1)?.toPack).toBe(6);
    });
    it('đóng sau lúc xem thì lúc đó vẫn đang chờ; khoảng đã qua không trả bước', () => {
      expect(packWaitOf(until, [stay(at(18, '08:00'), G.PACKED, at(23, '15:00'))], false)).toEqual({ total: 1, stuckAfterDays: 3, stuck: 1, oldestDays: 5, steps: null });
    });
    it('không còn đơn nào chờ', () => {
      expect(packWaitOf(until, [], true)).toMatchObject({ total: 0, stuck: 0, oldestDays: null });
    });
  });
});
