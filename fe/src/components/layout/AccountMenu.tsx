/** B3 — ảnh đại diện ở thanh trên: hồ sơ, đổi sáng / tối, đăng xuất. */
import { useState } from 'react'
import { LogOut, Moon, Sun, UserRound } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/use-auth'
import { usePortal } from '../../context/use-portal'
import { useProfileName } from '../../hooks/useProfileName'
import { useTheme } from '../../hooks/useTheme'
import { initialsOf } from '../../lib/initials'
import { USER_ROLE_LABELS, UserRole } from '../../types/auth'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/DropdownMenu'

export function AccountMenu() {
  const { session, logout } = useAuth()
  const { locale } = usePortal()
  const { theme, toggleTheme } = useTheme()
  const navigate = useNavigate()
  const name = useProfileName()
  const [confirming, setConfirming] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  if (!session) return null

  const vi = locale === 'vi'
  const role = session.role ?? UserRole.STORE_OWNER
  const roleLabel = vi ? USER_ROLE_LABELS[role].vi : USER_ROLE_LABELS[role].en

  async function confirmLogout() {
    setLoggingOut(true)
    try {
      await logout()
      navigate('/login', { replace: true })
    } finally {
      setLoggingOut(false)
      setConfirming(false)
    }
  }

  return (
    <>
      {/* modal={false}: mở hộp xác nhận từ menu mà không bị kẹt khoá chuột. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={vi ? 'Tài khoản' : 'Account'}
            className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {initialsOf(name)}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel className="flex flex-col">
            <span className="truncate">{name ?? (vi ? 'Tài khoản' : 'Account')}</span>
            <span className="truncate text-xs font-normal text-ink-subtle">{roleLabel}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => navigate('/app/profile')}>
            <UserRound /> {vi ? 'Hồ sơ & Cài đặt' : 'Profile & settings'}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={toggleTheme}>
            {theme === 'dark' ? <Sun /> : <Moon />}
            {theme === 'dark' ? (vi ? 'Giao diện sáng' : 'Light mode') : vi ? 'Giao diện tối' : 'Dark mode'}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem destructive onSelect={() => setConfirming(true)}>
            <LogOut /> {vi ? 'Đăng xuất' : 'Log out'}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={confirming}
        title={vi ? 'Đăng xuất' : 'Log out'}
        description={
          vi
            ? 'Bạn có chắc muốn đăng xuất khỏi OptiPackAI? Phiên làm việc hiện tại sẽ kết thúc.'
            : 'Are you sure you want to log out of OptiPackAI? Your current session will end.'
        }
        confirmLabel={vi ? 'Đăng xuất' : 'Log out'}
        cancelLabel={vi ? 'Hủy' : 'Cancel'}
        loading={loggingOut}
        onConfirm={() => void confirmLogout()}
        onCancel={() => setConfirming(false)}
      />
    </>
  )
}
