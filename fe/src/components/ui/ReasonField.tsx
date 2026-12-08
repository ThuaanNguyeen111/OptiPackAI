import type { ReactNode } from 'react'
import { isMeaningfulNote, type ReasonOption, type ReasonValue } from '../../lib/reason-codes'
import { cn } from '../../lib/cn'
import { Input } from './Input'
import { Select } from './Select'

/** Ô chọn lý do; chọn "Khác" thì hiện thêm ô ghi chú bắt buộc. */
export function ReasonField({
  vi,
  label,
  hint,
  options,
  value,
  onChange,
  className,
}: {
  vi: boolean
  label: string
  hint?: ReactNode
  options: ReasonOption[]
  value: ReasonValue
  onChange: (next: ReasonValue) => void
  className?: string
}) {
  const needsNote = value.code === 'other'
  const noteError =
    needsNote && value.note.trim() !== '' && !isMeaningfulNote(value.note)
      ? vi
        ? 'Ghi rõ hơn: ít nhất 10 ký tự, có từ 2 từ trở lên.'
        : 'Say more: at least 10 characters and two words.'
      : undefined
  return (
    <div className={cn('space-y-2', className)}>
      <Select
        label={label}
        hint={needsNote ? undefined : hint}
        placeholder={vi ? 'Chọn lý do…' : 'Choose a reason…'}
        value={value.code}
        options={options.map((o) => ({ value: o.value, label: vi ? o.vi : o.en }))}
        onChange={(code) => onChange({ ...value, code })}
      />
      {needsNote ? (
        <Input
          label={vi ? 'Ghi rõ lý do' : 'Describe the reason'}
          maxLength={300}
          hint={hint}
          value={value.note}
          error={noteError}
          placeholder={vi ? 'VD: Thùng bị ướt 5 cái' : 'e.g. 5 items arrived wet'}
          onChange={(e) => onChange({ ...value, note: e.target.value })}
        />
      ) : null}
    </div>
  )
}
