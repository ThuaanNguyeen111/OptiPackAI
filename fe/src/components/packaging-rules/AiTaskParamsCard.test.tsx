import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AiTaskParamsCard } from './AiTaskParamsCard'
import { prettyJson, rowError, tryView } from './ai-task-params'

const get = vi.fn()
const tryTask = vi.fn()
const update = vi.fn()
const demo = vi.fn()
vi.mock('../../api/ai-settings.api', () => ({
  getAiSettings: () => get() as unknown,
  tryAiTask: (...args: unknown[]) => tryTask(...args) as unknown,
  runTemperatureDemo: () => demo() as unknown,
  updateAiSettings: (...args: unknown[]) => update(...args) as unknown,
}))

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

const GUIDE = JSON.stringify({
  summary: 'Dùng thùng CTN-015',
  steps: [
    { step: 1, instruction: 'Lót xốp hơi dưới đáy', tip: 'Phủ kín đáy' },
    { step: 2, instruction: 'Đặt kính mát vào giữa', tip: '' },
  ],
})

describe('tryView (AOFP-790)', () => {
  it('hướng dẫn đóng gói → các bước có thứ tự, mẹo rỗng bị bỏ', () => {
    expect(tryView('packing_guide', GUIDE, true)).toEqual({
      summary: 'Dùng thùng CTN-015',
      ordered: true,
      items: [{ body: 'Lót xốp hơi dưới đáy', note: 'Phủ kín đáy' }, { body: 'Đặt kính mát vào giữa', note: undefined }],
    })
  })

  it('vì sao chọn → kết luận + các ý', () => {
    const view = tryView('choice_explanation', '{"summary":"CTN-015 nhẹ cước nhất","points":[{"title":"Cước","body":"0,8 kg"}]}', true)
    expect(view).toEqual({ summary: 'CTN-015 nhẹ cước nhất', ordered: false, items: [{ title: 'Cước', body: '0,8 kg' }] })
  })

  it('quy tắc gộp đơn → tên, số điều kiện, khung giờ; không hỗ trợ thì ra lý do', () => {
    const ok = tryView(
      'consolidation_rule',
      '{"supported":true,"name":"Cùng SĐT","fields":[{"field":"phone","match":"exact"}],"platforms":[],"max_window_hours":24,"unsupported_reasons":[]}',
      true,
    )
    expect(ok?.summary).toContain('Cùng SĐT')
    expect(ok?.items.map((i) => i.body)).toEqual(['1 điều kiện', '24 giờ'])
    const no = tryView('consolidation_rule', '{"supported":false,"name":"","fields":[],"platforms":[],"max_window_hours":0,"unsupported_reasons":["Không có trường màu"]}', true)
    expect(no?.items).toEqual([{ body: 'Không có trường màu' }])
  })

  it('khung 3D → số khung + lý do; 0 = không khung nào hợp', () => {
    expect(tryView('model_prompt', '{"library_index":3,"reason":"Giống mũ"}', true)).toEqual({
      summary: 'AI chọn khung số 3 trong thư viện.',
      ordered: false,
      items: [{ body: 'Giống mũ' }],
    })
    expect(tryView('model_prompt', '{"library_index":0,"reason":""}', true)?.summary).toMatch(/không khung nào/)
  })

  it('JSON bị cắt hoặc sai khung → null', () => {
    expect(tryView('packing_guide', '{"summary":"Dùng thùng M","steps":[{"st', true)).toBeNull()
    expect(tryView('packing_guide', '{"summary":"x","steps":[]}', true)).toBeNull()
    expect(tryView('model_prompt', '{"reason":"x"}', true)).toBeNull()
    expect(tryView('receipt_ocr', '{"items":[]}', true)).toBeNull()
  })
})

const task = (key: string, temperature: number, machineRead: boolean) => ({
  task: key,
  temperature,
  maxTokens: null,
  machineRead,
  defaultTemperature: temperature,
  defaultMaxTokens: null,
  customized: false,
})

const settings = (source: 'db' | 'none') => ({
  source,
  tasks: [task('packing_guide', 0.3, false), task('consolidation_rule', 0, true), task('receipt_ocr', 0, true)],
})

describe('AiTaskParamsCard (AOFP-790)', () => {
  afterEach(cleanup)
  beforeEach(() => {
    get.mockReset()
    tryTask.mockReset()
    update.mockReset()
  })

  it('số 0 hiện ở dạng khoá ở mọi việc, kể cả đọc ảnh phiếu; đổi thanh kéo → Đã đổi + nút về mặc định', async () => {
    get.mockResolvedValue(settings('db'))
    render(<AiTaskParamsCard vi />)
    const sliders = (await screen.findAllByRole('slider')) as HTMLInputElement[]
    expect(sliders.map((s) => [s.value, s.disabled])).toEqual([['0.3', false], ['0', true], ['0', true]])
    expect(screen.getAllByRole('button', { name: 'Mở khoá để chỉnh' })).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: 'Khoá ở 0' })).toHaveLength(1)
    expect(screen.queryByText('Đã đổi')).toBeNull()

    fireEvent.change(sliders[0], { target: { value: '0.7' } })
    expect(screen.getByText('Đã đổi')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Về mặc định \(0,3/ }))
    expect((screen.getAllByRole('slider')[0] as HTMLInputElement).value).toBe('0.3')
    expect(screen.queryByText('Đã đổi')).toBeNull()
  })

  it('nút khoá: bấm thì thanh kéo đứng ở 0; mở lại thì kéo được, chạm 0 khi đang kéo không tự khoá', async () => {
    get.mockResolvedValue(settings('db'))
    render(<AiTaskParamsCard vi />)
    const first = (): HTMLInputElement => screen.getAllByRole('slider')[0] as HTMLInputElement
    await screen.findAllByRole('slider')
    fireEvent.click(screen.getByRole('button', { name: 'Khoá ở 0' }))
    expect([first().value, first().disabled]).toEqual(['0', true])
    expect(screen.getByText('Đã đổi')).toBeTruthy()

    fireEvent.click(screen.getAllByRole('button', { name: 'Mở khoá để chỉnh' })[0])
    expect([first().value, first().disabled]).toEqual(['0', false])
    fireEvent.change(first(), { target: { value: '0.5' } })
    fireEvent.change(first(), { target: { value: '0' } })
    expect(first().disabled).toBe(false)
  })

  it('Chạy thử hiện các bước thành lời, kèm token so với trần', async () => {
    get.mockResolvedValue(settings('db'))
    tryTask.mockResolvedValue({ ok: true, latencyMs: 2300, content: GUIDE, finishReason: 'stop', promptTokens: 1370, completionTokens: 1266, error: null })
    render(<AiTaskParamsCard vi />)
    fireEvent.change(await screen.findByLabelText('Độ dài tối đa (max tokens)', { selector: '#ai-task-packing_guide-m' }), { target: { value: '2000' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Chạy thử' })[0])
    await waitFor(() => expect(screen.getByText('Lót xốp hơi dưới đáy')).toBeTruthy())
    expect(tryTask).toHaveBeenCalledWith('packing_guide', { temperature: 0.3, max_tokens: 2000 })
    expect(screen.getByText(/2,3 giây · 1\.370 token vào · 1\.266 \/ 2\.000 token ra/)).toBeTruthy()
    expect(screen.getByText('Xem dữ liệu gốc (JSON)')).toBeTruthy()
  })

  it('AOFP-791 — việc cho máy đọc cũng chỉnh tự do: mở khoá, kéo khác 0 thì có cảnh báo và lưu đúng số; về mặc định thì khoá lại', async () => {
    get.mockResolvedValue(settings('db'))
    update.mockImplementation(() => new Promise(() => undefined))
    render(<AiTaskParamsCard vi />)
    const ocr = (): HTMLInputElement => screen.getAllByRole('slider')[2] as HTMLInputElement
    await screen.findAllByRole('slider')

    fireEvent.click(screen.getAllByRole('button', { name: 'Mở khoá để chỉnh' })[1]) // đọc ảnh phiếu, không hỏi xác nhận
    expect(ocr().disabled).toBe(false)
    expect(screen.queryByText(/Đang khác 0/)).toBeNull()
    fireEvent.change(ocr(), { target: { value: '0.4' } })
    expect(screen.getByText(/Đang khác 0/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Lưu tham số' }))
    expect(update).toHaveBeenCalledWith({
      tasks: [
        { task: 'packing_guide', temperature: 0.3, max_tokens: null },
        { task: 'consolidation_rule', temperature: 0, max_tokens: null },
        { task: 'receipt_ocr', temperature: 0.4, max_tokens: null },
      ],
    })

    fireEvent.click(screen.getByRole('button', { name: /Về mặc định \(0 ·/ }))
    expect([ocr().value, ocr().disabled]).toEqual(['0', true])
    expect(screen.queryByText(/Đang khác 0/)).toBeNull()
  })

  it('AOFP-837 — Xem minh hoạ đặt câu trả lời ở 0 và ở 1 cạnh nhau, kèm số câu khác nhau; lỗi thì báo lý do', async () => {
    get.mockResolvedValue(settings('db'))
    demo.mockResolvedValueOnce({
      ok: true,
      prompt: 'Đặt tên cho robot',
      runs: [
        { temperature: 0, outputs: ['Packy', 'Packy', 'Packy'] },
        { temperature: 1, outputs: ['Boxi', 'GóiGọn', 'Packy'] },
      ],
      error: null,
    })
    render(<AiTaskParamsCard vi />)
    fireEvent.click(await screen.findByRole('button', { name: 'Xem minh hoạ' }))
    expect(await screen.findByText('3 lần ra cùng một câu')).toBeTruthy()
    expect(screen.getByText('3 lần ra 3 câu khác nhau')).toBeTruthy()
    expect(screen.getByText('GóiGọn')).toBeTruthy()

    demo.mockResolvedValueOnce({ ok: false, prompt: '', runs: [], error: 'Nhà cung cấp đang giới hạn số lần gọi, thử lại sau.' })
    fireEvent.click(screen.getByRole('button', { name: 'Xem minh hoạ' }))
    expect(await screen.findByText(/giới hạn số lần gọi/)).toBeTruthy()
    expect(screen.queryByText('GóiGọn')).toBeNull()
  })

  it('chưa có API key → nút Chạy thử tắt và có dòng báo', async () => {
    get.mockResolvedValue(settings('none'))
    render(<AiTaskParamsCard vi />)
    expect(await screen.findByText(/AI đang tắt/)).toBeTruthy()
    for (const button of screen.getAllByRole('button', { name: 'Chạy thử' })) expect((button as HTMLButtonElement).disabled).toBe(true)
  })
})
