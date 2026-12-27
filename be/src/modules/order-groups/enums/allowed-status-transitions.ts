import { GroupFulfillmentStatus } from './group-fulfillment-status.enum';

/**
 * ===================================================================
 * Map trạng thái hợp lệ KẾ TIẾP — dùng CHUNG cho cả 5 endpoint
 * pick/pack/ship/deliver/return (sắp code), định nghĩa 1 LẦN DUY NHẤT
 * để tránh mỗi endpoint tự viết if/else riêng rồi lệch nhau.
 * ===================================================================
 * Theo đúng tinh thần BR-11 (UC-07, Report 1): không cho phép nhảy
 * trạng thái tùy tiện — mỗi trạng thái chỉ được đi tới ĐÚNG 1-2 trạng
 * thái kế tiếp hợp lý về nghiệp vụ.
 * ===================================================================
 */
const ALLOWED_TRANSITIONS: Record<
  GroupFulfillmentStatus,
  GroupFulfillmentStatus[]
> = {
  [GroupFulfillmentStatus.AWAITING_PACKAGING]: [
    GroupFulfillmentStatus.PICKING,
    GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
    GroupFulfillmentStatus.CANCELED,
  ],
  [GroupFulfillmentStatus.PICKING]: [
    GroupFulfillmentStatus.PICKED,
    GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
    GroupFulfillmentStatus.CANCELED,
  ],
  // Lấy hàng làm TRƯỚC,
  // Đóng gói (tính gợi ý + duyệt) làm SAU. Lý do nghiệp vụ: Packaging Staff cần nhìn hàng
  // THẬT đã lấy về rồi mới quyết định đóng gói thế nào, không quyết
  // định trước khi biết chắc có đủ hàng hay không.
  //
  // PICKED đi tới PENDING_APPROVAL
  // — generateFallbackRecommendation() (packaging.service.ts) CHỈ
  // gọi được khi group đang PICKED (điều kiện tự động thực thi qua
  // đúng bảng này, không cần check riêng trong service).
  [GroupFulfillmentStatus.PICKED]: [
    GroupFulfillmentStatus.PENDING_APPROVAL,
    // Kế hoạch bị từ chối → trả về lấy hàng (món hỏng/nhầm phải lấy lại).
    GroupFulfillmentStatus.PICKING,
    GroupFulfillmentStatus.CANCELED,
  ],
  // PARTIAL_NEEDS_REVIEW KHÔNG tự động đi tiếp — chỉ 2 đường: duyệt
  // tiếp (đi PICKED, coi như lấy xong phần có sẵn) hoặc từ chối (quay
  // lại AWAITING_PACKAGING, lấy lại từ đầu khi có đủ hàng).
  [GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW]: [
    GroupFulfillmentStatus.PICKED,
    GroupFulfillmentStatus.AWAITING_PACKAGING,
    // Từ chối partial: mở lượt lấy mới NGAY (không còn
    // dừng ở awaiting_packaging, nơi không có API nào đưa nhóm đi tiếp).
    GroupFulfillmentStatus.PICKING,
    GroupFulfillmentStatus.CANCELED,
  ],
  // Reject giờ quay về PICKED (không phải AWAITING_PACKAGING như bản
  // cũ) — hàng ĐÃ lấy xong rồi, Reject chỉ có nghĩa "gợi ý đóng gói
  // tính sai/không phù hợp", KHÔNG có nghĩa "lấy sai hàng" — không
  // cần lấy lại, chỉ cần tính lại gợi ý (generate lại từ PICKED).
  [GroupFulfillmentStatus.PENDING_APPROVAL]: [
    GroupFulfillmentStatus.APPROVED_FOR_PACKING,
    GroupFulfillmentStatus.PICKED,
    // AOFP-772 — trả về lấy hàng gọi thẳng khi kế hoạch chờ chấp nhận (không qua từ chối).
    GroupFulfillmentStatus.PICKING,
    GroupFulfillmentStatus.CANCELED,
  ],
  // Đóng gói vật lý (pack) diễn ra NGAY SAU khi duyệt xong gợi ý
  // (PICKING/PICKED đã xảy ra TRƯỚC, ở đầu luồng).
  [GroupFulfillmentStatus.APPROVED_FOR_PACKING]: [
    GroupFulfillmentStatus.PACKED,
    // Hoàn tác chấp nhận đóng gói trước khi từng niêm phong kiện nào.
    GroupFulfillmentStatus.PENDING_APPROVAL,
    // 1 đơn trong nhóm bị hủy sau khi đã duyệt: phương
    // án cũ chứa hàng đơn đã hủy, phải vô hiệu hóa và tính lại từ `picked`.
    GroupFulfillmentStatus.PICKED,
    GroupFulfillmentStatus.CANCELED,
    // Báo món hỏng/thiếu lúc đóng, chọn "trả về lấy hàng":
    // kế hoạch bị thay, nhóm quay lại lượt lấy hiện tại để lấy món thay.
    GroupFulfillmentStatus.PICKING,
  ],
  // Mọi đơn bị hủy SAU khi đã đóng (chưa giao): nhóm hủy,
  // các kiện chuyển "phải tháo" và nhân viên tháo kiện trả hàng về kệ.
  // Hoàn tác niêm phong 1 kiện của nhóm đã `packed` (chưa giao):
  // nhóm quay lại approved_for_packing để đóng lại kiện đó.
  [GroupFulfillmentStatus.PACKED]: [
    GroupFulfillmentStatus.SHIPPED,
    GroupFulfillmentStatus.CANCELED,
    GroupFulfillmentStatus.APPROVED_FOR_PACKING,
  ],
  [GroupFulfillmentStatus.SHIPPED]: [
    GroupFulfillmentStatus.DELIVERED,
    GroupFulfillmentStatus.RETURNED,
    // CHỈ ShipmentsService dùng: huỷ vận đơn ở hãng (GHN) trước khi hãng
    // lấy hàng → nhóm đơn quay về "đã đóng gói" để tạo lại vận đơn. Hàng chưa rời kho.
    GroupFulfillmentStatus.PACKED,
    // CHỈ LostParcelsService dùng: hãng làm mất mọi kiện → nhóm kết thúc, hàng gửi lại đi bằng nhóm mới.
    GroupFulfillmentStatus.CANCELED,
  ],
  [GroupFulfillmentStatus.DELIVERED]: [GroupFulfillmentStatus.RETURNING, GroupFulfillmentStatus.RETURNED],
  [GroupFulfillmentStatus.RETURNING]: [GroupFulfillmentStatus.RETURNED, GroupFulfillmentStatus.DELIVERED],
  // returned là trạng thái CUỐI của hoàn (báo cáo không lẫn với hủy); chỉ quay
  // về đã giao khi hủy phiếu trả trước lúc nhận hàng.
  [GroupFulfillmentStatus.RETURNED]: [GroupFulfillmentStatus.DELIVERED],
  [GroupFulfillmentStatus.CANCELED]: [],
};

// Chức năng: Kiểm 1 lần đổi trạng thái nhóm có nằm trong bảng cho phép không.
export function isValidStatusTransition(
  from: GroupFulfillmentStatus,
  to: GroupFulfillmentStatus,
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

// Chức năng: Các trạng thái nhóm được phép đi tới từ trạng thái hiện tại.
export function getAllowedNextStatuses(
  from: GroupFulfillmentStatus,
): GroupFulfillmentStatus[] {
  return ALLOWED_TRANSITIONS[from];
}
