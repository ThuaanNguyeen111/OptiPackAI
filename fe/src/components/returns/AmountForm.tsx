import { useState, type ReactNode } from 'react'
import { formatApiError } from '../../lib/api'
import { parseVnd } from '../../lib/return-cost'
import { vnd } from '../dashboard/overview-format'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'

const NOTE_MAX = 500

/** Nhập một số tiền kèm ghi chú: phí chuyến về, tiền hãng bồi thường. Lưu lỗi thì giữ nguyên số đang gõ. */
export function AmountForm({
  label,
  initial,
  max,
  notePlaceholder,
  vi,
  preview,
  onSave,
  onCancel,
  onDirty,
}: {
  label: string
  initial: number | null
  max: number
  notePlaceholder: string
  vi: boolean
  /** Kết quả sau khi lưu, theo số đang gõ (null = số chưa hợp lệ). */
  preview?: (amount: number | null) => ReactNode
  onSave: (amount: number, note: string) => Promise<void>
  onCancel: () => void
  onDirty?: (dirty: boolean) => void
}) {
  const start = initial === null ? '' : String(initial)
  const [text, setText] = useState(start)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const amount = parseVnd(text)

  async function save(): Promise<void> {
    if (amount === null || amount > max) {
      setError(amount === null ? (vi ? 'Nhập số tiền, ví dụ 28000' : 'Enter an amount, for example 28000') : vi ? `Tối đa ${vnd(max)}` : `At most ${vnd(max)}`)
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSave(amount, note.trim())
    } catch (err: unknown) {
      setError(formatApiError(err))
      setBusy(false)
    }
  }

  return (
    <form
      className="ret-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <Input
        label={label}
        autoFocus
        inputMode="numeric"
        autoComplete="off"
        className="text-right tabular-nums"
        value={text}
        error={error ?? undefined}
        onChange={(event) => {
          setText(event.target.value)
          setError(null)
          onDirty?.(event.target.value !== start || note !== '')
        }}
      />
      <Input
        label={vi ? 'Ghi chú' : 'Note'}
        maxLength={NOTE_MAX}
        placeholder={notePlaceholder}
        value={note}
        onChange={(event) => {
          setNote(event.target.value)
          onDirty?.(event.target.value !== '' || text !== start)
        }}
      />
      {preview ? <output className="ret-preview">{preview(amount)}</output> : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={busy}>{vi ? 'Lưu' : 'Save'}</Button>
        <Button size="sm" variant="secondary" disabled={busy} onClick={onCancel}>{vi ? 'Bỏ qua' : 'Cancel'}</Button>
      </div>
    </form>
  )
}
