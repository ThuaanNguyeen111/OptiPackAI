import { createRepeatGuard, isHandoffLink, readHandoffInfo, scanTokenFromLink } from '@/features/handoff/handoff-model';

const token = 'Ab1-_cdefghijklmnopqrstu';

it('lấy mã nối từ link QR quét mã, bỏ link chụp ảnh và chuỗi lạ', () => {
  expect(scanTokenFromLink(`https://optipack.io.vn/quet-ma/${token}`)).toBe(token);
  expect(scanTokenFromLink(` https://optipack.io.vn/quet-ma/${token}?x=1 `)).toBe(token);
  expect(scanTokenFromLink(`https://optipack.io.vn/chup-anh/${token}`)).toBeNull();
  expect(scanTokenFromLink('AO-THUN-M')).toBeNull();
  expect(scanTokenFromLink(`https://optipack.io.vn/quet-ma/${token}extra!`)).toBeNull();
});

it('nhận ra QR nối để không gửi nó như mã hàng', () => {
  expect(isHandoffLink(`https://optipack.io.vn/chup-anh/${token}`)).toBe(true);
  expect(isHandoffLink('A-01-02')).toBe(false);
});

it('cùng mã trong cửa sổ chỉ tính 1 lần, rời mã rồi quét lại thì tính tiếp', () => {
  const allow = createRepeatGuard(2000);
  expect(allow('AO', 0)).toBe(true);
  expect(allow('AO', 500)).toBe(false);
  expect(allow('AO', 2400)).toBe(false); // vẫn chĩa vào mã cũ: cửa sổ dời theo lần thấy gần nhất
  expect(allow('AO', 4500)).toBe(true);
  expect(allow('QUAN', 4600)).toBe(true);
  expect(allow('AO', 4700)).toBe(false); // hai nhãn cùng trong khung: đọc xen kẽ không tính lại
  expect(allow('AO', 6800)).toBe(true);
});

it('đọc bảng web gửi, bỏ dòng hỏng', () => {
  const info = readHandoffInfo({
    kind: 'scan',
    label: 'Lấy hàng G-1023',
    board: {
      note: { text: '✓ Đã lấy 2 × AO', tone: 'success' },
      action: { code: 'OPTIPACK:HOAN-TAT-LAY', label: 'Hoàn tất lấy hàng' },
      items: [{ title: 'AO', done: 2, total: 3, active: true }, { title: '', done: 0, total: 1 }, 'x'],
    },
  });
  expect(info.kind).toBe('scan');
  expect(info.board?.note).toEqual({ text: '✓ Đã lấy 2 × AO', tone: 'success' });
  expect(info.board?.action?.code).toBe('OPTIPACK:HOAN-TAT-LAY');
  expect(info.board?.items).toEqual([{ title: 'AO', subtitle: '', detail: '', done: 2, total: 3, active: true }]);
  expect(readHandoffInfo({ kind: 'photo', label: 'x', board: null }).board).toBeNull();
});
