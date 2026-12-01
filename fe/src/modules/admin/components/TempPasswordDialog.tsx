import { useState } from 'react'
import { Copy, KeyRound } from 'lucide-react'
import { Button } from '../../../components/ui/Button'
import { Modal } from '../../../components/ui/Modal'
import { usePortal } from '../../../context/use-portal'

type Props = {
  email: string
  temporaryPassword: string
  reason: 'create' | 'reset'
  onClose: () => void
}

export function TempPasswordDialog({
  email,
  temporaryPassword,
  reason,
  onClose,
}: Props) {
  const { locale } = usePortal()
  const vi = locale === 'vi'
  const [copied, setCopied] = useState(false)

  async function copy() {
    await navigator.clipboard.writeText(temporaryPassword)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  return (
    <Modal
      open
      onClose={onClose}
      icon={<KeyRound className="size-4 text-primary" strokeWidth={1.75} />}
      title={reason === 'create' ? (vi ? 'Tài khoản đã tạo' : 'Account created') : vi ? 'Đã reset mật khẩu' : 'Password reset'}
      closeLabel={vi ? 'Đóng' : 'Close'}
      footer={
        <>
          <Button variant="ghost" onClick={() => void copy()}>
            <Copy />
            {copied ? (vi ? 'Đã copy' : 'Copied') : vi ? 'Copy' : 'Copy'}
          </Button>
          <Button onClick={onClose}>{vi ? 'Đã lưu mật khẩu' : 'I saved it'}</Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="rounded-lg border border-line bg-surface-alt px-3 py-2">
          <p className="text-xs text-ink-subtle">Email</p>
          <p className="font-mono text-sm text-ink">{email}</p>
        </div>
        <div className="rounded-lg border border-primary/25 bg-primary-soft px-3 py-2">
          <p className="text-xs text-ink-subtle">{vi ? 'Mật khẩu tạm' : 'Temporary password'}</p>
          <p className="mt-0.5 font-mono text-sm font-medium text-ink">{temporaryPassword}</p>
        </div>
      </div>
    </Modal>
  )
}
