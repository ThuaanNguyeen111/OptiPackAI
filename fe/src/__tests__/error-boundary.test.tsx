import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { isMissingChunkError } from '../lib/chunk-reload'

const chunkError = new TypeError('Failed to fetch dynamically imported module: https://x/assets/ReturnsPage-abc.js')
function Broken({ error }: { error: Error }): never {
  throw error
}

describe('lỗi khi mở trang không còn làm trắng màn hình', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    sessionStorage.clear()
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('vừa tải lại xong mà vẫn thiếu file → hiện thông báo và nút Tải lại, không lặp', () => {
    sessionStorage.setItem('optipack-chunk-reload-at', String(Date.now()))
    render(<ErrorBoundary><Broken error={chunkError} /></ErrorBoundary>)
    expect(screen.getByRole('alert').textContent).toContain('Web vừa có bản mới')
    expect(screen.getByRole('button', { name: 'Tải lại' })).toBeTruthy()
  })

  it('lỗi khác → báo trang lỗi; sang trang khác thì hiện lại bình thường', () => {
    const view = render(<ErrorBoundary resetKey="/a"><Broken error={new Error('x')} /></ErrorBoundary>)
    expect(screen.getByRole('alert').textContent).toContain('Trang này gặp lỗi')
    view.rerender(<ErrorBoundary resetKey="/b"><p>Trang B</p></ErrorBoundary>)
    expect(screen.getByText('Trang B')).toBeTruthy()
  })

  it('nhận đúng lỗi thiếu file của trang', () => {
    expect(isMissingChunkError(chunkError)).toBe(true)
    expect(isMissingChunkError(new Error('Failed to fetch'))).toBe(false)
  })
})
