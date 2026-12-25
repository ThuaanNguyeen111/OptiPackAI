import { describe, expect, it } from 'vitest'
import { prettyJson, rowError } from './ai-task-params'

describe('rowError (AOFP-765)', () => {
  it('nhận temperature 0–1 và max tokens trống hoặc 200–8000', () => {
    expect(rowError({ temperature: '0.3', maxTokens: '' }, true)).toBeNull()
    expect(rowError({ temperature: '1', maxTokens: '200' }, true)).toBeNull()
    expect(rowError({ temperature: '0', maxTokens: '8000' }, true)).toBeNull()
  })

  it('chặn số ngoài khoảng, ô trống và số lẻ ở max tokens', () => {
    expect(rowError({ temperature: '', maxTokens: '' }, true)).toMatch(/Temperature/)
    expect(rowError({ temperature: '1.2', maxTokens: '' }, true)).toMatch(/Temperature/)
    expect(rowError({ temperature: '0.3', maxTokens: '199' }, true)).toMatch(/Max tokens/)
    expect(rowError({ temperature: '0.3', maxTokens: '500.5' }, true)).toMatch(/Max tokens/)
  })
})

describe('prettyJson (AOFP-765)', () => {
  it('in thụt dòng JSON, kể cả khi bọc trong khối ```json', () => {
    expect(prettyJson('{"a":1}')).toBe('{\n  "a": 1\n}')
    expect(prettyJson('```json\n{"a":1}\n```')).toBe('{\n  "a": 1\n}')
  })

  it('câu bị cắt giữa chừng hoặc không có nội dung → null', () => {
    expect(prettyJson('{"summary":"Dùng thùng M","steps":[{"st')).toBeNull()
    expect(prettyJson(null)).toBeNull()
  })
})
