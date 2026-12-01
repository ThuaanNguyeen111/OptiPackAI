import { rewriteGroupRefs } from '../../../../scripts/backfill-notification-group-codes';
import { generateGroupCode, groupCodeLabel, parseGroupCode } from './group-code.util';

describe('group-code.util', () => {
  it('sinh + nhận mã nghiệp vụ, nhãn không lộ ID khi thiếu mã', () => {
    expect(parseGroupCode(` ${generateGroupCode(new Date('2026-11-28T18:00:00Z')).toLowerCase()} `)).toMatch(/^NG-261129-[0-9A-F]{10}$/);
    expect(parseGroupCode('6abd0c4cb532bf33a05588c0')).toBeNull();
    expect(groupCodeLabel(null)).toBe('chưa có mã');
  });

  it('thông báo cũ: ID nhóm thô → mã nhóm', () => {
    const id = '6abd0c4cb532bf33a05588c0';
    const codeOf = (hex: string): string | undefined => (hex === id ? 'NG-261001-AAAAAAAAAA' : undefined);
    const tails = new Map([['a05588c0', 'NG-261001-AAAAAAAAAA']]);
    expect(rewriteGroupRefs(`Có kế hoạch đóng gói mới chờ duyệt — Đơn hàng #${id}`, codeOf, tails))
      .toBe('Có kế hoạch đóng gói mới chờ duyệt — Nhóm đơn NG-261001-AAAAAAAAAA');
    expect(rewriteGroupRefs(`gợi ý cho đơn #${id} (1 kiện)`, codeOf, tails)).toBe('gợi ý cho nhóm đơn NG-261001-AAAAAAAAAA (1 kiện)');
    expect(rewriteGroupRefs('QUÁ HẠN đóng gói đơn hỏa tốc …a05588c0', codeOf, tails)).toBe('QUÁ HẠN đóng gói đơn hỏa tốc NG-261001-AAAAAAAAAA');
    expect(rewriteGroupRefs(`Nhóm đơn #${'1'.repeat(24)} chưa đóng gói được`, codeOf, tails)).toBe('Nhóm đơn đã xoá chưa đóng gói được');
    // ID 24 ký tự không phải nhóm: giữ nguyên; lỗi Mongoose cũ → câu chung.
    expect(rewriteGroupRefs(`phiếu ${'2'.repeat(24)}`, codeOf, tails)).toBe(`phiếu ${'2'.repeat(24)}`);
    expect(rewriteGroupRefs(`gặp lỗi: No matching document found for id "${'3'.repeat(24)}" version 0 modifiedPaths "a, b". Kiểm tra`, codeOf, tails))
      .toBe('gặp lỗi: lỗi hệ thống, chi tiết trong nhật ký máy chủ. Kiểm tra');
  });
});
