import { useCallback, useEffect, useState } from 'react'
import {
  createUserApi,
  deactivateUserApi,
  disableMfaApi,
  fetchUsers,
  reactivateUserApi,
  resetPasswordApi,
  updateUserApi,
} from '../api/users.api'
import { formatApiError } from '../lib/api'
import type {
  AdminUser,
  CreateUserInput,
  Role,
  UpdateUserInput,
} from '../types/admin'

/** Tải đủ danh sách để lọc trạng thái/tìm kiếm đúng; bảng cắt trang ở FE. */
const USERS_FETCH_LIMIT = 100

type UseAdminUsersApi = {
  users: AdminUser[]
  loading: boolean
  usersLoading: boolean
  usersError: string | null
  total: number
  roleFilter: Role | 'all'
  setRoleFilter: (role: Role | 'all') => void
  updateUser: (id: string, patch: UpdateUserInput) => Promise<void>
  resetPassword: (id: string) => Promise<{ temporaryPassword: string }>
  deactivate: (id: string) => Promise<void>
  reactivate: (id: string) => Promise<void>
  disableMfa: (id: string) => Promise<void>
  createUser: (
    user: CreateUserInput,
  ) => Promise<{ temporaryPassword: string }>
}

export function useAdminUsers(): UseAdminUsersApi {
  const [users, setUsers] = useState<AdminUser[]>([])
  const [loading, setLoading] = useState(false)
  const [usersLoading, setUsersLoading] = useState(true)
  const [usersError, setUsersError] = useState<string | null>(null)
  const [total, setTotal] = useState(0)
  const [roleFilter, setRoleFilterState] = useState<Role | 'all'>('all')
  useEffect(() => {
    let cancelled = false
    void fetchUsers({
      page: 1,
      limit: USERS_FETCH_LIMIT,
      role: roleFilter === 'all' ? undefined : roleFilter,
    })
      .then((result) => {
        if (cancelled) return
        setUsersError(null)
        setUsers(result.users)
        setTotal(result.total)
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setUsers([])
          setTotal(0)
          setUsersError(formatApiError(err))
        }
      })
      .finally(() => {
        if (!cancelled) setUsersLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [roleFilter])

  const setRoleFilter = useCallback((role: Role | 'all') => {
    setUsersLoading(true)
    setRoleFilterState(role)
  }, [])

  const updateUser = useCallback(async (id: string, patch: UpdateUserInput) => {
    setLoading(true)
    try {
      const updated = await updateUserApi(id, patch)
      setUsers((prev) =>
        prev.map((u) =>
          u.id === id
            ? {
                ...u,
                ...patch,
                ...updated,
              }
            : u,
        ),
      )
    } finally {
      setLoading(false)
    }
  }, [])

  const resetPassword = useCallback(async (id: string) => {
    setLoading(true)
    try {
      const { temporaryPassword } = await resetPasswordApi(id)
      const until = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString()
      setUsers((prev) =>
        prev.map((u) =>
          u.id === id
            ? {
                ...u,
                mustChangePassword: true,
                mustChangePasswordBy: until,
                lockedUntil: undefined,
                active: true,
              }
            : u,
        ),
      )
      return { temporaryPassword }
    } finally {
      setLoading(false)
    }
  }, [])

  const deactivate = useCallback(async (id: string) => {
    setLoading(true)
    try {
      await deactivateUserApi(id)
      setUsers((prev) =>
        prev.map((u) => (u.id === id ? { ...u, active: false } : u)),
      )
    } finally {
      setLoading(false)
    }
  }, [])

  const reactivate = useCallback(async (id: string) => {
    setLoading(true)
    try {
      await reactivateUserApi(id)
      setUsers((prev) =>
        prev.map((u) => (u.id === id ? { ...u, active: true } : u)),
      )
    } finally {
      setLoading(false)
    }
  }, [])

  const disableMfa = useCallback(async (id: string) => {
    setLoading(true)
    try {
      await disableMfaApi(id)
      setUsers((prev) =>
        prev.map((u) => (u.id === id ? { ...u, mfaEnabled: false } : u)),
      )
    } finally {
      setLoading(false)
    }
  }, [])

  const createUser = useCallback(async (input: CreateUserInput) => {
    setLoading(true)
    try {
      const { user, temporaryPassword } = await createUserApi(input)
      setUsers((prev) => [user, ...prev])
      setTotal((prev) => prev + 1)
      return { temporaryPassword }
    } finally {
      setLoading(false)
    }
  }, [])

  return {
    users,
    loading,
    usersLoading,
    usersError,
    total,
    roleFilter,
    setRoleFilter,
    updateUser,
    resetPassword,
    deactivate,
    reactivate,
    disableMfa,
    createUser,
  }
}
