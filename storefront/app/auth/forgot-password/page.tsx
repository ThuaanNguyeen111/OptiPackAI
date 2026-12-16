'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Footer } from '@/components/layout/footer'
import { Header } from '@/components/layout/header'
import { forgotCustomerPassword } from '@optipack/storefront-core/api-client'

/** 16/12/2026 — quên mật khẩu (như OptiPack): nhập email, shop gửi link đặt lại (hạn 30 phút). */
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError('')
    try { setMessage((await forgotCustomerPassword(email.trim())).message) }
    catch (err) { setError(err instanceof Error ? err.message : 'Không gửi được yêu cầu, vui lòng thử lại') }
    finally { setBusy(false) }
  }
  return <><Header /><main className="page-shell"><div className="form-card"><div className="page-title"><span className="eyebrow">Tài khoản</span><h1>Quên mật khẩu</h1></div>
    {message ? <p style={{ fontSize: 15, lineHeight: 1.6 }}>{message} Liên kết có hiệu lực 30 phút.</p> : <form onSubmit={submit}>
      <p style={{ marginTop: 0, fontSize: 14, color: "var(--muted, #6b6560)" }}>Nhập email bạn đã dùng để đăng ký. Shop sẽ gửi liên kết đặt lại mật khẩu vào hộp thư của bạn.</p>
      <label className="form-field">Email<input required id="forgot-email" name="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      {error && <p className="error">{error}</p>}
      <button className="button" disabled={busy}>{busy ? 'Đang gửi...' : 'Gửi liên kết đặt lại'}</button>
    </form>}
    <p style={{ marginTop: 20, fontSize: 14, color: "var(--muted, #6b6560)" }}><Link href="/auth/login" style={{ color: "inherit", fontWeight: 600, textDecoration: "underline", textUnderlineOffset: 3 }}>Quay lại đăng nhập</Link></p>
  </div></main><Footer /></>
}
