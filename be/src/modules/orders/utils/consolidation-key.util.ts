import { createHash } from 'crypto';
import { isStorefrontPlatform, MarketplacePlatform } from '../../marketplace-integration/enums/platform.enum';

// Chức năng: Chuẩn hóa SĐT (chỉ giữ số, đổi +84 thành 0) để so khớp.
/**
 * ===================================================================
 * CONSOLIDATION KEY — CỐT LÕI TỐI ƯU TỐC ĐỘ CỦA "Mainflow 1"
 * ===================================================================
 * BƯỚC "Matching customer's information?" trong flowchart KHÔNG được
 * phép cài bằng so khớp mờ (regex/fuzzy match tên+SĐT+địa chỉ) — cách
 * đó bắt buộc phải quét TOÀN BỘ đơn chưa fulfill mỗi lần có đơn mới,
 * độ phức tạp O(n) và CHẬM DẦN khi n lớn (n = số đơn chưa xử lý).
 *
 * Thay vào đó: chuẩn hóa SĐT + địa chỉ giao hàng ngay lúc ingest đơn,
 * băm SHA-256 thành 1 chuỗi cố định (`consolidation_key`), lưu kèm mỗi
 * Order, đánh index Mongo trên trường này. "Match" lúc đó chỉ còn là
 * `Order.findOne({ consolidation_key: X, status: { $in: UNFULFILLED } })`
 * — 1 lần tra index B-tree, độ phức tạp O(log n), KHÔNG PHỤ THUỘC vào
 * n tăng lên bao nhiêu.
 *
 * Đánh đổi CHỦ ĐÍCH: 2 đơn cùng SĐT nhưng gõ địa chỉ hơi khác nhau 1 kí
 * tự (vd "Đường 3/2" vs "Đường 3-2") sẽ KHÔNG match — đây là lựa chọn
 * ưu tiên ĐÚNG (tránh gộp nhầm 2 đơn khác nhau) hơn là ưu tiên ĐỦ (bắt
 * hết mọi trường hợp gần giống). Việc gộp sai ảnh hưởng trực tiếp tới
 * khách hàng thật (giao nhầm địa chỉ) — hậu quả nặng hơn nhiều so với
 * việc bỏ sót 1 vài trường hợp có thể gộp mà không gộp.
 * ===================================================================
 */

/**
 * Chuẩn hóa số điện thoại VN về ĐÚNG 1 dạng duy nhất trước khi băm:
 *   - Bỏ mọi ký tự không phải chữ số (khoảng trắng, dấu gạch, ngoặc...)
 *   - Quy các dạng đầu số khác nhau (+84, 84, 0) về CHUNG 1 dạng bắt
 *     đầu bằng "0" — vì Seller Center VN và các nguồn khác nhau có thể
 *     trả về SĐT ở CẢ 3 dạng cho CÙNG 1 số thật.
 */
export function normalizePhoneNumber(phoneRaw: string): string {
  const digitsOnly = phoneRaw.replace(/\D/g, '');

  if (digitsOnly.startsWith('84') && digitsOnly.length === 11) {
    return `0${digitsOnly.slice(2)}`;
  }

  if (digitsOnly.startsWith('0')) {
    return digitsOnly;
  }

  // Số 9-10 chữ số không có tiền tố — giả định thiếu số "0" đầu, thêm vào.
  return `0${digitsOnly}`;
}

// Chức năng: Chuẩn hóa 1 dòng địa chỉ (bỏ dấu, chữ thường, bỏ khoảng trắng thừa).
/**
 * Chuẩn hóa 1 dòng địa chỉ: hạ chữ thường, bỏ khoảng trắng thừa, bỏ dấu
 * tiếng Việt (đơn giản hóa qua NFD + strip diacritics) — GIẢM (không
 * loại bỏ hoàn toàn) khả năng lệch key do khác nhau về CÁCH GÕ, không
 * phải khác nhau về NỘI DUNG địa chỉ.
 */
export function normalizeAddressFragment(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // bỏ dấu
    // "Đ"/"đ" là chữ cái riêng, NFD không tách dấu → gập tay về "d".
    // Thiếu bước này: khách gõ "Nguyễn Văn Đậu" lần này, "Nguyen Van Dau" lần sau
    // → khác key, không gom (phát hiện khi viết bảng trường hợp gom đơn AURELLE).
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

// Chức năng: Phần «sàn» trong khóa gom; 2 website tự làm dùng chung để gộp được với nhau.
/**
 * Tính consolidation_key từ platform + SĐT + dòng địa chỉ đầu tiên + thành
 * phố. Cùng 1 bộ 4 giá trị (sau chuẩn hóa) LUÔN cho ra CÙNG 1 key — thuộc
 * tính bắt buộc để dùng làm điều kiện match qua index.
 *
 * `platform` BẮT BUỘC có mặt trong key — thiếu nó, 2 đơn CÙNG khách hàng
 * nhưng đặt trên 2 SÀN KHÁC NHAU (VD Lazada + TikTok Shop) sẽ băm ra
 * CÙNG 1 key, bị gộp nhầm chung 1 OrderGroup dù có thể 2 mã vận đơn/2 đơn
 * vị vận chuyển hoàn toàn khác nhau.
 */
/**
 * Phần "sàn" trong khoá gộp. Các website tự xây (AURELLE, Chợ Phiên) dùng
 * CHUNG phần này → đơn cùng người nhận ở hai website ra cùng khoá và gộp được (cùng kho, cùng hãng
 * giao). Giữ 'aurelle' để khoá đã lưu của đơn AURELLE không đổi (không phải tính lại).
 */
export function consolidationScope(platform: string): string {
  return isStorefrontPlatform(platform) ? MarketplacePlatform.AURELLE : platform;
}

// Chức năng: Tính khóa gom = băm SHA-256 của sàn + SĐT + địa chỉ + thành phố đã chuẩn hóa.
export function computeConsolidationKey(
  platform: string,
  phoneRaw: string,
  addressLine1Raw: string,
  cityRaw: string,
): string {
  const normalizedPhone = normalizePhoneNumber(phoneRaw);
  const normalizedAddress = normalizeAddressFragment(addressLine1Raw);
  const normalizedCity = normalizeAddressFragment(cityRaw);

  const input = `${consolidationScope(platform)}|${normalizedPhone}|${normalizedAddress}|${normalizedCity}`;

  return createHash('sha256').update(input).digest('hex');
}

// Chức năng: SĐT bị che hoặc quá ngắn thì không dùng để gom (tránh gộp nhầm).
/**
 * SĐT không dùng được để gom: sàn che bớt số (Lazada trả "8**5") hoặc quá
 * ngắn (< 9 chữ số). `normalizePhoneNumber("8**5")` = "085" → mọi khách bị che giống nhau
 * thành CÙNG 1 số, dễ gom nhầm 2 người khác nhau vào 1 nhóm.
 */
export function isUnusablePhone(phoneRaw: string | null | undefined): boolean {
  const raw = phoneRaw ?? '';
  return raw.includes('*') || raw.replace(/\D/g, '').length < 9;
}

// Chức năng: Tính khóa gom theo các trường Admin chọn trong tiêu chí.
/**
 * Khoá gom theo TRƯỜNG ADMIN CHỌN (order_sync_settings). Thứ tự
 * ghép cố định phone → address_line1 → city → full_name, nên với bộ mặc định
 * (phone, address_line1, city) ra ĐÚNG chuỗi của `computeConsolidationKey` cũ
 * → khoá đã lưu trong DB vẫn khớp, không cần tính lại khi chưa đổi cấu hình.
 */
export function computeConsolidationKeyFor(
  platform: string,
  recipient: { full_name?: string | null; phone?: string | null; address_line1?: string | null; city?: string | null },
  keyFields: readonly string[],
  /**
   * Mã riêng của đơn (shop + mã đơn sàn). Khi gom theo SĐT mà SĐT bị che /
   * thiếu (`isUnusablePhone`), khoá nhận mã này thay cho SĐT → đơn KHÔNG tự gom với đơn nào
   * (vẫn liên kết tay được). Không truyền → giữ hành vi cũ.
   */
  orderRef?: string,
): string {
  const parts: string[] = [consolidationScope(platform)];
  if (keyFields.includes('phone')) {
    parts.push(orderRef && isUnusablePhone(recipient.phone) ? `unusable-phone:${orderRef}` : normalizePhoneNumber(recipient.phone ?? ''));
  }
  if (keyFields.includes('address_line1')) parts.push(normalizeAddressFragment(recipient.address_line1 ?? ''));
  if (keyFields.includes('city')) parts.push(normalizeAddressFragment(recipient.city ?? ''));
  if (keyFields.includes('full_name')) parts.push(normalizeAddressFragment(recipient.full_name ?? ''));
  return createHash('sha256').update(parts.join('|')).digest('hex');
}

// Chức năng: Khóa gom riêng cho đơn hỏa tốc (không gộp với đơn khác).
/**
 * Đơn GIAO HỎA TỐC luôn có nhóm riêng: khoá gộp duy nhất theo đơn nên
 * không đơn nào tự gộp vào được (vẫn hiện liên kết "Đi cùng" qua recipient_key).
 */
export function expressConsolidationKey(platform: string, orderRef: string): string {
  return createHash('sha256').update(`${platform}|express|${orderRef}`).digest('hex');
}

// Chức năng: Khóa người nhận không kèm sàn, để liên kết nhóm cùng khách ở các sàn khác nhau.
/**
 * ===================================================================
 * RECIPIENT KEY (Mục 9.5 AURELLE_MARKETPLACE_DESIGN.md)
 * ===================================================================
 * KHÁC HẲN consolidation_key ở trên — key này CỐ Ý KHÔNG kèm platform,
 * để liên kết được 2 nhóm đơn CÙNG 1 khách hàng thật nhưng đặt trên
 * 2 SÀN KHÁC NHAU (VD 1 đơn Lazada + 1 đơn AURELLE, cùng người nhận) —
 * phục vụ "giao chung chuyến" (Mục 9.5), KHÔNG dùng để tự động gộp
 * chung 1 OrderGroup (đó vẫn là việc của consolidation_key, giữ nguyên
 * platform để tránh gộp nhầm 2 vận đơn khác sàn — xem comment ở trên).
 *
 * Công thức đúng Mục 4.2: tên + SĐT + địa chỉ + tỉnh, chuẩn hóa GIỐNG
 * consolidation_key (bỏ dấu, chữ thường, gộp khoảng trắng cho tên/địa
 * chỉ/tỉnh; chuẩn hóa số riêng cho SĐT) — tái dùng lại 2 hàm chuẩn hóa
 * đã có ở trên, không viết lại logic chuẩn hóa lần 2.
 * ===================================================================
 */
export function computeRecipientKey(
  fullNameRaw: string,
  phoneRaw: string,
  addressLine1Raw: string,
  cityRaw: string,
): string {
  const normalizedName = normalizeAddressFragment(fullNameRaw);
  const normalizedPhone = normalizePhoneNumber(phoneRaw);
  const normalizedAddress = normalizeAddressFragment(addressLine1Raw);
  const normalizedCity = normalizeAddressFragment(cityRaw);

  const input = `${normalizedName}|${normalizedPhone}|${normalizedAddress}|${normalizedCity}`;

  return createHash('sha256').update(input).digest('hex');
}
