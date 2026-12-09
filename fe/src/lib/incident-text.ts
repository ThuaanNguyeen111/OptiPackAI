/** Bỏ phần lặp trong câu mô tả của sổ hoạt động: " — Tên người" ở cuối và "(ghi chú)" đi kèm. */
export function cleanIncidentDetail(detail: string, actor: string | null, note: string | null): { detail: string; note: string | null } {
  let text = detail
  let extra = note
  if (actor) {
    const at = text.lastIndexOf(` — ${actor}`)
    if (at >= 0) {
      const tail = text.slice(at + 3 + actor.length).trim()
      text = text.slice(0, at).trim()
      const inParens = /^\((.*)\)$/.exec(tail)
      if (inParens?.[1] && !extra) extra = inParens[1]
    }
  }
  return { detail: text, note: extra }
}
