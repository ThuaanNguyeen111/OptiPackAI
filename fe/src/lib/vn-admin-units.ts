/**
 * Danh mục địa giới hành chính MỚI (sau sáp nhập 07/2025): 34 tỉnh / thành và phường theo tỉnh.
 * Dùng cho ô chọn Tỉnh + Phường khi Điều phối sửa địa chỉ gửi hãng. Thư viện nặng ~3 MB nên chỉ nạp khi
 * mở form (import động, tách thành gói riêng) và nhớ lại kết quả.
 */
export type AdminUnit = { id: string; name: string }

type ProvinceRow = { idProvince: string; name: string }
type WardRow = { idCommune: string; name: string }

const wardCache = new Map<string, Promise<AdminUnit[]>>()
let provinceCache: Promise<AdminUnit[]> | null = null

async function divisions() {
  return import('vietnam-divisions-js/v3')
}

export function loadProvinces(): Promise<AdminUnit[]> {
  provinceCache ??= divisions().then(async (lib) =>
    (await lib.getAllProvinces()).map((row: ProvinceRow) => ({ id: row.idProvince, name: row.name.normalize('NFC') })),
  )
  // Lỗi mạng / nạp gói thì lần sau thử lại, không giữ kết quả hỏng.
  provinceCache.catch(() => {
    provinceCache = null
  })
  return provinceCache
}

export function loadWards(provinceId: string): Promise<AdminUnit[]> {
  let cached = wardCache.get(provinceId)
  if (!cached) {
    cached = divisions().then(async (lib) =>
      (await lib.getCommunesByProvinceId(provinceId)).map((row: WardRow) => ({
        id: row.idCommune,
        // 13 phường trong thư viện lưu dạng ký tự tổ hợp (NFD) — chuẩn hoá để so và gửi hãng đúng chuỗi.
        name: row.name.normalize('NFC'),
      })),
    )
    wardCache.set(provinceId, cached)
    cached.catch(() => wardCache.delete(provinceId))
  }
  return cached
}

/** Bỏ dấu, hạ chữ thường, gọn khoảng trắng — để so tên không phụ thuộc cách gõ. */
export function foldName(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** "Thành phố Hồ Chí Minh" / "Tỉnh Đồng Nai" → "ho chi minh" / "dong nai". */
function provinceKey(name: string): string {
  return foldName(name).replace(/^(thanh pho|tinh)\s+/, '')
}

/** Tên tỉnh của đơn ("Hồ Chí Minh") có thể thiếu tiền tố — tìm theo phần tên chính. */
export function findProvince(list: AdminUnit[], name: string): AdminUnit | undefined {
  const key = provinceKey(name)
  if (!key) return undefined
  return list.find((row) => provinceKey(row.name) === key)
}

/** Tên phường của đơn có thể thiếu chữ "Phường / Xã / Đặc khu". */
function wardKey(name: string): string {
  return foldName(name).replace(/^(phuong|xa|dac khu|thi tran)\s+/, '')
}

export function findWard(list: AdminUnit[], name: string): AdminUnit | undefined {
  const key = wardKey(name)
  if (!key) return undefined
  return list.find((row) => foldName(row.name) === foldName(name)) ?? list.find((row) => wardKey(row.name) === key)
}
