import type { SmallerBox } from '../../types/packing-plan'
import { formatGAsKg, formatMmAsCm } from '../../utils/units'

const liters = (mm3: number): string => `${(mm3 / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} L`

/** Thanh "đổ nước": khung = sức chứa, phần đầy = cần chứa; tràn thì phần vượt tô đỏ. */
function FillBar({ label, need, capacity, fmt }: { label: string; need: number; capacity: number; fmt: (n: number) => string }) {
  const scale = Math.max(need, capacity, 1)
  const over = need > capacity
  return (
    <div className="space-y-0.5">
      <p className="text-xs text-ink-muted">
        {label}: cần <span className={`font-semibold ${over ? 'text-danger' : 'text-ink'}`}>{fmt(need)}</span> / thùng chứa{' '}
        <span className="font-semibold text-ink">{fmt(capacity)}</span>
        {over ? <span className="text-danger"> — tràn {String(Math.round((need / capacity - 1) * 100))}%</span> : null}
      </p>
      <div className="relative h-2 rounded-full bg-surface-sunken" role="img" aria-label={`${label} ${fmt(need)} trên ${fmt(capacity)}`}>
        <div className="absolute inset-y-0 left-0 rounded-full border border-line" style={{ width: `${String((capacity / scale) * 100)}%` }} />
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-primary"
          style={{ width: `${String((Math.min(need, capacity) / scale) * 100)}%` }}
        />
        {over ? (
          <div
            data-testid="overflow"
            className="absolute inset-y-0 rounded-r-full bg-danger"
            style={{ left: `${String((capacity / scale) * 100)}%`, width: `${String(((need - capacity) / scale) * 100)}%` }}
          />
        ) : null}
      </div>
    </div>
  )
}

function status(b: SmallerBox): { text: string; tone: string } {
  if (b.parcels === null) return { text: 'không vừa', tone: 'text-danger' }
  if (b.parcels > 1) return { text: `phải tách ${String(b.parcels)} kiện`, tone: 'text-warning' }
  return { text: 'vừa nhưng kém hơn', tone: 'text-warning' }
}

/** Số đo đều vừa mà vẫn không dùng được: nói rõ vì sao, khỏi để người xem tự hỏi "vừa sao phải tách?". */
function explain(b: SmallerBox): string {
  const rest = b.reason.replace(/^Cần \d+ thùng\.\s*/, '')
  if (b.parcels === null) return `Đủ thể tích nhưng hình dạng không khớp — máy đã thử các cách đặt, không cách nào vừa. ${b.reason}`
  if (b.parcels > 1) return `Tổng thể tích đủ, nhưng hàng không xếp gọn trong 1 thùng này (hình dạng, cách chồng) nên phải tách ${String(b.parcels)} kiện. ${rest}`
  return rest
}

/** AOFP-699 — "dùng thùng nhỏ hơn được không?": số đo từng thùng nhỏ hơn, phần vượt tô đỏ. */
export function SmallerBoxProof({ boxes }: { boxes: SmallerBox[] }) {
  return (
    <div className="space-y-2">
      {boxes.length === 0 ? <p className="text-sm text-ink-muted">Không có thùng nào nhỏ hơn thùng này trong danh mục đang bật.</p> : null}
      <ul className="divide-y divide-line border-y border-line">
        {boxes.map((b) => {
          const st = status(b)
          const volumeFits = b.itemsVolumeMm3 <= b.innerVolumeMm3
          const weightFits = b.itemsWeightG <= b.maxLoadG
          const lengthFits = b.longestItemMm <= b.longestInnerMm
          return (
            <li key={b.boxCode} className="space-y-1.5 py-2">
              <p className="text-sm text-ink">
                <span className="font-mono font-semibold">{b.boxCode}</span> — <span className={`font-semibold ${st.tone}`}>{st.text}</span>
              </p>
              <FillBar label="Thể tích hàng" need={b.itemsVolumeMm3} capacity={b.innerVolumeMm3} fmt={liters} />
              {!weightFits ? <FillBar label="Cân nặng" need={b.itemsWeightG} capacity={b.maxLoadG} fmt={formatGAsKg} /> : null}
              {!lengthFits ? (
                <p className="text-xs text-danger">
                  Món dài nhất {formatMmAsCm(b.longestItemMm)} cm (đã gập hết mức), cạnh dài nhất của thùng chỉ {formatMmAsCm(b.longestInnerMm)} cm.
                </p>
              ) : null}
              {volumeFits && weightFits && lengthFits ? (
                <p className="text-xs text-ink-muted">{explain(b)}</p>
              ) : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
