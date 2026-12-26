import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AiConnectionCard } from './AiConnectionCard'

const get = vi.fn()
vi.mock('../../api/ai-settings.api', () => ({
  getAiSettings: () => get() as unknown,
  updateAiSettings: vi.fn(),
  testAiSettings: vi.fn(),
  revealAiKey: vi.fn(),
}))

const settings = (source: 'db' | 'none') => ({
  provider: 'groq',
  baseUrl: 'https://api.groq.com/openai/v1',
  model: 'openai/gpt-oss-120b',
  visionModel: null,
  timeoutMs: 20000,
  hasApiKey: source === 'db',
  apiKeyLast4: source === 'db' ? 'ab12' : null,
  source,
  presets: [{ key: 'groq', label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', defaultModel: 'm', defaultVisionModel: '', keyUrl: null }],
  requireReceiptOcr: false,
  tasks: [],
  updatedAt: null,
})

describe('AiConnectionCard (AOFP-790)', () => {
  afterEach(cleanup)

  it('đã có key → mở dạng tóm tắt; Sửa → form; Huỷ → về số đã lưu', async () => {
    get.mockResolvedValue(settings('db'))
    render(<AiConnectionCard vi />)
    expect(await screen.findByText('openai/gpt-oss-120b')).toBeTruthy()
    expect(screen.getByText('••••ab12 · lưu trên web')).toBeTruthy()
    expect(screen.queryByLabelText('Model viết chữ')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Sửa' }))
    const model = screen.getByLabelText('Model viết chữ') as HTMLInputElement
    fireEvent.change(model, { target: { value: 'khac' } })
    fireEvent.click(screen.getByRole('button', { name: 'Huỷ' }))
    expect(screen.queryByLabelText('Model viết chữ')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Sửa' }))
    expect((screen.getByLabelText('Model viết chữ') as HTMLInputElement).value).toBe('openai/gpt-oss-120b')
  })

  it('chưa có key → mở sẵn form, không có nút Huỷ', async () => {
    get.mockResolvedValue(settings('none'))
    render(<AiConnectionCard vi />)
    expect(await screen.findByLabelText('Model viết chữ')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Huỷ' })).toBeNull()
  })
})
