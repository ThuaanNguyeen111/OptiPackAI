import data from './data/vn-provinces.json';

/**
 * 09/12/2026 — ĐƠN VỊ HÀNH CHÍNH cho form tạo kho: chọn Tỉnh/TP → Quận/Huyện (63 tỉnh kiểu cũ, trước sáp nhập 2025).
 * Dữ liệu tĩnh trong BE: Tổng cục Thống kê (danhmuchanhchinh.gso.gov.vn) qua gói npm hanhchinhvn@1.6.0 (MIT) — 63 tỉnh, 705 quận/huyện.
 * Số nhà, đường, phường do người dùng tự gõ.
 *
 * Viết tắt tỉnh (dùng trong mã kho WH-{viết tắt}-{số}, Thuận chốt 09/12/2026): chữ cái đầu mỗi từ của tên tỉnh
 * (bỏ dấu). Trùng thì tỉnh có mã GSO nhỏ hơn giữ nguyên, tỉnh sau thêm chữ thứ 2 của từ cuối.
 * VD Hà Nội HN, Hà Nam HNA; Quảng Ninh QN, Quảng Nam QNA, Quảng Ngãi QNG; TP Hồ Chí Minh HCM.
 */
export interface VnDistrict {
  code: string;
  fullName: string;
}

export interface VnProvince {
  code: string;
  name: string;
  fullName: string;
  abbr: string;
  districts: VnDistrict[];
}

const PROVINCES: readonly VnProvince[] = (data as { provinces: VnProvince[] }).provinces;
const BY_CODE = new Map(PROVINCES.map((p) => [p.code, p]));

/** Danh sách tỉnh/TP (không kèm quận) cho dropdown. */
export function listProvinces(): Omit<VnProvince, 'districts'>[] {
  return PROVINCES.map(({ code, name, fullName, abbr }) => ({ code, name, fullName, abbr }));
}

export function findProvince(code: string): VnProvince | undefined {
  return BY_CODE.get(code);
}

export function findDistrict(province: VnProvince, districtCode: string): VnDistrict | undefined {
  return province.districts.find((d) => d.code === districtCode);
}

/** Mã kho theo tỉnh: WH-HCM-001, WH-HCM-002… */
export function warehouseCodeFor(abbr: string, seq: number): string {
  return `WH-${abbr}-${String(seq).padStart(3, '0')}`;
}

/** Số thứ tự trong mã kho của tỉnh (WH-HCM-007 → 7); mã không đúng dạng của tỉnh này → null. */
export function warehouseCodeSeq(abbr: string, code: string): number | null {
  const m = new RegExp(`^WH-${abbr}-(\\d{3})$`).exec(code);
  return m?.[1] ? Number(m[1]) : null;
}
