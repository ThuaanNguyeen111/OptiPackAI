import { mixHex } from '@/lib/mix-hex';

it('trộn màu như color-mix của web', () => {
  expect(mixHex('#1d4ed8', '#000000', 0.68)).toBe('#143593');
  expect(mixHex('#000000', '#ffffff', 1)).toBe('#000000');
  expect(mixHex('#000000', '#ffffff', 0)).toBe('#ffffff');
});
