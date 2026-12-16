'use client'

import Link from 'next/link'
import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Footer } from '@/components/layout/footer'
import { Header } from '@/components/layout/header'
import { resetCustomerPassword } from '@optipack/storefront-core/api-client'
import { PasswordInput } from '@/components/ui/password-input'

/** 16/12/2026 — đặt lại mật khẩu từ link trong email (?token=…). Xong thì mọi phiên cũ bị đăng xuất. */
function ResetPasswordForm() {
  const token = useSearchParams().get('token') ?? ''
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setError('')
    if (password !== confirm) { setError('Mật khẩu nhập lại không khớp'); return }
    setBusy(true)
    try {
      setMessage((await resetCustomerPassword(token, password)).message)
      localStorage.removeItem('kaira-customer'); window.dispatchEvent(new Event('kaira-auth-changed'))
    } catch (err) { setError(err instanceof Error ? err.message : 'Đặt lại mật khẩu thất bại') }
    finally { setBusy(false) }
  }
  if (!token) return <p className="error">Liên kết đặt lại mật khẩu không hợp lệ. <Link href="/auth/forgot-password" style={{ color: "inherit", fontWeight: 600, textDecoration: "underline", textUnderlineOffset: 3 }}>Gửi lại liên kết</Link></p>
  if (message) return <><p style={{ fontSize: 15, lineHeight: 1.6 }}>{message}</p><Link className="button" href="/auth/login">Đăng nhập</Link></>
  return <form onSubmit={submit}>
    <label className="form-field">Mật khẩu mới<PasswordInput required minLength={8} id="reset-password" name="new-password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
    <label className="form-field">Nhập lại mật khẩu mới<PasswordInput required minLength={8} id="reset-confirm" name="confirm-password" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} /></label>
    {error && <p className="error">{error} {/hết hạn|không hợp lệ/.test(error) ? <Link href="/auth/forgot-password" style={{ color: "inherit", fontWeight: 600, textDecoration: "underline", textUnderlineOffset: 3 }}>Gửi lại liên kết</Link> : null}</p>}
    <button className="button" disabled={busy}>{busy ? 'Đang xử lý...' : 'Đặt mật khẩu mới'}</button>
  </form>
}

export default function ResetPasswordPage() {
  return <><Header /><main className="page-shell"><div className="form-card"><div className="page-title"><span className="eyebrow">Tài khoản</span><h1>Đặt lại mật khẩu</h1></div>
    <Suspense fallback={null}><ResetPasswordForm /></Suspense>
  </div></main><Footer /></>
}
