/**
 * AOFP-848 — tên dễ đọc của một món trong kiện. Mã món của máy là `SKU#n`; kiện gộp nhiều đơn thêm mã đơn sàn đứng
 * trước (`820000043/SKU#n`). Người đóng chỉ cần "SKU · món n". Chỉ khi hai đơn trong cùng danh sách có cùng SKU và
 * cùng số thứ tự thì mới ghi thêm mã đơn để phân biệt.
 */
export function itemLabels(itemKeys: readonly string[], vi: boolean): Map<string, string> {
  const parsed = itemKeys.map((key) => {
    const slash = key.indexOf('/')
    const order = slash >= 0 ? key.slice(0, slash) : ''
    const plain = slash >= 0 ? key.slice(slash + 1) : key
    const match = /^(.*)#(\d+)$/.exec(plain)
    return { key, order, base: match ? `${match[1] ?? ''} · ${vi ? 'món' : 'unit'} ${match[2] ?? ''}` : plain }
  })
  const counts = new Map<string, number>()
  for (const p of parsed) counts.set(p.base, (counts.get(p.base) ?? 0) + 1)
  return new Map(parsed.map((p) => [p.key, (counts.get(p.base) ?? 0) > 1 && p.order ? `${p.base} · ${vi ? 'đơn' : 'order'} ${p.order}` : p.base]))
}
