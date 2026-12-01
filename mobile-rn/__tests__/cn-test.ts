import { cn } from '@/lib/cn';

describe('cn', () => {
  it('lớp sau đè cỡ chữ / độ đậm, giữ màu tên riêng của web', () => {
    expect(cn('font-normal text-sm text-ink', 'font-semibold text-2xl')).toBe('text-ink font-semibold text-2xl');
    expect(cn('text-sm text-ink', 'text-on-primary')).toBe('text-sm text-on-primary');
  });
});
