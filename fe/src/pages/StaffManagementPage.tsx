import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw, Search } from 'lucide-react'
import { fetchUsers, setUserLeave } from '../api/users.api'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { PageHeader } from '../components/ui/PageHeader'
import { Pagination } from '../components/ui/Pagination'
import { usePortal } from '../context/use-portal'
import { formatApiError } from '../lib/api'
import type { AdminUser } from '../types/admin'
import { USER_ROLE_LABELS, UserRole, type UserRole as Role } from '../types/auth'
import { formatDateTime } from '../utils/format'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import { Select } from '../components/ui/Select'
import { LoadingSkeleton } from '../components/ui/Spinner'

const OPERATIONAL_LEAVE_ROLES = new Set<Role>([
  UserRole.WAREHOUSE_STAFF,
  UserRole.PACKAGING_STAFF,
  UserRole.SHIPPING_COORDINATOR,
])

function toLocalInput(iso?: string): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function localInputToIso(value: string): string | undefined {
  if (!value.trim()) return undefined
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return undefined
  return date.toISOString()
}

const ROLE_FILTERS: Array<{ value: 'all' | Role; labelVi: string; labelEn: string }> = [
  { value: 'all', labelVi: 'Tất cả vai trò', labelEn: 'All roles' },
  {
    value: UserRole.WAREHOUSE_STAFF,
    labelVi: USER_ROLE_LABELS[UserRole.WAREHOUSE_STAFF].vi,
    labelEn: USER_ROLE_LABELS[UserRole.WAREHOUSE_STAFF].en,
  },
  {
    value: UserRole.PACKAGING_STAFF,
    labelVi: USER_ROLE_LABELS[UserRole.PACKAGING_STAFF].vi,
    labelEn: USER_ROLE_LABELS[UserRole.PACKAGING_STAFF].en,
  },
  {
    value: UserRole.SHIPPING_COORDINATOR,
    labelVi: USER_ROLE_LABELS[UserRole.SHIPPING_COORDINATOR].vi,
    labelEn: USER_ROLE_LABELS[UserRole.SHIPPING_COORDINATOR].en,
  },
  {
    value: UserRole.STORE_OWNER,
    labelVi: USER_ROLE_LABELS[UserRole.STORE_OWNER].vi,
    labelEn: USER_ROLE_LABELS[UserRole.STORE_OWNER].en,
  },
  {
    value: UserRole.ADMIN,
    labelVi: USER_ROLE_LABELS[UserRole.ADMIN].vi,
    labelEn: USER_ROLE_LABELS[UserRole.ADMIN].en,
  },
]

/**
 * Store Owner chỉ được GET /users (xem danh sách) — không tạo/sửa/xóa.
 * CRUD nhân viên thuộc Admin (`/app/admin`).
 */
export function StaffManagementPage() {
  const { locale } = usePortal()
  const vi = locale === 'vi'

  const [users, setUsers] = useState<AdminUser[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState<'all' | Role>('all')
  const [leaveId, setLeaveId] = useState<string | null>(null)
  const [leaveUntil, setLeaveUntil] = useState('')
  const [leaveNote, setLeaveNote] = useState('')
  const [leaveBusy, setLeaveBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetchUsers({
        page,
        limit: 10,
        ...(roleFilter === 'all' ? {} : { role: roleFilter }),
      })
      setUsers(res.users)
      setTotal(res.total)
    } catch (err: unknown) {
      setError(formatApiError(err))
      setUsers([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [page, roleFilter])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [load])

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return users
    return users.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.employeeCode?.toLowerCase().includes(q) ?? false) ||
        (u.phone?.includes(q) ?? false),
    )
  }, [users, searchQuery])

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <PortalTopBar
        breadcrumbs={[
          { label: 'OptiPackAI', to: '/app' },
          { label: vi ? 'Nhân viên' : 'Staff directory' },
        ]}
      />
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden portal-gutter py-6">
        <PageHeader
          title={vi ? 'Danh sách nhân viên' : 'Staff directory'}
          description={
            <span className="block max-w-xl">
              {vi
                ? 'Đánh dấu nghỉ phép để hệ thống không tự giao việc cho người đó. Tạo hoặc khóa tài khoản do Admin làm.'
                : 'Mark someone on leave so the system stops assigning them work. Admins create or lock accounts.'}
            </span>
          }
          actions={
            <Button variant="secondary" onClick={() => void load()}>
              <RefreshCw className="h-3.5 w-3.5" />
              {vi ? 'Tải lại' : 'Refresh'}
            </Button>
          }
        />

        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-subtle" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={vi ? 'Tìm tên, email, mã NV…' : 'Search name, email, code…'}
              className="w-full pr-3 pl-9"
            />
          </div>
          <Select
            value={String(roleFilter === 'all' ? 'all' : String(roleFilter))}
            onChange={(next) => {
              setPage(1)
              const v = next
              setRoleFilter(v === 'all' ? 'all' : (Number(v) as Role))
            }}
            wrapperClassName="w-auto"
            className="w-auto min-w-40"
            options={[
              ...ROLE_FILTERS.map((opt) => ({ value: String(opt.value === 'all' ? 'all' : String(opt.value)), label: vi ? opt.labelVi : opt.labelEn })),
            ]}
          />
        </div>

        <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-line bg-surface">
          {loading ? (
            <LoadingSkeleton label={vi ? 'Đang tải…' : 'Loading…'} rows={6} className="p-4" />
          ) : error ? (
            <p className="p-6 text-sm text-danger">{error}</p>
          ) : filtered.length === 0 ? (
            <p className="p-6 text-sm text-ink-subtle">
              {vi ? 'Không có nhân viên khớp bộ lọc.' : 'No staff match filters.'}
            </p>
          ) : (
            <Table className="w-full text-left text-sm">
              <TableHeader className="sticky top-0 border-b border-line bg-surface-alt text-xs text-ink-subtle">
                <TableRow>
                  <TableHead className="px-4 py-2.5 font-medium">{vi ? 'Họ tên' : 'Name'}</TableHead>
                  <TableHead className="px-4 py-2.5 font-medium">Email</TableHead>
                  <TableHead className="px-4 py-2.5 font-medium">{vi ? 'Vai trò' : 'Role'}</TableHead>
                  <TableHead className="px-4 py-2.5 font-medium">{vi ? 'Mã NV' : 'Code'}</TableHead>
                  <TableHead className="px-4 py-2.5 font-medium">{vi ? 'Trạng thái' : 'Status'}</TableHead>
                  <TableHead className="px-4 py-2.5 font-medium">
                    {vi ? 'Đăng nhập gần nhất' : 'Last login'}
                  </TableHead>
                  <TableHead className="px-4 py-2.5 font-medium">
                    {vi ? 'Nghỉ phép' : 'Leave'}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="divide-y divide-line">
                {filtered.map((u) => (
                  <TableRow key={u.id} className="hover:bg-surface-alt/80">
                    <TableCell className="px-4 py-2.5 font-medium text-ink">{u.name}</TableCell>
                    <TableCell className="px-4 py-2.5 text-ink-muted">{u.email}</TableCell>
                    <TableCell className="px-4 py-2.5">
                      {USER_ROLE_LABELS[u.role as Role]
                        ? vi
                          ? USER_ROLE_LABELS[u.role as Role].vi
                          : USER_ROLE_LABELS[u.role as Role].en
                        : u.role}
                    </TableCell>
                    <TableCell className="px-4 py-2.5 font-mono text-xs">
                      {u.employeeCode ?? '—'}
                    </TableCell>
                    <TableCell className="px-4 py-2.5">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                          u.active
                            ? 'bg-success-soft text-success'
                            : 'bg-surface-alt text-ink-muted'
                        }`}
                      >
                        {u.active
                          ? vi
                            ? 'Đang hoạt động'
                            : 'Active'
                          : vi
                            ? 'Ngưng'
                            : 'Inactive'}
                      </span>
                    </TableCell>
                    <TableCell className="px-4 py-2.5 text-xs text-ink-muted">
                      {u.lastLoginAt ? formatDateTime(u.lastLoginAt) : '—'}
                    </TableCell>
                    <TableCell className="px-4 py-2.5 text-xs">
                      {OPERATIONAL_LEAVE_ROLES.has(u.role as Role) ? (
                        <div className="space-y-1.5">
                          {u.onLeave ? (
                            <p className="text-warning">
                              {vi ? 'Đang nghỉ' : 'On leave'}
                              {u.onLeaveUntil
                                ? ` · ${formatDateTime(u.onLeaveUntil)}`
                                : ''}
                              {u.onLeaveNote ? ` · ${u.onLeaveNote}` : ''}
                            </p>
                          ) : (
                            <p className="text-ink-muted">
                              {vi ? 'Đi làm' : 'Working'}
                            </p>
                          )}
                          {leaveId === u.id ? (
                            <div className="space-y-1.5">
                              <Input
                                type="datetime-local"
                                value={leaveUntil}
                                onChange={(e) => setLeaveUntil(e.target.value)}
                                className="w-full"
                              />
                              <Input
                                value={leaveNote}
                                onChange={(e) => setLeaveNote(e.target.value)}
                                placeholder={vi ? 'Ghi chú (tuỳ chọn)' : 'Note (optional)'}
                                className="w-full"
                              />
                              <div className="flex flex-wrap gap-1">
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  disabled={leaveBusy}
                                  onClick={() => {
                                    setLeaveBusy(true)
                                    void setUserLeave(u.id, {
                                      on_leave: true,
                                      until: localInputToIso(leaveUntil),
                                      note: leaveNote.trim() || undefined,
                                    })
                                      .then((next) => {
                                        setUsers((rows) =>
                                          rows.map((row) => (row.id === next.id ? next : row)),
                                        )
                                        setLeaveId(null)
                                      })
                                      .catch((err: unknown) => setError(formatApiError(err)))
                                      .finally(() => setLeaveBusy(false))
                                  }}
                                  className="text-xs"
                                >
                                  {vi ? 'Xác nhận nghỉ' : 'Confirm leave'}
                                </Button>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  disabled={leaveBusy}
                                  onClick={() => setLeaveId(null)}
                                  className="text-xs"
                                >
                                  {vi ? 'Hủy' : 'Cancel'}
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={leaveBusy}
                                onClick={() => {
                                  setLeaveId(u.id)
                                  setLeaveUntil(toLocalInput(u.onLeaveUntil))
                                  setLeaveNote(u.onLeaveNote ?? '')
                                }}
                                className="text-xs"
                              >
                                {u.onLeave
                                  ? vi
                                    ? 'Sửa nghỉ'
                                    : 'Edit leave'
                                  : vi
                                    ? 'Bắt đầu nghỉ'
                                    : 'Start leave'}
                              </Button>
                              {u.onLeave ? (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  disabled={leaveBusy}
                                  onClick={() => {
                                    setLeaveBusy(true)
                                    void setUserLeave(u.id, { on_leave: false })
                                      .then((next) => {
                                        setUsers((rows) =>
                                          rows.map((row) => (row.id === next.id ? next : row)),
                                        )
                                      })
                                      .catch((err: unknown) => setError(formatApiError(err)))
                                      .finally(() => setLeaveBusy(false))
                                  }}
                                  className="text-xs"
                                >
                                  {vi ? 'Kết thúc nghỉ' : 'End leave'}
                                </Button>
                              ) : null}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-ink-subtle">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>

        {searchQuery.trim() ? (
          <p className="text-xs text-ink-subtle">
            {vi ? `Hiện ${filtered.length} dòng sau lọc trên trang này.` : `${filtered.length} rows after filtering this page.`}
          </p>
        ) : null}
        <Pagination
          locale={vi ? 'vi' : 'en'}
          rangeStart={(page - 1) * 10 + 1}
          rangeEnd={Math.min(total, page * 10)}
          total={total}
          page={page}
          totalPages={Math.max(1, Math.ceil(total / 10))}
          onPageChange={(next) => {
            if (!loading) setPage(next)
          }}
        />
      </div>
    </div>
  )
}
