import {
  BOX_SOURCE_REASONS,
  BOX_SOURCE_REASON_LABELS,
  boxSourceNeedsReason,
  type BoxSourceChoice,
  type BoxSourceInput,
  type BoxSourceReason,
  type PackingBoxSourceParcel,
} from '@/types/packing-plan'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'

type Props = {
  vi: boolean
  info: PackingBoxSourceParcel | undefined
  value: BoxSourceInput
  onChange: (next: BoxSourceInput) => void
}

const FORCED_NEW_LABELS: Record<string, { vi: string; en: string }> = {
  FRAGILE: { vi: 'hàng dễ vỡ chỉ dùng thùng mới', en: 'fragile items need a new box' },
  NOT_REUSABLE: { vi: 'loại thùng này không tái sử dụng', en: 'this box type is not reusable' },
  NO_REUSED_STOCK: { vi: 'hết thùng tái sử dụng', en: 'no reused boxes in stock' },
}

function sourceLabel(source: 'new' | 'reused' | null | undefined, vi: boolean): string {
  if (source === 'new') return vi ? 'thùng mới' : 'new box'
  if (source === 'reused') return vi ? 'thùng tái sử dụng' : 'reused box'
  return '—'
}

export function BoxSourceFields({ vi, info, value, onChange }: Props) {
  const needsReason = boxSourceNeedsReason(value.source, info?.planned)
  const reusedBlocked = info != null && !info.reusedAllowed

  return (
    <div className="mt-2 space-y-1.5 rounded-lg border border-line bg-surface-alt px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-ink-muted">{vi ? 'Nguồn thùng' : 'Box source'}</span>
        <Select
          aria-label={vi ? 'Nguồn thùng' : 'Box source'}
          controlSize="sm"
          wrapperClassName="w-60"
          className="w-60 text-xs"
          value={value.source}
          onChange={(next) => onChange({ source: next as BoxSourceChoice })}
          options={[
            { value: 'auto', label: `${vi ? 'Theo gợi ý' : 'Suggested'} (${sourceLabel(info?.planned, vi)})` },
            { value: 'new', label: vi ? 'Thùng mới' : 'New box' },
            { value: 'reused', label: vi ? 'Thùng tái sử dụng' : 'Reused box', disabled: reusedBlocked },
          ]}
        />
        {info?.forcedNewReason ? (
          <span className="text-ink-muted">
            ({FORCED_NEW_LABELS[info.forcedNewReason]?.[vi ? 'vi' : 'en'] ?? info.forcedNewReason})
          </span>
        ) : null}
        {info?.outOfStock ? (
          <span className="font-semibold text-danger">{vi ? 'Thùng gợi ý đã hết' : 'Suggested box out of stock'}</span>
        ) : null}
      </div>
      {needsReason ? (
        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label={vi ? 'Lý do dùng nguồn thùng khác gợi ý' : 'Reason for another box source'}
            controlSize="sm"
            className="w-60 text-xs"
            placeholder={vi ? '— Lý do —' : '— Reason —'}
            value={value.reason ?? ''}
            onChange={(next) => onChange({ ...value, reason: (next || undefined) as BoxSourceReason | undefined })}
            options={BOX_SOURCE_REASONS.map((r) => ({ value: r, label: BOX_SOURCE_REASON_LABELS[r][vi ? 'vi' : 'en'] }))}
          />
          {value.reason === 'OTHER' ? (
            <Input
              controlSize="sm"
              wrapperClassName="min-w-48 flex-1"
              className="text-xs"
              aria-label={vi ? 'Ghi chú nguồn thùng' : 'Box source note'}
              maxLength={300}
              placeholder={vi ? 'Ghi chú (bắt buộc)' : 'Note (required)'}
              value={value.note ?? ''}
              onChange={(e) => onChange({ ...value, note: e.target.value })}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
