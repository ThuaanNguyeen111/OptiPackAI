import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { Select } from '../../components/ui/Select'

const ALL = 'all'

/** Ngừng dùng SKU bán ở nhiều sàn: chọn áp cho mọi sàn hay chỉ một sàn. */
export function RetireSkuDialog({
  vi,
  sku,
  platforms,
  onClose,
  onConfirm,
}: {
  vi: boolean
  sku: string
  platforms: { id: string; name: string }[]
  onClose: () => void
  /** null = mọi sàn; có giá trị = chỉ dòng sàn đó. */
  onConfirm: (only: { id: string; name: string } | null) => void
}) {
  const [scope, setScope] = useState(ALL)
  const only = platforms.find((entry) => entry.id === scope) ?? null

  return (
    <Modal
      open
      onClose={onClose}
      title={vi ? 'Ngừng dùng SKU' : 'Retire SKU'}
      closeLabel={vi ? 'Đóng' : 'Close'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {vi ? 'Hủy' : 'Cancel'}
          </Button>
          <Button variant="danger" onClick={() => onConfirm(only)}>
            {vi ? 'Ngừng dùng' : 'Retire'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-ink-muted">
          {vi
            ? `Ngừng dùng SKU ${sku}? SKU biến mất khỏi danh sách gán ô và đẩy tồn.`
            : `Retire ${sku}? It leaves the assign list and stock push.`}
        </p>
        <Select
          label={vi ? 'Áp dụng cho' : 'Apply to'}
          value={scope}
          onChange={setScope}
          options={[
            { value: ALL, label: vi ? `Mọi sàn (${platforms.map((p) => p.name).join(', ')})` : 'Every platform' },
            ...platforms.map((entry) => ({ value: entry.id, label: vi ? `Chỉ ${entry.name}` : `${entry.name} only` })),
          ]}
        />
      </div>
    </Modal>
  )
}
