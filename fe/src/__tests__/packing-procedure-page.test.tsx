import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Procedure, ProcedureStep } from '../api/packing-procedure.api'
import { ToastProvider } from '../components/ui/Toast'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { PackingProcedurePage } from '../pages/PackingProcedurePage'
import { UserRole } from '../types/auth'
import type { GuideProcedureStep, PackingPlacement } from '../types/packing-plan'
import { buildPackSteps, cartonLidAt, countedAt } from '../utils/packing-layout'
import { generalStepNote, packOptionsFor } from '../utils/packing-materials'

const step = (code: string, text: string, extra: Partial<ProcedureStep> = {}): ProcedureStep => ({ code, text, tip: null, type: 'builtin', locked: false, ...extra })
const carton: Procedure = {
  kind: 'carton',
  version: 3,
  updatedByName: 'Lan',
  updatedAt: '2026-12-27T07:05:00.000Z',
  steps: [
    step('placements', '', { type: 'placements' }),
    step('slip', 'Đặt phiếu đơn hàng lên trên chồng hàng.', { locked: true }),
    step('count', 'Đếm lại đủ số món.', { locked: true }),
    step('close', 'Gập nắp, dán băng keo.'),
    step('label', 'Dán tem mã nhóm lên mặt trên của thùng.', { locked: true }),
  ],
}
const mailer: Procedure = { ...carton, kind: 'mailer', version: 0, updatedByName: null, updatedAt: null }

type Call = { url: string; method: string; body: unknown }

function stubApi(role: UserRole, reply: (call: Call) => { status?: number; json: unknown }): Call[] {
  writeSession({ accessToken: 't', refreshToken: 'r', role, mustChangePassword: false })
  const calls: Call[] = []
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    const call = { url: String(url), method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null }
    calls.push(call)
    // Mục "Đề xuất của tôi" ở cuối trang: không thuộc phạm vi các test này.
    const { status = 200, json } = call.url.includes('/guide-feedback/mine') ? { json: { items: [] } } : reply(call)
    return Promise.resolve(new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } }))
  }))
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  }))
  return calls
}

function renderPage(): void {
  render(
    <MemoryRouter>
      <ThemeProvider>
        <AuthProvider>
          <PortalProvider>
            <ToastProvider>
              <PackingProcedurePage />
            </ToastProvider>
          </PortalProvider>
        </AuthProvider>
      </ThemeProvider>
    </MemoryRouter>,
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('Trang Quy trình đóng gói (AOFP-772)', () => {
  it('bước bắt buộc không có nút xoá; khối bước đặt món không sửa câu được; nhân viên không thấy lịch sử', async () => {
    const calls = stubApi(UserRole.PACKAGING_STAFF, () => ({ json: { procedures: { carton, mailer } } }))
    renderPage()
    await screen.findByText('Đếm lại đủ số món.')
    expect(screen.getByText('Bản 3 · Lan sửa lúc', { exact: false })).toBeTruthy()
    // 5 bước: chỉ bước 4 (gập nắp) xoá được; bước 1 là khối đặt món nên không có nút sửa.
    expect(screen.getAllByRole('button', { name: /^Xoá bước/ }).map((b) => b.getAttribute('aria-label'))).toEqual(['Xoá bước 4'])
    expect(screen.queryByRole('button', { name: 'Sửa bước 1' })).toBeNull()
    expect(screen.getAllByText(/Bước bắt buộc/)).toHaveLength(3)
    expect(screen.queryByText('Lịch sử sửa')).toBeNull()
    expect(calls.some((c) => c.url.includes('/history'))).toBe(false)
  })

  it('thêm bước, đổi chỗ, chọn lý do rồi lưu: gửi đúng thứ tự mới kèm version đang xem', async () => {
    const calls = stubApi(UserRole.PACKAGING_STAFF, (c) =>
      c.method === 'PUT' ? { json: { procedure: { ...carton, version: 4 } } } : { json: { procedures: { carton, mailer } } },
    )
    renderPage()
    await screen.findByText('Đếm lại đủ số món.')
    expect(screen.queryByRole('button', { name: 'Lưu quy trình' })).toBeNull()

    fireEvent.click(screen.getAllByRole('button', { name: 'Thêm bước ở đây' })[1] as HTMLElement)
    fireEvent.change(screen.getByLabelText('Câu hướng dẫn'), { target: { value: 'Chèn giấy hai bên.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Xong' }))
    fireEvent.click(screen.getByRole('button', { name: 'Đưa bước 5 lên' }))

    const save = screen.getByRole('button', { name: 'Lưu quy trình' })
    expect((save as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Thiếu bước' }))
    fireEvent.click(save)

    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
    const put = calls.find((c) => c.method === 'PUT')
    expect(put?.url).toContain('/packing/procedures/carton')
    expect(put?.body).toEqual({
      expected_version: 3,
      reason: 'missing_step',
      note: null,
      steps: [
        { code: 'placements', text: '', tip: null },
        { code: null, text: 'Chèn giấy hai bên.', tip: null },
        { code: 'slip', text: 'Đặt phiếu đơn hàng lên trên chồng hàng.', tip: null },
        { code: 'close', text: 'Gập nắp, dán băng keo.', tip: null },
        { code: 'count', text: 'Đếm lại đủ số món.', tip: null },
        { code: 'label', text: 'Dán tem mã nhóm lên mặt trên của thùng.', tip: null },
      ],
    })
    await screen.findByText('Bản 4 · Lan sửa lúc', { exact: false })
  })

  it('người khác vừa lưu trước (409): báo tên người sửa và nạp bản mới để sửa tiếp', async () => {
    const latest: Procedure = { ...carton, version: 5, updatedByName: 'Hoa', steps: carton.steps.map((s) => (s.code === 'close' ? { ...s, text: 'Dán băng keo chữ H.' } : s)) }
    stubApi(UserRole.PACKAGING_STAFF, (c) =>
      c.method === 'PUT'
        ? { status: 409, json: { error_code: 'PACKING_PROCEDURE_CONFLICT', message: 'Quy trình vừa được Hoa sửa lúc 14:05. Đã tải bản mới để bạn sửa tiếp.', details: { procedure: latest } } }
        : { json: { procedures: { carton, mailer } } },
    )
    renderPage()
    await screen.findByText('Đếm lại đủ số món.')
    fireEvent.click(screen.getByRole('button', { name: 'Xoá bước 4' }))
    fireEvent.click(screen.getByRole('button', { name: 'Nhanh hơn' }))
    fireEvent.click(screen.getByRole('button', { name: 'Lưu quy trình' }))
    await screen.findByText('Dán băng keo chữ H.')
    expect(screen.getByText(/Quy trình vừa được Hoa sửa lúc 14:05/)).toBeTruthy()
    expect(screen.getByText('Bản 5 · Hoa sửa lúc', { exact: false })).toBeTruthy()
  })

  it('Admin thấy lịch sử và hoàn tác được về bản cũ', async () => {
    const history = [
      { ...carton, reason: 'faster', note: null, revertedFrom: null, active: true },
      { ...carton, version: 2, updatedByName: 'Hoa', reason: 'other', note: 'Thử thứ tự mới', revertedFrom: null, active: false },
    ]
    const calls = stubApi(UserRole.ADMIN, (c) =>
      c.url.includes('/history') ? { json: { items: history } } : c.method === 'POST' ? { json: { procedure: { ...carton, version: 4 } } } : { json: { procedures: { carton, mailer } } },
    )
    renderPage()
    await screen.findByText(/Thử thứ tự mới/)
    fireEvent.click(screen.getAllByRole('button', { name: 'Hoàn tác về bản này' })[0] as HTMLElement)
    fireEvent.click(await screen.findByRole('button', { name: 'Hoàn tác' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ to_version: 2, expected_version: 3 }))
  })
})

describe('Trang Quy trình đóng gói — theo từng kho và kéo thả (AOFP-772)', () => {
  const warehouses = [{ id: 'w1', code: 'KHO-HCM', name: 'Kho Tân Bình' }]

  it('chọn một kho: tải quy trình của kho đó, báo đang dùng bản chung, lưu thì tạo bản riêng cho kho', async () => {
    const inherited: Procedure = { ...carton, warehouseId: 'w1', inherited: true, version: 0, updatedByName: null, updatedAt: null }
    const calls = stubApi(UserRole.PACKAGING_STAFF, (c) =>
      c.method === 'PUT'
        ? { json: { procedure: { ...carton, warehouseId: 'w1', inherited: false, version: 1 } } }
        : { json: { procedures: c.url.includes('warehouse_id=w1') ? { carton: inherited, mailer } : { carton, mailer }, warehouses } },
    )
    renderPage()
    await screen.findByText('Bản 3 · Lan sửa lúc', { exact: false })
    fireEvent.keyDown(screen.getByLabelText('Áp cho kho'), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'KHO-HCM · Kho Tân Bình' }))
    expect(await screen.findByText(/Kho này chưa có quy trình riêng, đang dùng bản chung/)).toBeTruthy()
    expect(calls.some((c) => c.method === 'GET' && c.url.includes('/packing/procedures?warehouse_id=w1'))).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Xoá bước 4' }))
    fireEvent.click(screen.getByRole('button', { name: 'Nhanh hơn' }))
    fireEvent.click(screen.getByRole('button', { name: 'Lưu quy trình' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
    const put = calls.find((c) => c.method === 'PUT')
    expect(put?.url).toContain('/packing/procedures/carton?warehouse_id=w1')
    expect((put?.body as { expected_version: number }).expected_version).toBe(0)
  })

  it('kéo thẻ bước 4 thả lên bước 2: thứ tự gửi đi đổi theo', async () => {
    const calls = stubApi(UserRole.PACKAGING_STAFF, (c) => (c.method === 'PUT' ? { json: { procedure: { ...carton, version: 4 } } } : { json: { procedures: { carton, mailer }, warehouses: [] } }))
    renderPage()
    const dragged = (await screen.findByText('Gập nắp, dán băng keo.')).closest('li') as HTMLElement
    const target = screen.getByText('Đặt phiếu đơn hàng lên trên chồng hàng.').closest('li') as HTMLElement
    fireEvent.dragStart(dragged)
    fireEvent.dragOver(target)
    fireEvent.drop(target)
    fireEvent.click(screen.getByRole('button', { name: 'Nhanh hơn' }))
    fireEvent.click(screen.getByRole('button', { name: 'Lưu quy trình' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
    expect((calls.find((c) => c.method === 'PUT')?.body as { steps: { code: string }[] }).steps.map((s) => s.code)).toEqual(['placements', 'close', 'slip', 'count', 'label'])
  })
})

describe('Bước của kiện đi theo quy trình mẫu chụp trong hướng dẫn (AOFP-772)', () => {
  const placement = { itemKey: 'A#1', sku: 'A', step: 1, x: 0, y: 0, z: 0, dx: 10, dy: 10, dz: 10, orientation: 'LWH', folded: false } as PackingPlacement
  const proc = (code: string, text = code): GuideProcedureStep => ({ code, text, tip: null })
  const pillows = [{ name: 'Gối hơi', code: 'AIR_PILLOW', quantity: 2 }]

  it('thùng: bước chung nằm đúng chỗ đã sắp; đếm món và dán tem có hoạt ảnh, bước kho tự thêm đứng yên', () => {
    const procedure = [proc('custom_ab12cd', 'Dựng thùng, dán đáy chữ H.'), proc('placements'), proc('fill'), proc('slip'), proc('count'), proc('close'), proc('label')]
    const steps = buildPackSteps([placement], undefined, { ...packOptionsFor(pillows), procedure })
    expect(steps.map((s) => s.kind)).toEqual(['prepare', 'note', 'place', 'fill', 'slip', 'count', 'close', 'label'])
    expect(steps[1]?.procedure?.text).toBe('Dựng thùng, dán đáy chữ H.')
  })

  it('AOFP-846 — sau bước gập nắp thùng vẫn đóng; tem mã nhóm hạ xuống ở bước dán tem rồi nằm yên', () => {
    const procedure = [proc('placements'), proc('slip'), proc('close'), proc('label'), proc('custom_ab12cd', 'Xếp lên xe đẩy.')]
    const steps = buildPackSteps([placement], undefined, { ...packOptionsFor([]), procedure })
    const at = (kind: string): number => steps.findIndex((s) => s.kind === kind)
    expect(cartonLidAt(steps, at('slip'))).toEqual({ closing: false, closed: false, label: 'none' })
    expect(cartonLidAt(steps, at('close'))).toEqual({ closing: true, closed: false, label: 'none' })
    expect(cartonLidAt(steps, at('label'))).toEqual({ closing: false, closed: true, label: 'applying' })
    // Bước kho tự thêm đứng sau: thùng không mở lại, tem không rơi lại.
    expect(cartonLidAt(steps, steps.length - 1)).toEqual({ closing: false, closed: true, label: 'on' })
  })

  it('AOFP-846 — kho xếp dán tem TRƯỚC gập nắp thì không vẽ tem lên thùng đang mở', () => {
    const steps = buildPackSteps([placement], undefined, { ...packOptionsFor([]), procedure: [proc('placements'), proc('label'), proc('close')] })
    expect(steps.map((s) => cartonLidAt(steps, steps.indexOf(s)).label)).toEqual(['none', 'none', 'none', 'none'])
  })

  it('AOFP-846 — bước đếm: dấu hiện lần lượt, hết bước thì đủ số món, không bao giờ vượt', () => {
    expect([0, 0.2, 0.26, 0.5, 0.76, 1, 3].map((p) => countedAt(3, p))).toEqual([0, 0, 1, 2, 3, 3, 3])
    expect(countedAt(0, 1)).toBe(0)
  })

  it('kiện không có vật liệu chèn thì bỏ bước chèn của quy trình', () => {
    const steps = buildPackSteps([placement], undefined, { ...packOptionsFor([]), procedure: [proc('placements'), proc('fill'), proc('slip')] })
    expect(steps.map((s) => s.kind)).toEqual(['prepare', 'place', 'slip'])
  })

  it('túi niêm phong: dán tem có hoạt ảnh riêng; hướng dẫn cũ không kèm quy trình giữ thứ tự cũ', () => {
    const steps = buildPackSteps([placement], undefined, { mailer: true, procedure: [proc('placements'), proc('slip'), proc('count'), proc('bagIn'), proc('seal'), proc('label')] })
    expect(steps.map((s) => s.kind)).toEqual(['prepare', 'place', 'slip', 'count', 'bagIn', 'seal', 'label'])
    expect(buildPackSteps([placement], undefined, { mailer: true }).map((s) => s.kind)).toEqual(['prepare', 'place', 'slip', 'bagIn', 'seal', 'label'])
  })

  it('lời bước chung: dùng nguyên câu đã lưu; kiện có tem dễ vỡ thì bước gập nắp nhắc thêm dán tem', () => {
    const close = { kind: 'close' as const, item: null, procedure: proc('close', 'Gập nắp, dán băng keo chữ H.') }
    expect(generalStepNote(close, [], true)).toBe('Gập nắp, dán băng keo chữ H.')
    expect(generalStepNote(close, [{ name: 'Tem dễ vỡ', code: 'FRAGILE_TAPE', quantity: 1 }], true)).toBe(
      'Gập nắp, dán băng keo chữ H. Dán tem cảnh báo dễ vỡ lên nắp.',
    )
    expect(generalStepNote({ kind: 'close', item: null }, [], true)).toBe('Gập 2 nắp ngắn rồi 2 nắp dài, dán băng keo.')
  })
})
