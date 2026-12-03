const words = (value: string): string =>
  ` ${value.normalize('NFC').toLowerCase().replace(/[,.]+/g, ' ').replace(/\s+/g, ' ').trim()} `

/**
 * Địa chỉ để HIỂN THỊ: khách hay gõ sẵn phường vào ô số nhà, ghép thêm phường nữa
 * thì lặp. Bỏ đoạn đã có ở phía trước; tỉnh chỉ bỏ khi trùng hẳn một đoạn
 * (tên đường "Hồ Chí Minh" không được làm mất tỉnh). Dữ liệu gửi hãng không đổi.
 */
export function compactAddress(
  street: string | null | undefined,
  ward: string | null | undefined,
  province: string | null | undefined,
): string {
  const kept: string[] = []
  const add = (part: string, isRepeat: (seen: string, next: string) => boolean) => {
    const text = part.trim()
    if (!text) return
    const next = words(text)
    if (kept.some((seen) => isRepeat(words(seen), next))) return
    kept.push(text)
  }
  const contained = (seen: string, next: string) => seen.includes(next)
  for (const part of (street ?? '').split(',')) add(part, contained)
  for (const part of (ward ?? '').split(',')) add(part, contained)
  add(province ?? '', (seen, next) => seen === next)
  return kept.join(', ')
}

/** Lý do hãng không báo giá: bỏ mã lỗi nội bộ (CARRIER_…) khỏi câu hiện cho người dùng. */
export function quoteUnavailableText(reason: string, vi: boolean): string {
  const message = reason.replace(/^[A-Z][A-Z0-9_]+:\s*/, '').trim()
  const lead = vi ? 'Hãng chưa báo giá được' : 'The carrier could not quote this service'
  return message ? `${lead}: ${message}` : `${lead}.`
}
