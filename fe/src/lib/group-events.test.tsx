import { describe, expect, it } from 'vitest'
import { parseGroupEvent } from './group-events'

describe('parseGroupEvent', () => {
  it('đọc group_id từ khối event: group', () => {
    expect(parseGroupEvent('event: group\ndata: {"group_id":"g1","at":"2026-12-18T00:00:00Z"}')).toBe('g1')
  })

  it('bỏ qua ping, khối không có data hoặc data hỏng', () => {
    expect(parseGroupEvent('event: ping\ndata: ')).toBeNull()
    expect(parseGroupEvent('event: group')).toBeNull()
    expect(parseGroupEvent('event: group\ndata: {hỏng')).toBeNull()
    expect(parseGroupEvent('data: {"group_id":"g1"}')).toBeNull()
  })
})
