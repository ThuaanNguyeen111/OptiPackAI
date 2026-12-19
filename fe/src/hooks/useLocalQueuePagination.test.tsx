import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useLocalQueuePagination, usePagedTable } from './useLocalQueuePagination'

describe('usePagedTable', () => {
  it('cắt trang và về trang 1 khi đổi số dòng / danh sách', () => {
    const first = Array.from({ length: 25 }, (_, i) => i)
    const { result, rerender } = renderHook(
      ({ items }: { items: number[] }) => usePagedTable(items, 10),
      { initialProps: { items: first } },
    )

    expect(result.current.total).toBe(25)
    expect(result.current.pagedItems).toEqual(first.slice(0, 10))
    expect(result.current.rangeStart).toBe(1)
    expect(result.current.rangeEnd).toBe(10)

    act(() => result.current.setPage(3))
    expect(result.current.page).toBe(3)
    expect(result.current.pagedItems).toEqual(first.slice(20, 25))

    act(() => result.current.setPageSize(20))
    expect(result.current.pageSize).toBe(20)
    expect(result.current.page).toBe(1)
    expect(result.current.pagedItems).toEqual(first.slice(0, 20))

    const next = first.slice(0, 5)
    rerender({ items: next })
    expect(result.current.page).toBe(1)
    expect(result.current.pagedItems).toEqual(next)
    expect(result.current.totalPages).toBe(1)
  })
})

describe('useLocalQueuePagination', () => {
  it('giữ trang hiện tại khi danh sách chỉ nối thêm phần tử cũ', () => {
    const first = Array.from({ length: 20 }, (_, i) => ({ id: i }))
    const { result, rerender } = renderHook(
      ({ items }: { items: { id: number }[] }) => useLocalQueuePagination(items, 10),
      { initialProps: { items: first } },
    )

    act(() => result.current.setPage(2))
    expect(result.current.page).toBe(2)

    rerender({ items: [...first, { id: 20 }, { id: 21 }] })
    expect(result.current.page).toBe(2)
    expect(result.current.total).toBe(22)

    const replaced = Array.from({ length: 5 }, (_, i) => ({ id: i }))
    rerender({ items: replaced })
    expect(result.current.page).toBe(1)
    expect(result.current.total).toBe(5)
  })

  it('stays on the current page when a row is edited in place', () => {
    const first = Array.from({ length: 12 }, (_, i) => ({ key: `row-${i}`, keepExtra: false }))
    const { result, rerender } = renderHook(
      ({ items }: { items: { key: string; keepExtra: boolean }[] }) => useLocalQueuePagination(items, 5),
      { initialProps: { items: first } },
    )

    act(() => result.current.setPage(2))
    expect(result.current.page).toBe(2)

    const edited = first.map((row, i) => (i === 6 ? { ...row, keepExtra: true } : { ...row }))
    rerender({ items: edited })
    expect(result.current.page).toBe(2)
    expect(result.current.pagedItems[1]).toEqual({ key: 'row-6', keepExtra: true })
  })
})
