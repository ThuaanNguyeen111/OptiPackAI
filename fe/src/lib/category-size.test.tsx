import { describe, expect, it } from 'vitest'
import {
  allowsOverCapacity,
  parseSizeScale,
  sizeKindForGroup,
  sizeScaleError,
  sizeScalePlaceholder,
} from './category-size'

describe('size theo nhóm danh mục', () => {
  it('quần áo là size chữ, giày và phụ kiện là size số', () => {
    expect(sizeKindForGroup({ code: 'KA', name: 'Áo' })).toBe('apparel')
    expect(sizeKindForGroup({ code: 'KB', name: 'Quần' })).toBe('apparel')
    expect(sizeKindForGroup({ code: 'QA', name: 'Quần áo' })).toBe('apparel')
    expect(sizeKindForGroup({ code: 'KC', name: 'Giày dép' })).toBe('numeric')
    expect(sizeKindForGroup({ code: 'GIAY', name: 'Giày' })).toBe('numeric')
    expect(sizeKindForGroup({ code: 'DEP', name: 'Dép' })).toBe('numeric')
    expect(sizeKindForGroup({ code: 'KE', name: 'Phụ kiện' })).toBe('numeric')
    expect(sizeKindForGroup({ code: 'KD', name: 'Túi xách' })).toBe('free')
    expect(sizeKindForGroup({ code: 'BB', name: 'Bao bì' })).toBe('free')
  })

  it('chưa chọn nhóm thì không có gợi ý size', () => {
    expect(sizeScalePlaceholder('free')).toBeUndefined()
    expect(sizeScalePlaceholder('apparel')).toBe('S, M, L, XL')
    expect(sizeScalePlaceholder('numeric')).toBe('38, 39, 40')
  })

  it('giày và phụ kiện không được bật xếp vượt sức chứa', () => {
    expect(allowsOverCapacity('numeric')).toBe(false)
    expect(allowsOverCapacity('apparel')).toBe(true)
    expect(allowsOverCapacity('free')).toBe(true)
  })

  it('quần áo từ chối số, giày từ chối chữ', () => {
    expect(sizeScaleError(parseSizeScale('xs, s, m, xl'), 'apparel', true)).toBeNull()
    expect(sizeScaleError(parseSizeScale('38, S'), 'apparel', true)).toContain('38')
    expect(sizeScaleError(parseSizeScale('38, 39, 40.5'), 'numeric', true)).toBeNull()
    expect(sizeScaleError(parseSizeScale('38, M'), 'numeric', true)).toContain('M')
    expect(sizeScaleError([], 'apparel', true)).toContain('ít nhất')
  })
})
