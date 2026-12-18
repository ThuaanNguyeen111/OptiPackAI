/** Size chữ chuẩn cho nhóm quần áo. */
export const APPAREL_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '2XL', '3XL', '4XL', '5XL'] as const

const APPAREL_SIZE_SET = new Set<string>(APPAREL_SIZES)

/** `apparel` = quần/áo (size chữ). `numeric` = giày/dép/phụ kiện (size số, không xếp vượt). `free` = nhóm khác. */
export type SizeKind = 'apparel' | 'numeric' | 'free'

function tokens(value: string): string[] {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((part) => part.length > 0)
}

function hits(parts: string[], word: string): boolean {
  return parts.some((part) => part === word || part.startsWith(word))
}

export function sizeKindForGroup(group: { code: string; name: string } | null | undefined): SizeKind {
  if (!group) return 'free'
  const parts = tokens(`${group.code} ${group.name}`)
  const shoesOrAccessories =
    hits(parts, 'giay') ||
    hits(parts, 'dep') ||
    parts.some((part) => part.includes('phukien')) ||
    (hits(parts, 'phu') && hits(parts, 'kien'))
  if (shoesOrAccessories) return 'numeric'
  if (hits(parts, 'ao') || hits(parts, 'quan')) return 'apparel'
  return 'free'
}

/** Giày và phụ kiện không được bật xếp vượt sức chứa. */
export function allowsOverCapacity(kind: SizeKind): boolean {
  return kind !== 'numeric'
}

export function parseSizeScale(raw: string): string[] {
  return [
    ...new Set(
      raw
        .toUpperCase()
        .split(/[,;\s]+/)
        .map((part) => part.trim())
        .filter((part) => part.length > 0),
    ),
  ]
}

export function sizeScaleError(sizes: string[], kind: SizeKind, vi: boolean): string | null {
  if (sizes.length === 0) return vi ? 'Nhập ít nhất một size.' : 'Enter at least one size.'
  if (kind === 'apparel') {
    const bad = sizes.filter((size) => !APPAREL_SIZE_SET.has(size))
    if (bad.length === 0) return null
    return vi
      ? `Quần áo chỉ nhận size chữ (XS, S, M, L, XL, XXL…). ${bad.join(', ')} không hợp lệ.`
      : `Clothing only accepts letter sizes (XS, S, M, L, XL, XXL…). ${bad.join(', ')} is not valid.`
  }
  if (kind === 'numeric') {
    const bad = sizes.filter((size) => !/^\d{1,3}(\.\d)?$/.test(size))
    if (bad.length === 0) return null
    return vi
      ? `Giày và phụ kiện chỉ nhận size số (ví dụ 38, 39, 40). ${bad.join(', ')} không hợp lệ.`
      : `Shoes and accessories only accept numeric sizes (for example 38, 39, 40). ${bad.join(', ')} is not valid.`
  }
  const bad = sizes.filter((size) => !/^[A-Z0-9.]{1,6}$/.test(size))
  if (bad.length === 0) return null
  return vi
    ? `Mỗi size 1–6 ký tự chữ hoặc số. ${bad.join(', ')} không hợp lệ.`
    : `Each size must be 1–6 letters or digits. ${bad.join(', ')} is not valid.`
}

export function sizeScalePlaceholder(kind: SizeKind): string | undefined {
  if (kind === 'apparel') return 'S, M, L, XL'
  if (kind === 'numeric') return '38, 39, 40'
  return undefined
}
