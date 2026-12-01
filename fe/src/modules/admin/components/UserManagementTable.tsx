import { useMemo, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  KeyRound,
  Pencil,
  ShieldOff,
  ShieldCheck,
  UserCheck,
  UserX,
} from 'lucide-react'
import type {
  AdminUser,
  CreateUserInput,
  Role,
  UpdateUserInput,
  UserLockState,
} from '../../../types/admin'
import {
  ROLE_VALUES,
  getUserLockState,
  roleLabelsEN,
  roleLabelsVN,
  Role as RoleEnum,
} from '../../../types/admin'
import { Badge } from '../../../components/ui/Badge'
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog'
import { useAuth } from '../../../context/use-auth'
import { usePortal } from '../../../context/use-portal'
import { formatApiError } from '../../../lib/api'
import { sessionUserId } from '../../../lib/session-user'
import { UserFormModal } from './UserFormModal'
import { Input } from '../../../components/ui/Input'
import { Button } from '../../../components/ui/Button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../../components/ui/Table'
import { Select } from '../../../components/ui/Select'
import { Spinner } from '../../../components/ui/Spinner'

type StatusFilter = 'all' | UserLockState

type Props = {
  users: AdminUser[]
  query?: string
  roleFilter: Role | 'all'
  onRoleFilterChange: (role: Role | 'all') => void
  page: number
  total: number
  limit: number
  onPageChange: (page: number) => void
  usersLoading?: boolean
  onUpdateUser: (id: string, patch: UpdateUserInput) => Promise<void>
  onResetPassword: (id: string) => Promise<void>
  onDeactivate: (id: string) => Promise<void>
  onReactivate: (id: string) => Promise<void>
  onDisableMfa: (id: string) => Promise<void>
  onCreateUser?: (
    user: CreateUserInput,
  ) => Promise<{ temporaryPassword: string } | void>
  creating?: boolean
  onCreatingChange?: (v: boolean) => void
}

function RoleBadge({ role }: { role: Role }) {
  const { locale } = usePortal()
  const label = locale === 'vi' ? roleLabelsVN[role] : roleLabelsEN[role]
  const tone =
    role === RoleEnum.ADMIN
      ? 'primary'
      : role === RoleEnum.STORE_OWNER
        ? 'success'
        : 'default'
  return <Badge tone={tone}>{label}</Badge>
}

function StatusCell({ user }: { user: AdminUser }) {
  const { locale } = usePortal()
  const vi = locale === 'vi'
  const state = getUserLockState(user)

  if (state === 'inactive') {
    return (
      <Badge tone="warning">{vi ? 'Vô hiệu' : 'Deactivated'}</Badge>
    )
  }
  if (state === 'locked_72h') {
    return (
      <div className="flex flex-col gap-1">
        <Badge tone="warning">{vi ? 'Khóa cứng 72h' : 'Hard-locked 72h'}</Badge>
        <span className="text-xs text-warning">
          {vi ? 'Reset PW để mở khóa' : 'Reset PW to unlock'}
        </span>
      </div>
    )
  }
  if (state === 'login_locked') {
    return (
      <Badge tone="warning">{vi ? 'Khóa đăng nhập tạm' : 'Login locked'}</Badge>
    )
  }
  if (state === 'must_change') {
    return (
      <div className="flex flex-col gap-1">
        <Badge tone="success">{vi ? 'Kích hoạt' : 'Active'}</Badge>
        <span className="text-xs text-warning">
          {vi ? 'Cần đổi mật khẩu' : 'Must change password'}
        </span>
      </div>
    )
  }
  return <Badge tone="success">{vi ? 'Kích hoạt' : 'Active'}</Badge>
}

export function UserManagementTable({
  users,
  query = '',
  roleFilter,
  onRoleFilterChange,
  page,
  total,
  limit,
  onPageChange,
  usersLoading = false,
  onUpdateUser,
  onResetPassword,
  onDeactivate,
  onReactivate,
  onDisableMfa,
  onCreateUser,
  creating = false,
  onCreatingChange,
}: Props) {
  const { locale } = usePortal()
  const vi = locale === 'vi'
  const [editing, setEditing] = useState<AdminUser | null>(null)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  // AOFP-335 — xác nhận trước khi vô hiệu hóa / cài lại mật khẩu; không thao tác trên chính mình.
  const { session } = useAuth()
  const me = sessionUserId(session?.accessToken)
  const [confirm, setConfirm] = useState<{ kind: 'deactivate' | 'reset'; user: AdminUser } | null>(null)
  const [typedEmail, setTypedEmail] = useState('')
  const [confirmBusy, setConfirmBusy] = useState(false)
  const [confirmError, setConfirmError] = useState<string | null>(null)
  const selfTitle = vi
    ? 'Không thể thao tác trên tài khoản của chính bạn'
    : 'You cannot do this on your own account'

  function openConfirm(kind: 'deactivate' | 'reset', user: AdminUser) {
    setConfirm({ kind, user })
    setTypedEmail('')
    setConfirmError(null)
  }

  async function runConfirm() {
    if (!confirm) return
    setConfirmBusy(true)
    setConfirmError(null)
    try {
      if (confirm.kind === 'deactivate') await onDeactivate(confirm.user.id)
      else await onResetPassword(confirm.user.id)
      setConfirm(null)
    } catch (err: unknown) {
      setConfirmError(formatApiError(err))
    } finally {
      setConfirmBusy(false)
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return users.filter((u) => {
      if (statusFilter !== 'all' && getUserLockState(u) !== statusFilter) {
        return false
      }
      if (!q) return true
      const hay = [
        u.email,
        u.name,
        u.employeeCode,
        u.department,
        u.phone,
        u.id,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [users, query, statusFilter])

  const totalPages = Math.max(1, Math.ceil(total / limit))
  const rangeStart = total === 0 ? 0 : (page - 1) * limit + 1
  const rangeEnd = Math.min(page * limit, total)

  const filterTabs: Array<{ key: StatusFilter; label: string }> = [
    { key: 'all', label: vi ? 'Tất cả' : 'All' },
    { key: 'active', label: vi ? 'Hoạt động' : 'Active' },
    { key: 'must_change', label: vi ? 'Đổi mật khẩu' : 'Change pass' },
    { key: 'locked_72h', label: vi ? 'Khóa 72h' : 'Locked 72h' },
    { key: 'login_locked', label: vi ? 'Khóa login' : 'Login locked' },
    { key: 'inactive', label: vi ? 'Vô hiệu hóa' : 'Deactivated' },
  ]

  const roleLabels = vi ? roleLabelsVN : roleLabelsEN

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1 rounded-lg border border-line bg-surface p-1">
          {filterTabs.map((tab) => (
            <Button
              variant={statusFilter === tab.key ? 'primary' : 'ghost'}
              size="sm"
              key={tab.key}
              onClick={() => setStatusFilter(tab.key)}
              className="text-xs"
            >
              {tab.label}
            </Button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-xs text-ink-muted">
          <span className="shrink-0">{vi ? 'Vai trò' : 'Role'}</span>
          <Select
            value={String(roleFilter === 'all' ? 'all' : String(roleFilter))}
            onChange={(next) => onRoleFilterChange(
                next === 'all'
                  ? 'all'
                  : (Number(next) as Role),
              )}
            wrapperClassName="w-auto"
            className="w-auto min-w-40"
            options={[
              { value: 'all', label: vi ? 'Tất cả vai trò' : 'All roles' },
              ...ROLE_VALUES.map((r) => ({ value: String(r), label: `${r} · ${roleLabels[r]}` })),
            ]}
          />
        </label>
      </div>

      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <div className="overflow-x-auto">
          <Table className="w-full min-w-[1080px] text-left text-sm text-ink">
            <TableHeader>
              <TableRow className="border-b border-line text-ink-subtle">
                <TableHead className="px-4 py-3 font-medium">
                  {vi ? 'Người dùng' : 'User'}
                </TableHead>
                <TableHead className="px-4 py-3 font-medium">
                  {vi ? 'Vai trò' : 'Role'}
                </TableHead>
                <TableHead className="px-4 py-3 font-medium">
                  {vi ? 'Phòng ban' : 'Dept'}
                </TableHead>
                <TableHead className="px-4 py-3 font-medium">MFA</TableHead>
                <TableHead className="px-4 py-3 font-medium">
                  {vi ? 'Trạng thái' : 'Status'}
                </TableHead>
                <TableHead className="px-4 py-3 font-medium">
                  {vi ? 'Thao tác' : 'Action'}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {usersLoading ? (
                <TableRow>
                  <TableCell colSpan={6} className="px-4 py-10 text-center">
                    <Spinner size="md" className="text-primary" />
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((u) => {
                const state = getUserLockState(u)
                return (
                  <TableRow
                    key={u.id}
                    className={`border-b border-line/70 last:border-0 hover:bg-surface-alt/60 ${
                      state === 'locked_72h' ? 'bg-warning/[0.04]' : ''
                    }`}
                  >
                    <TableCell className="px-4 py-3">
                      <p className="font-medium text-ink">{u.name}</p>
                      <p className="mt-0.5 font-mono text-xs text-ink-tertiary">
                        {u.email}
                      </p>
                      <p className="mt-0.5 font-mono text-xs text-ink-tertiary">
                        {u.id}
                        {u.employeeCode ? ` · ${u.employeeCode}` : ''}
                        {` · ${u.loginType}`}
                      </p>
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <RoleBadge role={u.role} />
                    </TableCell>
                    <TableCell className="px-4 py-3 text-ink-muted">
                      {u.department ?? '—'}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      {u.mfaEnabled ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-success/20 bg-success-soft px-2 py-0.5 text-xs font-medium text-success">
                          <ShieldCheck className="h-3 w-3" strokeWidth={2} />
                          {vi ? 'Bật' : 'On'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full border border-line bg-surface-alt px-2 py-0.5 text-xs font-medium text-ink-subtle">
                          {vi ? 'Chưa' : 'Off'}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <StatusCell user={u} />
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button variant="secondary" size="sm" className="text-xs" onClick={() => setEditing(u)}>
                          <Pencil className="h-3 w-3" />
                          {vi ? 'Sửa' : 'Edit'}
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          className="text-xs"
                          onClick={() => openConfirm('reset', u)}
                          disabled={u.id === me}
                          title={
                            u.id === me
                              ? selfTitle
                              : vi
                                ? 'Sinh mật khẩu tạm + mở khóa 72h'
                                : 'Issue temp password + unlock 72h lock'
                          }
                        >
                          <KeyRound className="h-3 w-3" />
                          {state === 'locked_72h'
                            ? vi
                              ? 'Mở khóa'
                              : 'Unlock'
                            : vi
                            ? 'Cài lại pass'
                            : 'Reset pass'}
                        </Button>
                        {u.mfaEnabled ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            className="text-xs"
                            onClick={() => void onDisableMfa(u.id)}
                            title={
                              vi
                                ? 'Tắt MFA hộ'
                                : 'Disable MFA'
                            }
                          >
                            <ShieldOff className="h-3 w-3" />
                            {vi ? 'Tắt MFA' : 'Disable MFA'}
                          </Button>
                        ) : null}
                        {u.active ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => openConfirm('deactivate', u)}
                            disabled={u.id === me}
                            title={u.id === me ? selfTitle : undefined}
                            className="text-xs text-danger border-danger/40"
                          >
                            <UserX className="h-3 w-3" />
                            {vi ? 'Vô hiệu' : 'Deactivate'}
                          </Button>
                        ) : (
                          <Button variant="secondary" size="sm" className="text-xs" onClick={() => void onReactivate(u.id)}>
                            <UserCheck className="h-3 w-3" />
                            {vi ? 'Kích hoạt lại' : 'Reactivate'}
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })
              )}
            </TableBody>
          </Table>
          {!usersLoading && filtered.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-ink-subtle">
              {vi
                ? 'Không có người dùng khớp bộ lọc.'
                : 'No users match filters.'}
            </p>
          ) : null}
        </div>
        {total > limit ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
            <p className="text-xs text-ink-subtle">
              {vi
                ? `Hiển thị ${rangeStart}–${rangeEnd} / ${total}`
                : `Showing ${rangeStart}–${rangeEnd} of ${total}`}
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1 || usersLoading}
                onClick={() => onPageChange(page - 1)}
                className="text-xs"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                {vi ? 'Trước' : 'Prev'}
              </Button>
              <span className="font-mono text-xs text-ink-subtle">
                {page}/{totalPages}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= totalPages || usersLoading}
                onClick={() => onPageChange(page + 1)}
                className="text-xs"
              >
                {vi ? 'Sau' : 'Next'}
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      <ConfirmDialog
        open={confirm !== null}
        danger={confirm?.kind === 'deactivate'}
        title={
          confirm?.kind === 'deactivate'
            ? vi ? 'Vô hiệu hóa tài khoản' : 'Deactivate account'
            : vi ? 'Cài lại mật khẩu' : 'Reset password'
        }
        description={
          confirm === null
            ? ''
            : confirm.kind === 'deactivate'
              ? vi
                ? `Vô hiệu hóa tài khoản ${confirm.user.name}? Mọi phiên đăng nhập sẽ bị thu hồi ngay.`
                : `Deactivate ${confirm.user.name}? All their sessions are revoked immediately.`
              : vi
                ? `Cài lại mật khẩu cho ${confirm.user.name}? Mật khẩu cũ hết hiệu lực và mọi phiên đăng nhập bị thu hồi.`
                : `Reset the password for ${confirm.user.name}? The old password and all sessions stop working.`
        }
        confirmLabel={
          confirm?.kind === 'deactivate' ? (vi ? 'Vô hiệu hóa' : 'Deactivate') : vi ? 'Cài lại' : 'Reset'
        }
        cancelLabel={vi ? 'Hủy' : 'Cancel'}
        loading={confirmBusy}
        confirmDisabled={
          confirm?.kind === 'deactivate' &&
          typedEmail.trim().toLowerCase() !== confirm.user.email.toLowerCase()
        }
        onConfirm={() => void runConfirm()}
        onCancel={() => setConfirm(null)}
      >
        {confirm?.kind === 'deactivate' ? (
          <label className="mt-3 block text-xs text-ink-muted">
            {vi ? `Gõ ${confirm.user.email} để xác nhận` : `Type ${confirm.user.email} to confirm`}
            <Input
              value={typedEmail}
              onChange={(e) => setTypedEmail(e.target.value)}
              autoComplete="off"
              className="mt-1 w-full"
            />
          </label>
        ) : null}
        {confirmError ? <p className="mt-2 text-xs text-danger">{confirmError}</p> : null}
      </ConfirmDialog>
      <UserFormModal
        key={creating ? 'create' : (editing?.id ?? 'closed')}
        open={creating || editing !== null}
        onClose={() => {
          setEditing(null)
          onCreatingChange?.(false)
        }}
        user={creating ? null : editing}
        onSave={onUpdateUser}
        onCreate={onCreateUser}
        onReactivate={onReactivate}
      />
    </div>
  )
}
