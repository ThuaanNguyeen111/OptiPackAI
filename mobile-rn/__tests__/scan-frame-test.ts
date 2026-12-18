import { insideFrame } from '@/lib/scan-frame';

const at = (y: number, height = 100) => ({ origin: { x: 65, y }, size: { width: 254, height } });
const frame = { top: 160, bottom: 272 };

it('chỉ nhận mã có tâm trong khung ngắm, bỏ nhãn tầng trên / tầng dưới', () => {
  expect(insideFrame(at(166), frame)).toBe(true);
  expect(insideFrame(at(96), frame)).toBe(false);
  expect(insideFrame(at(240), frame)).toBe(false);
});

it('máy không báo vị trí mã hoặc chưa đo được khung thì vẫn quét được', () => {
  expect(insideFrame(at(0, 0), frame)).toBe(true);
  expect(insideFrame(undefined, frame)).toBe(true);
  expect(insideFrame(at(900), null)).toBe(true);
});
