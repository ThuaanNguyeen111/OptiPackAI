import { beforeText, compare, comparedDays, comparisonText, sentence } from '@optipack/ops-core/dashboard-compare';

const text = (now: number, before: number) => comparisonText(compare(now, before, `${String(before)} ₫`, '13/12 – 19/12', true));

describe('Tổng quan ghi ngày thật của khoảng so sánh', () => {
  it('nhiều ngày: ghi ngày đầu và ngày cuối theo giờ Việt Nam', () => {
    // previousTo là 26/12 lúc 17:00 UTC trừ 7 ngày = 0 giờ 20/12, không tính ngày 20.
    expect(comparedDays({ previousFrom: '2026-12-12T17:00:00Z', previousTo: '2026-12-19T17:00:00Z', generatedAt: '2026-12-26T12:00:00Z' }, true)).toBe('13/12 – 19/12');
  });

  it('xem hôm nay thì ghi "hôm qua", thiếu mốc thì "trước đó"', () => {
    expect(comparedDays({ previousFrom: '2026-12-24T17:00:00Z', previousTo: '2026-12-25T12:00:00Z', generatedAt: '2026-12-26T12:00:00Z' }, true)).toBe('hôm qua');
    expect(comparedDays(undefined, true)).toBe('trước đó');
  });

  it('có phần trăm thì ghi phần trăm, số cũ bằng 0, âm hoặc lệch từ 1.000% thì ghi thẳng', () => {
    expect(text(114, 100)).toBe('tăng 14% so với 13/12 – 19/12');
    expect(text(80, 100)).toBe('giảm 20% so với 13/12 – 19/12');
    expect(text(100, 100)).toBe('không đổi so với 13/12 – 19/12');
    expect(text(5, 0)).toBe('13/12 – 19/12 chưa có');
    expect(text(500, -100)).toBe('13/12 – 19/12: -100 ₫');
    expect(text(1100, 100)).toBe('13/12 – 19/12: 100 ₫');
    expect(sentence(beforeText('1.000 ₫', 'hôm qua', true))).toBe('Hôm qua: 1.000 ₫');
  });
});
