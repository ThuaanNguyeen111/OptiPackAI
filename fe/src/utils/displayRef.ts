export function displayRef(code: string | null | undefined, fallback = '—'): string {
  const value = code?.trim()
  return value && !/^[\da-f]{24}$/i.test(value) ? value : fallback
}
