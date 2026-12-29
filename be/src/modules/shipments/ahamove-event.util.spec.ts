import { ahamoveEvents } from './ahamove-event.util';

const brief = (events: ReturnType<typeof ahamoveEvents>): [string, string | undefined][] => events.map((e) => [e.orderCode, e.payload.Status]);

describe('ahamoveEvents — callback Ahamove → sự kiện từng kiện', () => {
  it('đơn một điểm: như trước, một sự kiện mang mã đơn', () => {
    expect(brief(ahamoveEvents({ _id: '26ABC', status: 'IN PROCESS', path: [{}, { tracking_number: 'SHP-1' }] }))).toEqual([['26ABC', 'delivering']]);
    expect(ahamoveEvents({ _id: '26ABC', status: 'LA_LAM' })).toEqual([]);
    expect(ahamoveEvents({ status: 'COMPLETED' })).toEqual([]);
  });

  it('AOFP-769 — chuyến: mỗi điểm một sự kiện; điểm giao xong giữ giờ của nó, điểm sau vẫn đang giao', () => {
    const events = ahamoveEvents({
      _id: '26ABC', status: 'IN PROCESS', pickup_time: 1_800_000_000,
      path: [{}, { status: 'COMPLETED', complete_time: 1_800_000_600 }, { status: 'FAILED', fail_time: 1_800_000_900, fail_comment: 'Khách không nghe máy' }, {}],
    });
    expect(brief(events)).toEqual([['26ABC-1', 'delivered'], ['26ABC-2', 'delivery_fail'], ['26ABC-3', 'delivering']]);
    expect(events[0]?.payload.Time).toBe(new Date(1_800_000_600_000).toISOString());
    expect(events[1]?.payload.Reason).toBe('Khách không nghe máy');
  });

  it('AOFP-769 — tài xế mang hàng về: chỉ điểm thất bại thành "đang hoàn", điểm đã giao không bị kéo theo', () => {
    const order = { _id: '26ABC', status: 'COMPLETED', path: [{}, { status: 'COMPLETED', complete_time: 1 }, { status: 'FAILED', fail_time: 2 }] };
    expect(brief(ahamoveEvents({ ...order, sub_status: 'IN_RETURN' }))).toEqual([['26ABC-1', 'delivered'], ['26ABC-2', 'returning']]);
    expect(brief(ahamoveEvents({ ...order, sub_status: 'RETURNED' }))).toEqual([['26ABC-1', 'delivered'], ['26ABC-2', 'returned']]);
  });

  it('AOFP-769 — callback chỉ kèm một điểm: giữ mã điểm để nơi gọi tra đúng kiện của chuyến', () => {
    const [event] = ahamoveEvents({ _id: '26ABC-2', status: 'IN PROCESS', path: [{}, { status: 'COMPLETED', complete_time: 1_800_000_600 }] });
    expect(event).toMatchObject({ orderCode: '26ABC', stopCode: '26ABC-2', payload: { Status: 'delivered' } });
  });
});
