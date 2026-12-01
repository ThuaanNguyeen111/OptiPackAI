/** Chữ viết tắt cho ảnh đại diện: "Nguyễn Minh Anh" → "NA". */
export function initialsOf(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  const first = parts[0] ?? ''
  if (parts.length === 1) return first.slice(0, 2).toUpperCase()
  return `${first[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase()
}
