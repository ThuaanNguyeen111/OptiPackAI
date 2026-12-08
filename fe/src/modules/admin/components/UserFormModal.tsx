import { useState } from 'react'
import { UserCheck } from 'lucide-react'
import type {
  AdminUser,
  CreateUserInput,
  UpdateUserInput,
} from '../../../types/admin'
import { ROLE_VALUES, roleLabelsEN, roleLabelsVN, Role } from '../../../types/admin'
import { Button } from '../../../components/ui/Button'
import { Modal } from '../../../components/ui/Modal'
import { usePortal } from '../../../context/use-portal'
import { USER_ERROR_CODES } from '../../../api/users.api'
import {
  formatApiError,
  getApiErrorCode,
  getApiErrorDetailString,
} from '../../../lib/api'
import { Input } from '../../../components/ui/Input'
import { Select } from '../../../components/ui/Select'

type Props = {
  open: boolean
  onClose: () => void
  user: AdminUser | null
  onSave: (id: string, patch: UpdateUserInput) => Promise<void>
  onCreate?: (
    user: CreateUserInput,
  ) => Promise<{ temporaryPassword: string } | void>
  onReactivate?: (id: string) => Promise<void>
}

export function UserFormModal({
  open,
  onClose,
  user,
  onSave,
  onCreate,
  onReactivate,
}: Props) {
  const { locale } = usePortal()
  const vi = locale === 'vi'
  const isCreate = user === null

  const [email, setEmail] = useState(user?.email ?? '')
  const [name, setName] = useState(user?.name ?? '')
  const [role, setRole] = useState<Role>(user?.role ?? Role.WAREHOUSE_STAFF)
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [address, setAddress] = useState(user?.address ?? '')
  const [employeeCode, setEmployeeCode] = useState(user?.employeeCode ?? '')
  const [department, setDepartment] = useState(user?.department ?? '')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [inactiveUserId, setInactiveUserId] = useState<string | null>(null)

  if (!open) return null

  function handleClose() {
    setFormError(null)
    setInactiveUserId(null)
    onClose()
  }

  async function handleSubmit() {
    if (isCreate && (!name.trim() || !email.trim())) return
    setSaving(true)
    setFormError(null)
    setInactiveUserId(null)
    try {
      if (isCreate) {
        if (!onCreate) {
          return
        }
        await onCreate({
          name: name.trim(),
          email: email.trim(),
          role,
        })
      } else if (user) {
        await onSave(user.id, {
          name: name.trim(),
          role,
          phone: phone.trim() || undefined,
          address: address.trim() || undefined,
          employeeCode: employeeCode.trim() || undefined,
          department: department.trim() || undefined,
        })
      }
      onClose()
    } catch (err: unknown) {
      setFormError(formatApiError(err))
      if (getApiErrorCode(err) === USER_ERROR_CODES.EMAIL_INACTIVE) {
        setInactiveUserId(getApiErrorDetailString(err, 'existingUserId'))
      }
    } finally {
      setSaving(false)
    }
  }

  async function handleReactivateNow() {
    if (!inactiveUserId || !onReactivate) return
    setSaving(true)
    try {
      await onReactivate(inactiveUserId)
      handleClose()
    } catch (err: unknown) {
      setFormError(formatApiError(err))
    } finally {
      setSaving(false)
    }
  }

  const labels = vi ? roleLabelsVN : roleLabelsEN

  return (
    <Modal
      open
      onClose={handleClose}
      busy={saving}
      title={isCreate ? (vi ? 'Tạo người dùng' : 'Create user') : vi ? 'Chỉnh sửa người dùng' : 'Edit user'}
      closeLabel={vi ? 'Đóng' : 'Close'}
      footer={
        <>
          <Button variant="ghost" onClick={handleClose}>
            {vi ? 'Hủy' : 'Cancel'}
          </Button>
          <Button
            onClick={() => void handleSubmit()}
            loading={saving}
            disabled={isCreate && (!email.trim() || !name.trim())}
          >
            {saving ? (vi ? 'Đang lưu…' : 'Saving…') : vi ? 'Lưu' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {formError ? (
          <div className="space-y-2 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2">
            <p className="text-xs leading-relaxed text-danger">{formError}</p>
            {inactiveUserId && onReactivate ? (
              <>
                <p className="text-xs leading-relaxed text-ink-muted">
                  {'Tài khoản cũ sẽ được mở lại với thông tin đã lưu trước đó.'}
                </p>
                <Button
                  variant="primary"
                  className="h-8 min-h-8 w-full text-xs"
                  onClick={() => void handleReactivateNow()}
                  disabled={saving}
                >
                    <UserCheck className="h-3.5 w-3.5" />
                  {vi ? 'Kích hoạt lại ngay' : 'Reactivate now'}
                </Button>
              </>
            ) : null}
          </div>
        ) : null}
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-subtle">
            Email
          </label>
          {isCreate ? (
            <Input
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value)
                if (inactiveUserId) setInactiveUserId(null)
              }}
              placeholder="staff@optipackai.com"
            />
          ) : (
            <div className="rounded-md border border-line bg-surface-sunken px-3 py-2 font-mono text-sm text-ink">
              {user?.email}
            </div>
          )}
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-ink-subtle">
            {vi ? 'Họ và tên' : 'Name'}
          </label>
          <Input
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
            placeholder={vi ? 'Nguyễn Văn A' : 'Full name'}
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-ink-subtle">
            {vi ? 'Vai trò hệ thống' : 'System role'}
          </label>
          <Select
            value={String(role)}
            onChange={(next) => setRole(Number(next) as Role)}
            options={[
              ...ROLE_VALUES.map((r) => ({ value: String(r), label: `${r} · ${labels[r]}` })),
            ]}
          />
        </div>

        {isCreate ? null : (
          <>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-subtle">
                {vi ? 'Số điện thoại' : 'Phone'}
              </label>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0912345678"
                className="font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-subtle">
                {vi ? 'Địa chỉ' : 'Address'}
              </label>
              <Input value={address} onChange={(e) => setAddress(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-subtle">
                {vi ? 'Mã nhân viên' : 'Employee code'}
              </label>
              <Input
                value={employeeCode}
                onChange={(e) => setEmployeeCode(e.target.value)}
                placeholder="NV-045"
                className="font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-subtle">
                {vi ? 'Phòng ban' : 'Department'}
              </label>
              <Input
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder={vi ? 'Kho A' : 'Warehouse A'}
              />
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
