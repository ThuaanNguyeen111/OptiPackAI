import type { EstimateLineKind, EstimateReason, PackingEstimate } from '../api/packing-estimate.api'

const REASONS: Record<EstimateReason, { vi: string; en: string }> = {
  fragile: { vi: 'hàng dễ vỡ nên bắt buộc thùng và có vật tư chống sốc', en: 'fragile, so it needs a box and cushioning' },
  box_required: { vi: 'quy cách bắt buộc đóng thùng', en: 'the packaging spec requires a box' },
  mailer: { vi: 'hàng mềm nên đi túi niêm phong', en: 'soft goods, so a mailer is enough' },
  zip_bag: { vi: 'món được bọc túi zip', en: 'the item goes in a zip bag' },
  brand_box: { vi: 'hàng có hộp hãng nên đóng kiện riêng, bọc thùng ngoài', en: 'it has a brand box, so it ships alone in an outer box' },
  compressed: { vi: 'hàng mềm được ép cho xẹp bớt nên dùng bao bì nhỏ hơn', en: 'soft goods are compressed, so smaller packaging is enough' },
  sharp_edge: { vi: 'có cạnh sắc nên bọc xốp hơi riêng', en: 'it has sharp edges, so it gets its own bubble wrap' },
}

const KINDS: Record<EstimateLineKind, { vi: string; en: string }> = {
  box: { vi: 'Thùng', en: 'Box' },
  mailer: { vi: 'Túi niêm phong', en: 'Mailer' },
  material: { vi: 'Vật tư', en: 'Material' },
  zip_bag: { vi: 'Túi zip', en: 'Zip bag' },
}

export function estimateReasonText(reasons: readonly EstimateReason[], vi: boolean): string {
  return reasons.map((r) => (vi ? REASONS[r].vi : REASONS[r].en)).join('; ')
}

export function estimateKindLabel(kind: EstimateLineKind, vi: boolean): string {
  return vi ? KINDS[kind].vi : KINDS[kind].en
}

export function vnd(value: number, vi: boolean): string {
  return `${value.toLocaleString(vi ? 'vi-VN' : 'en-US')} đ`
}

/** Một dòng tóm tắt cho nhóm đơn: "~2 kiện · bao bì 9.300 đ". null = chưa có gì để hiện. */
export function estimateSummary(estimate: PackingEstimate, vi: boolean): string | null {
  if (estimate.parcelCount === 0) return null
  const parcels = vi ? `~${String(estimate.parcelCount)} kiện` : `~${String(estimate.parcelCount)} parcel${estimate.parcelCount === 1 ? '' : 's'}`
  return `${parcels} · ${vi ? 'bao bì' : 'packaging'} ${vnd(estimate.totalVnd, vi)}`
}
