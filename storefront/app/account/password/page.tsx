'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Footer } from '@/components/layout/footer'
import { Header } from '@/components/layout/header'
import { changeCustomerPassword, getCurrentCustomer } from '@optipack/storefront-core/api-client'
import { PasswordInput } from '@/components/ui/password-input'

/** 16/12/2026 — đổi mật khẩu khi đang đăng nhập. Mọi phiên khác bị đăng xuất, phiên này vẫn giữ. */
export default function ChangePasswordPage() {
  const router = useRouter()
  const [ready, setReady] = useState(false)
  const [form, setForm] = useState({ current: '', next: '', confirm: '' })
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    getCurrentCustomer().then(() => { if (active) setReady(true) }).catch(() => router.replace('/auth/login'))
    return () => { active = false }
  }, [router])
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setError('')
    if (form.next !== form.confirm) { setError('Mật khẩu mới nhập lại không khớp'); return }
    setBusy(true)
    try { setMessage((await changeCustomerPassword(form.current, form.next)).message); setForm({ current: '', next: '', confirm: '' }) }
    catch (err) { setError(err instanceof Error ? err.message : 'Đổi mật khẩu thất bại') }
    finally { setBusy(false) }
  }
  return <><Header /><main className="page-shell"><div className="form-card"><div className="page-title"><span className="eyebrow">Tài khoản</span><h1>Đổi mật khẩu</h1></div>
    {!ready ? null : message ? <><p style={{ fontSize: 15, lineHeight: 1.6 }}>{message}</p><Link className="button" href="/account">Về tài khoản</Link></> : <form onSubmit={submit}>
      <label className="form-field">Mật khẩu hiện tại<PasswordInput required id="current-password" name="current-password" autoComplete="current-password" value={form.current} onChange={(event) => setForm({ ...form, current: event.target.value })} /></label>
      <label className="form-field">Mật khẩu mới<PasswordInput required minLength={8} id="new-password" name="new-password" autoComplete="new-password" value={form.next} onChange={(event) => setForm({ ...form, next: event.target.value })} /></label>
      <label className="form-field">Nhập lại mật khẩu mới<PasswordInput required minLength={8} id="confirm-password" name="confirm-password" autoComplete="new-password" value={form.confirm} onChange={(event) => setForm({ ...form, confirm: event.target.value })} /></label>
      {error && <p className="error">{error}</p>}
      <button className="button" disabled={busy}>{busy ? 'Đang xử lý...' : 'Đổi mật khẩu'}</button>
      <p style={{ marginTop: 20, fontSize: 14, color: "var(--muted, #6b6560)" }}>Quên mật khẩu hiện tại? <Link href="/auth/forgot-password" style={{ color: "inherit", fontWeight: 600, textDecoration: "underline", textUnderlineOffset: 3 }}>Đặt lại qua email</Link></p>
    </form>}
  </div></main><Footer /></>
}
