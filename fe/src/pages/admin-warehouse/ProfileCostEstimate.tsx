import { useEffect, useMemo, useState } from 'react'
import { estimatePacking, type EstimateDraftProfile } from '../../api/packing-estimate.api'
import { useLoad } from '../../hooks/useLoad'
import { CostBreakdown } from '../PackagingCostsPage'

const ESTIMATE_DELAY_MS = 500

const loadEstimate = ({ productId, profile }: { productId: string; profile: EstimateDraftProfile }) =>
  estimatePacking([{ product_id: productId, quantity: 1, profile }])

/**
 * AOFP-763 — khung ước tính trong hộp quy cách SKU: gửi lẻ 1 cái với quy cách ĐANG GÕ (chưa lưu) thì tốn bao nhiêu bao bì.
 * Đổi dễ vỡ / hộp hãng / lớp ngoài là số đổi theo. `profile` null = chưa đủ số đo.
 */
export function ProfileCostEstimate({ productId, profile, vi }: { productId: string; profile: EstimateDraftProfile | null; vi: boolean }) {
  // Chuỗi hoá để gõ lại cùng một giá trị không gọi lại API; chờ ngừng gõ rồi mới tính.
  const typed = profile ? JSON.stringify(profile) : ''
  const [key, setKey] = useState(typed)
  useEffect(() => {
    const timer = window.setTimeout(() => setKey(typed), ESTIMATE_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [typed])
  const query = useMemo(() => (key ? { productId, profile: JSON.parse(key) as EstimateDraftProfile } : null), [productId, key])
  const estimate = useLoad(loadEstimate, query)
  const t = (viText: string, enText: string): string => (vi ? viText : enText)

  return (
    <section aria-busy={estimate.loading} className="space-y-2">
      <h3 className="text-base font-semibold text-ink">{t('Ước tính tiền bao bì', 'Packaging cost estimate')}</h3>
      {!query ? (
        <p className="text-sm text-ink-muted">{t('Nhập đủ dài, rộng, cao và cân nặng để xem ước tính.', 'Enter length, width, height and weight to see the estimate.')}</p>
      ) : estimate.error ? (
        <p className="text-sm text-ink-muted">{t('Chưa tính được ước tính lúc này.', 'The estimate is not available right now.')}</p>
      ) : !estimate.data ? (
        <p className="text-sm text-ink-muted">{t('Đang tính…', 'Estimating…')}</p>
      ) : estimate.data.parcelCount === 0 ? (
        <p className="text-sm text-warning">
          {estimate.data.unplaced.length > 0
            ? t('Không thùng hay túi nào chứa vừa món này. Kiểm lại số đo hoặc thêm cỡ thùng.', 'No box or mailer fits this item. Check the measurements or add a box size.')
            : t('Chưa tính được ước tính cho quy cách này.', 'No estimate for this spec yet.')}
        </p>
      ) : (
        <CostBreakdown estimate={estimate.data} vi={vi} />
      )}
    </section>
  )
}
