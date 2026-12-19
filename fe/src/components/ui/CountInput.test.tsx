import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CountInput } from './Input'

afterEach(cleanup)

describe('CountInput', () => {
  it('blocks decimal, exponent and minus keys', () => {
    render(<CountInput aria-label="Số lượng" defaultValue={1} />)
    const input = screen.getByLabelText('Số lượng')
    for (const key of ['.', ',', 'e', '-']) {
      expect(fireEvent.keyDown(input, { key })).toBe(false)
    }
    expect(fireEvent.keyDown(input, { key: '5' })).toBe(true)
  })

  it('drops the fractional part of a pasted value', () => {
    const seen: string[] = []
    const onChange = vi.fn((e: React.ChangeEvent<HTMLInputElement>) => seen.push(e.target.value))
    render(<CountInput aria-label="Số lượng" onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('Số lượng'), { target: { value: '12.5' } })
    expect(seen).toEqual(['12'])
  })
})
