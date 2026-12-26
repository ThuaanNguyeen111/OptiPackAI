import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SectionNav } from './SectionNav'

describe('SectionNav', () => {
  afterEach(() => {
    cleanup()
    window.history.replaceState(null, '', window.location.pathname)
  })

  it('bấm mục thì cuộn tới khối đó, đánh dấu mục đang xem (cả mục cha) và ghi #khối vào địa chỉ', () => {
    const scrolled: string[] = []
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this.id)
    })
    render(
      <main>
        <SectionNav
          label="Trên trang này"
          sections={[
            { id: 'rules', label: 'Quy tắc', children: [{ id: 'rules-box', label: 'Chọn thùng' }] },
            { id: 'sender', label: 'Người gửi' },
          ]}
        />
        <div id="rules">
          <div id="rules-box" />
        </div>
        <div id="sender" />
      </main>,
    )
    expect(screen.getByRole('navigation', { name: 'Trên trang này' })).toBeTruthy()

    fireEvent.click(screen.getByRole('link', { name: 'Người gửi' }))
    expect(scrolled).toEqual(['sender'])
    expect(window.location.hash).toBe('#sender')
    expect(screen.getByRole('link', { name: 'Người gửi' }).getAttribute('aria-current')).toBe('location')
    expect(screen.getByRole('link', { name: 'Quy tắc' }).getAttribute('aria-current')).toBeNull()

    fireEvent.click(screen.getByRole('link', { name: 'Chọn thùng' }))
    expect(screen.getByRole('link', { name: 'Quy tắc' }).getAttribute('aria-current')).toBe('location')
    expect(screen.getByRole('link', { name: 'Chọn thùng' }).getAttribute('aria-current')).toBe('location')
  })

  it('mở trang kèm #khối thì cuộn ngay tới khối đó', () => {
    const scrolled: string[] = []
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this.id)
    })
    window.history.replaceState(null, '', '#sender')
    render(
      <main>
        <SectionNav label="Trên trang này" sections={[{ id: 'rules', label: 'Quy tắc' }, { id: 'sender', label: 'Người gửi' }]} />
        <div id="rules" />
        <div id="sender" />
      </main>,
    )
    expect(scrolled).toEqual(['sender'])
  })
})
