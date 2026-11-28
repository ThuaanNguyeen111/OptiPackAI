import { useEffect, useState, type FormEvent, type ReactElement } from 'react'
import { login } from '../../api/auth.api'
import { useAuth } from '../../context/use-auth'
import { formatApiError } from '../../lib/api'
import { getDeviceToken } from '../../lib/auth-storage'
import {
  AUTH_EXPIRED_EVENT,
  AUTH_RENEWED_EVENT,
  expiredSessionEmail,
  finishReLogin,
} from '../../lib/session-expiry'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Modal } from '../ui/Modal'

const FORM_ID = 'session-expired-form'

/**
 * AOFP-334 — phiên hết hạn giữa chừng: đăng nhập lại ngay trên trang (form đang điền giữ nguyên),
 * xong thì các thao tác dở được gửi lại. "Đăng xuất" mới về trang đăng nhập.
 */
export function SessionExpiredDialog(): ReactElement | null {
  const { applyLoginSuccess, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mfa, setMfa] = useState('')
  const [needMfa, setNeedMfa] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onExpired = () => {
      setEmail(expiredSessionEmail() ?? '')
      setPassword('')
      setMfa('')
      setNeedMfa(false)
      setError(null)
      setOpen(true)
    }
    const onRenewed = () => setOpen(false)
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired)
    window.addEventListener(AUTH_RENEWED_EVENT, onRenewed)
    return () => {
      window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired)
      window.removeEventListener(AUTH_RENEWED_EVENT, onRenewed)
    }
  }, [])

  if (!open) return null

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const result = await login({
        email: email.trim(),
        password,
        mfa_token: needMfa ? mfa.trim() : undefined,
        device_token: getDeviceToken() ?? undefined,
      })
      if ('mfa_required' in result) {
        setNeedMfa(true)
        return
      }
      applyLoginSuccess(result)
      finishReLogin(true)
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  async function signOut(): Promise<void> {
    finishReLogin(false)
    await logout()
  }

  const canSubmit = email.trim().length > 0 && password.length > 0 && (!needMfa || mfa.trim().length > 0)

  return (
    <Modal
      open
      onClose={() => {}}
      dismissible={false}
      layer="system"
      size="sm"
      title="Phiên đăng nhập đã hết hạn"
      description="Đăng nhập lại để tiếp tục. Dữ liệu đang nhập trên trang vẫn giữ nguyên và thao tác dở sẽ được gửi lại."
      footer={
        <>
          <Button variant="secondary" className="flex-1" disabled={busy} onClick={() => void signOut()}>
            Đăng xuất
          </Button>
          <Button type="submit" form={FORM_ID} className="flex-1" loading={busy} disabled={!canSubmit}>
            Đăng nhập lại
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={(event) => void submit(event)} className="space-y-3">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Input
          label="Email"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          autoComplete="username"
        />
        <Input
          label="Mật khẩu"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
          data-autofocus
        />
        {needMfa ? (
          <Input
            label="Mã xác thực 2 lớp"
            value={mfa}
            onChange={(event) => setMfa(event.target.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
          />
        ) : null}
      </form>
    </Modal>
  )
}
