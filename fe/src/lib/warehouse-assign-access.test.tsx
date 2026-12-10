import { describe, expect, it } from 'vitest'
import { UserRole } from '../types/auth'
import { canClaimUnassignedPick, canReassignPicker } from './warehouse-assign-access'

describe('warehouse assign access', () => {
  it('only Admin may reassign a picker', () => {
    expect(canReassignPicker(UserRole.ADMIN)).toBe(true)
    expect(canReassignPicker(UserRole.WAREHOUSE_STAFF)).toBe(false)
    expect(canReassignPicker(UserRole.STORE_OWNER)).toBe(false)
  })

  it('warehouse staff may claim an unassigned group', () => {
    expect(canClaimUnassignedPick(UserRole.WAREHOUSE_STAFF)).toBe(true)
    expect(canClaimUnassignedPick(UserRole.ADMIN)).toBe(false)
  })
})
