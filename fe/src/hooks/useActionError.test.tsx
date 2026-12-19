import { act, cleanup, render, renderHook, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../components/ui/Toast'
import { useActionError } from './useActionError'

const wrapper = ({ children }: { children: ReactNode }) => <ToastProvider>{children}</ToastProvider>

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('useActionError', () => {
  it('lỗi hiện thành toast không tự tắt', () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useActionError(), { wrapper })
    act(() => {
      result.current.setError('Không lưu được.')
      vi.runOnlyPendingTimers()
    })
    act(() => {
      vi.advanceTimersByTime(30_000)
    })
    expect(screen.getByRole('alert').textContent).toContain('Không lưu được.')
    expect(result.current.error).toBeNull()
  })

  it('báo lại trong cùng lượt thì chỉ hiện câu cuối; huỷ thì không hiện gì', () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useActionError(), { wrapper })
    act(() => {
      result.current.setError('Lỗi chung.')
      result.current.setError('Ô đang chứa mã khác.')
      vi.runOnlyPendingTimers()
    })
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.getByRole('alert').textContent).toContain('Ô đang chứa mã khác.')
    act(() => {
      result.current.setError('Ô vượt sức chứa.')
      result.current.setError(null)
      vi.runOnlyPendingTimers()
    })
    expect(screen.queryByText('Ô vượt sức chứa.')).toBeNull()
  })

  it('không có ToastProvider thì giữ lỗi để hiện tại chỗ', () => {
    function Probe() {
      const { error, setError } = useActionError()
      return (
        <button type="button" onClick={() => setError('Lỗi tại chỗ.')}>
          {error ?? 'ok'}
        </button>
      )
    }
    render(<Probe />)
    act(() => screen.getByRole('button').click())
    expect(screen.getByRole('button').textContent).toBe('Lỗi tại chỗ.')
  })
})
