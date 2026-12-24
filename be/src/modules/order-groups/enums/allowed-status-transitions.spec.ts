import { GroupFulfillmentStatus } from './group-fulfillment-status.enum';
import { getAllowedNextStatuses, isValidStatusTransition } from './allowed-status-transitions';

//!=============================================
// Luồng: Lấy hàng làm TRƯỚC, Đóng gói (tính gợi ý + duyệt) làm SAU.
//!=============================================
describe('allowed-status-transitions', () => {
  describe('luồng chính MỚI (happy path) — Lấy hàng TRƯỚC, Đóng gói SAU', () => {
    const happyPath: GroupFulfillmentStatus[] = [
      GroupFulfillmentStatus.AWAITING_PACKAGING,
      GroupFulfillmentStatus.PICKING,
      GroupFulfillmentStatus.PICKED,
      GroupFulfillmentStatus.PENDING_APPROVAL,
      GroupFulfillmentStatus.APPROVED_FOR_PACKING,
      GroupFulfillmentStatus.PACKED,
      GroupFulfillmentStatus.SHIPPED,
      GroupFulfillmentStatus.DELIVERED,
    ];

    for (let i = 0; i < happyPath.length - 1; i++) {
      const from = happyPath[i];
      const to = happyPath[i + 1];
      if (from === undefined || to === undefined) {
        throw new Error('Test setup lỗi — happyPath thiếu phần tử.');
      }
      it(`${from} -> ${to} hợp lệ`, () => {
        expect(isValidStatusTransition(from, to)).toBe(true);
      });
    }
  });

  it('Reject gợi ý đóng gói: PENDING_APPROVAL -> PICKED hợp lệ (hàng ĐÃ lấy xong, chỉ tính lại gợi ý, KHÔNG lấy lại)', () => {
    expect(
      isValidStatusTransition(
        GroupFulfillmentStatus.PENDING_APPROVAL,
        GroupFulfillmentStatus.PICKED,
      ),
    ).toBe(true);
  });

  it('Hoàn tác chấp nhận: APPROVED_FOR_PACKING -> PENDING_APPROVAL hợp lệ', () => {
    expect(isValidStatusTransition(
      GroupFulfillmentStatus.APPROVED_FOR_PACKING, GroupFulfillmentStatus.PENDING_APPROVAL,
    )).toBe(true);
  });

  it('Thiếu hàng lúc lấy, duyệt tiếp partial: PARTIAL_NEEDS_REVIEW -> PICKED hợp lệ', () => {
    expect(
      isValidStatusTransition(
        GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
        GroupFulfillmentStatus.PICKED,
      ),
    ).toBe(true);
  });

  it('Thiếu hàng lúc lấy, từ chối luôn: PARTIAL_NEEDS_REVIEW -> AWAITING_PACKAGING hợp lệ (lấy lại từ đầu khi có đủ hàng)', () => {
    expect(
      isValidStatusTransition(
        GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
        GroupFulfillmentStatus.AWAITING_PACKAGING,
      ),
    ).toBe(true);
  });

  it('SHIPPED -> RETURNED hợp lệ (khách trả hàng trước khi ghi nhận delivered)', () => {
    expect(
      isValidStatusTransition(GroupFulfillmentStatus.SHIPPED, GroupFulfillmentStatus.RETURNED),
    ).toBe(true);
  });

  it('DELIVERED -> RETURNED hợp lệ (khách trả hàng sau khi đã giao)', () => {
    expect(
      isValidStatusTransition(GroupFulfillmentStatus.DELIVERED, GroupFulfillmentStatus.RETURNED),
    ).toBe(true);
  });

  it('trả đủ nhóm: tạo phiếu → duyệt → kiểm hàng; từ chối/hủy phiếu quay về delivered', () => {
    expect(isValidStatusTransition(GroupFulfillmentStatus.DELIVERED, GroupFulfillmentStatus.RETURNING)).toBe(true);
    expect(getAllowedNextStatuses(GroupFulfillmentStatus.RETURNING)).toEqual([
      GroupFulfillmentStatus.RETURNED, GroupFulfillmentStatus.DELIVERED,
    ]);
    // returned là trạng thái cuối của hoàn: không sang canceled nữa.
    expect(getAllowedNextStatuses(GroupFulfillmentStatus.RETURNED)).toEqual([GroupFulfillmentStatus.DELIVERED]);
    expect(isValidStatusTransition(GroupFulfillmentStatus.RETURNED, GroupFulfillmentStatus.CANCELED)).toBe(false);
    expect(isValidStatusTransition(GroupFulfillmentStatus.RETURNING, GroupFulfillmentStatus.CANCELED)).toBe(false);
  });

  describe('chặn nhảy trạng thái tùy tiện (invalid transitions) — đặc biệt chặn ĐI THEO ĐÚNG THỨ TỰ CŨ đã bỏ', () => {
    const invalidCases: [GroupFulfillmentStatus, GroupFulfillmentStatus][] = [
      // Nhảy cóc bỏ qua nhiều bước
      [GroupFulfillmentStatus.AWAITING_PACKAGING, GroupFulfillmentStatus.PACKED],
      [GroupFulfillmentStatus.AWAITING_PACKAGING, GroupFulfillmentStatus.SHIPPED],
      [GroupFulfillmentStatus.AWAITING_PACKAGING, GroupFulfillmentStatus.DELIVERED],
      // ĐÚNG THỨ TỰ CŨ (đã bỏ) — không được phép đi tiếp sang duyệt
      // đóng gói khi CHƯA lấy hàng.
      [GroupFulfillmentStatus.AWAITING_PACKAGING, GroupFulfillmentStatus.PENDING_APPROVAL],
      [GroupFulfillmentStatus.PICKED, GroupFulfillmentStatus.PACKED],
      // approved_for_packing -> picking giờ HỢP LỆ (báo món
      // hỏng/thiếu lúc đóng, chọn "trả về lấy hàng") — xem test riêng bên dưới.
      // Đi lùi sai chỗ (không phải đường Reject/Return hợp lệ)
      [GroupFulfillmentStatus.PACKED, GroupFulfillmentStatus.PICKED],
      // shipped -> packed giờ HỢP LỆ (huỷ vận đơn GHN trước khi lấy hàng) — test riêng bên dưới.
      [GroupFulfillmentStatus.APPROVED_FOR_PACKING, GroupFulfillmentStatus.AWAITING_PACKAGING],
      // Từ trạng thái cuối
      [GroupFulfillmentStatus.RETURNING, GroupFulfillmentStatus.PACKED],
      [GroupFulfillmentStatus.RETURNED, GroupFulfillmentStatus.AWAITING_PACKAGING],
      // Đứng yên (không tự chuyển sang chính nó)
      [GroupFulfillmentStatus.PACKED, GroupFulfillmentStatus.PACKED],
    ];

    for (const [from, to] of invalidCases) {
      it(`${from} -> ${to} PHẢI bị chặn (invalid)`, () => {
        expect(isValidStatusTransition(from, to)).toBe(false);
      });
    }
  });

  describe('N1 (29/09/2026, AURELLE_MARKETPLACE_DESIGN.md Mục 9.6) — hủy nhóm khi mọi đơn không còn fulfill được', () => {
    const preCanCancel: GroupFulfillmentStatus[] = [
      GroupFulfillmentStatus.AWAITING_PACKAGING,
      GroupFulfillmentStatus.PICKING,
      GroupFulfillmentStatus.PICKED,
      GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
      GroupFulfillmentStatus.PENDING_APPROVAL,
      GroupFulfillmentStatus.APPROVED_FOR_PACKING,
    ];

    for (const from of preCanCancel) {
      it(`${from} -> CANCELED hợp lệ (chưa đóng gói, cho phép tự động hủy)`, () => {
        expect(
          isValidStatusTransition(from, GroupFulfillmentStatus.CANCELED),
        ).toBe(true);
      });
    }

    // packed -> canceled giờ HỢP LỆ, nhưng chỉ đi qua luồng
    // "đơn hủy sau khi đóng" (kiện chuyển phải tháo) — xem test riêng bên dưới.
    // shipped -> canceled chỉ dành cho hãng làm mất mọi kiện (LostParcelsService) — test riêng bên dưới.
    const postPackedCannotCancel: GroupFulfillmentStatus[] = [
      GroupFulfillmentStatus.DELIVERED,
    ];

    for (const from of postPackedCannotCancel) {
      it(`${from} -> CANCELED PHẢI bị chặn (hàng đã đóng/giao vật lý, không tự hủy ngầm)`, () => {
        expect(
          isValidStatusTransition(from, GroupFulfillmentStatus.CANCELED),
        ).toBe(false);
      });
    }

    it('packed -> CANCELED hợp lệ (05/10/2026: mọi đơn hủy sau khi đóng, kiện phải tháo trả kệ)', () => {
      expect(isValidStatusTransition(GroupFulfillmentStatus.PACKED, GroupFulfillmentStatus.CANCELED)).toBe(true);
    });

    it('approved_for_packing -> PICKING hợp lệ (05/10/2026: sự cố lúc đóng, trả về lấy món thay)', () => {
      expect(
        isValidStatusTransition(GroupFulfillmentStatus.APPROVED_FOR_PACKING, GroupFulfillmentStatus.PICKING),
      ).toBe(true);
    });

    it('CANCELED là trạng thái cuối — không có đường đi tiếp nào', () => {
      expect(getAllowedNextStatuses(GroupFulfillmentStatus.CANCELED)).toEqual([]);
    });
  });

  it('getAllowedNextStatuses trả đúng mảng cho từng trạng thái — không rỗng ngoài dự kiến', () => {
    expect(getAllowedNextStatuses(GroupFulfillmentStatus.SHIPPED)).toEqual(
      expect.arrayContaining([GroupFulfillmentStatus.DELIVERED, GroupFulfillmentStatus.RETURNED, GroupFulfillmentStatus.PACKED]),
    );
    expect(getAllowedNextStatuses(GroupFulfillmentStatus.SHIPPED)).toHaveLength(4);
  });

  it('SHIPPED -> CANCELED hợp lệ: hãng làm mất mọi kiện, hàng gửi lại đi bằng nhóm mới', () => {
    expect(isValidStatusTransition(GroupFulfillmentStatus.SHIPPED, GroupFulfillmentStatus.CANCELED)).toBe(true);
    expect(isValidStatusTransition(GroupFulfillmentStatus.DELIVERED, GroupFulfillmentStatus.CANCELED)).toBe(false);
  });

  it('C4 (14/10/2026) — SHIPPED -> PACKED hợp lệ: huỷ vận đơn ở hãng trước khi lấy hàng để tạo lại', () => {
    expect(isValidStatusTransition(GroupFulfillmentStatus.SHIPPED, GroupFulfillmentStatus.PACKED)).toBe(true);
  });
});
