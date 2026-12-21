import { createSteadyGate } from '@/lib/scan-frame';

const gate = () => createSteadyGate({ holdMs: 1000, lostMs: 600, rearmMs: 1000, restMs: 1500 });

/** Camera báo `code` mỗi `step` ms từ `from` tới `to`; trả các thời điểm được nhận. */
function feed(g: ReturnType<typeof gate>, code: string, from: number, to: number, step = 100, paused = false): number[] {
  const accepted: number[] = [];
  for (let t = from; t <= to; t += step) if (g.see(code, t, paused) === 'accept') accepted.push(t);
  return accepted;
}

describe('Cổng quét mã: giữ yên ~1 giây mới nhận (AOFP-680)', () => {
  it('lướt qua dưới 1 giây thì không nhận', () => {
    const g = gate();
    expect(feed(g, 'A-01', 0, 800)).toEqual([]);
    expect(g.see('A-01', 800)).toBe('holding');
  });

  it('giữ đủ 1 giây: nhận đúng một lần, chĩa tiếp mãi không nhận lại', () => {
    const g = gate();
    expect(feed(g, 'A-01', 0, 6000)).toEqual([1000]);
  });

  it('đưa máy ra ≥ 1 giây rồi chĩa lại thì nhận lại (lấy 2 món cùng SKU)', () => {
    const g = gate();
    expect(feed(g, 'SKU', 0, 1200)).toEqual([1000]);
    expect(feed(g, 'SKU', 2400, 3600)).toEqual([3500]); // còn nghỉ tới 2500: giữ tính từ đó
  });

  it('vừa nhận xong: mã khác trong 1,5 giây nghỉ bị bỏ qua, giữ tiếp sau đó mới nhận', () => {
    const g = gate();
    expect(feed(g, 'A-01', 0, 1000)).toEqual([1000]);
    expect(feed(g, 'B-02', 1100, 2500)).toEqual([]);
    expect(feed(g, 'B-02', 2600, 3600)).toEqual([3500]);
  });

  it('mất dấu quá 600 ms thì đếm lại từ đầu', () => {
    const g = gate();
    expect(feed(g, 'A-01', 0, 700)).toEqual([]);
    expect(feed(g, 'A-01', 1400, 2300)).toEqual([]);
    expect(feed(g, 'A-01', 2400, 2400)).toEqual([2400]);
  });

  it('hai nhãn cùng trong khung (đọc xen kẽ): nhận một, nhãn kia bị khoá tới khi rời khung', () => {
    const g = gate();
    const accepted: string[] = [];
    for (let t = 0; t <= 5000; t += 100) {
      const code = t % 200 === 0 ? 'A-01' : 'A-02';
      if (g.see(code, t) === 'accept') accepted.push(code);
    }
    expect(accepted).toEqual(['A-01']);
  });

  it('đang tạm dừng: không bắt đầu giữ, mã vừa nhận vẫn bị khoá khi chạy lại', () => {
    const g = gate();
    expect(feed(g, 'A-01', 0, 1000)).toEqual([1000]);
    expect(feed(g, 'A-01', 1100, 3000, 100, true)).toEqual([]);
    expect(feed(g, 'A-01', 3100, 6000)).toEqual([]);
    expect(feed(g, 'B-02', 0, 2000, 100, true)).toEqual([]);
  });
});
