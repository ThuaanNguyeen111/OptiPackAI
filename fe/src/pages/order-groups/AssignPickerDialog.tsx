import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import {
  assignOrderGroup,
  searchOrderGroupStaff,
  type StaffSearchItem,
} from '../../api/order-groups.api'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Radio } from '../../components/ui/Choice'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { Spinner } from '../../components/ui/Spinner'
import { formatApiError } from '../../lib/api'
import type { OrderGroup } from '../../types/order-groups'

/**
 * Admin giao / đổi người lấy hàng cho một nhóm.
 * Chọn một nhân viên kho cụ thể, hoặc để hệ thống tự chọn người đang ít việc nhất.
 */
export function AssignPickerDialog({
  group,
  vi,
  open,
  onClose,
  onAssigned,
}: {
  group: OrderGroup
  vi: boolean
  open: boolean
  onClose: () => void
  /** Gọi sau khi giao xong, kèm nhóm đã cập nhật. */
  onAssigned: (updated: OrderGroup) => void | Promise<void>
}) {
  const [query, setQuery] = useState('')
  const [staff, setStaff] = useState<StaffSearchItem[]>([])
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      setLoading(true)
      void searchOrderGroupStaff(query)
        .then((rows) => {
          if (cancelled) return
          setStaff(rows)
          setSelected((current) =>
            rows.some((row) => row.staffId === current && !row.onLeave) ? current : '',
          )
        })
        .catch((err: unknown) => {
          if (!cancelled) setError(formatApiError(err))
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 220)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [open, query])

  async function assign(staffId?: string): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      const updated = await assignOrderGroup(group.id, staffId)
      await onAssigned(updated)
      onClose()
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy}
      size="md"
      title={vi ? 'Giao người lấy hàng' : 'Assign picker'}
      description={
        group.assignedStaffName
          ? vi
            ? `Hiện đang giao cho ${group.assignedStaffName}.`
            : `Currently assigned to ${group.assignedStaffName}.`
          : vi
            ? 'Nhóm này chưa có người lấy hàng.'
            : 'This group has no picker yet.'
      }
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={() => void assign()}>
            {vi ? 'Để hệ thống tự chọn' : 'Auto-pick'}
          </Button>
          <Button loading={busy} disabled={!selected} onClick={() => void assign(selected)}>
            {vi ? 'Giao cho người đã chọn' : 'Assign selected'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Input
          aria-label={vi ? 'Tìm nhân viên kho' : 'Search warehouse staff'}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={vi ? 'Tìm theo tên hoặc email…' : 'Search by name or email…'}
          prefix={<Search aria-hidden />}
          suffix={loading ? <Spinner label={vi ? 'Đang tìm' : 'Searching'} /> : undefined}
        />
        {staff.length === 0 && !loading ? (
          <p className="text-sm text-ink-muted">{vi ? 'Không có nhân viên nào.' : 'No staff found.'}</p>
        ) : (
          <ul className="max-h-72 space-y-1 overflow-y-auto" aria-label={vi ? 'Nhân viên kho' : 'Warehouse staff'}>
            {staff.map((row) => (
              <li key={row.staffId}>
                <label
                  className={
                    row.onLeave
                      ? 'flex cursor-not-allowed items-center gap-3 rounded-md border border-line px-3 py-2 opacity-60'
                      : 'flex cursor-pointer items-center gap-3 rounded-md border border-line px-3 py-2 hover:bg-surface-alt'
                  }
                >
                  <Radio
                    name="picker"
                    value={row.staffId}
                    checked={selected === row.staffId}
                    disabled={row.onLeave}
                    onChange={() => setSelected(row.staffId)}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">{row.fullName}</span>
                    <span className="block truncate text-xs text-ink-muted">{row.email}</span>
                  </span>
                  <span className="shrink-0 text-xs text-ink-muted tabular-nums">
                    {row.onLeave
                      ? vi
                        ? 'Đang nghỉ phép'
                        : 'On leave'
                      : vi
                        ? `${String(row.activeWorkload)} việc`
                        : `${String(row.activeWorkload)} jobs`}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}
