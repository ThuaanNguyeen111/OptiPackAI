import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReconfigureOptions, ReconfigureProposal } from '../api/packing-plan.api'
import { PlanRedoPanel, ReconfigureForm } from '../components/packing/ReconfigurePlanPanel'
import { applyInstruction, boxFill, boxFillLabel, cartonOnlyReason, draftProblem, padParcel, padThicknessMm, setMaterial, editSummary, initialDraft, learnedMessage, sentParcels, unitId } from '../components/packing/reconfigure-draft'
import { ApiError } from '../lib/api'
import { itemLabels } from '../utils/item-label'
import type { PackingPlan } from '../types/packing-plan'

const recompute = vi.fn()
const reconfigure = vi.fn()
const options = vi.fn()
// Mặc định bản xếp thử chưa trả về (đang thử): các test cũ không phụ thuộc kết quả xếp thử.
const preview = vi.fn<(...args: unknown[]) => Promise<unknown>>(() => new Promise(() => {}))
const instruct = vi.fn()
vi.mock('../api/packing-plan.api', () => ({
  recomputePackingPlan: (...args: unknown[]) => recompute(...args) as unknown,
  reconfigurePackingPlan: (...args: unknown[]) => reconfigure(...args) as unknown,
  getReconfigureOptions: (...args: unknown[]) => options(...args) as unknown,
  previewReconfigure: (...args: unknown[]) => preview(...args) as unknown,
  translateReconfigureInstruction: (...args: unknown[]) => instruct(...args) as unknown,
  backToPicking: vi.fn(),
}))

const placement = (itemKey: string, sku: string, orderId: string) => ({
  itemKey, sku, orderId, step: 1, x: 0, y: 0, z: 0, dx: 1, dy: 1, dz: 1, orientation: 'LWH' as const, folded: false,
})
const parcel = (parcelNo: number, code: string, placements: ReturnType<typeof placement>[]) => ({
  parcelNo, box: { code, name: code, outerMm: { lengthMm: 1, widthMm: 1, heightMm: 1 } }, estimatedWeightG: 1, volumetricWeightG: 1, billableWeightG: 500,
  actualWeightKg: null, materials: [], shippingCostVnd: null, status: 'planned', placements,
})
const plan = {
  id: 'p1',
  orderGroupId: 'g1',
  version: 4,
  status: 'ready',
  failureReason: null,
  orders: [{ overParcelLimit: false, orderId: 'o1' }, { overParcelLimit: false, orderId: 'o2' }],
  parcels: [parcel(1, 'CTN-005', [placement('TEE#1', 'TEE', 'o1'), placement('TEE#2', 'TEE', 'o1')]), parcel(2, 'CTN-001', [placement('CAP#1', 'CAP', 'o2')])],
  totals: { parcels: 2, packagingCostVnd: 0, estimatedWeightG: 2 },
} as unknown as PackingPlan

const item = (orderId: string, itemKey: string, parcelNo: number | null, shareGroup: string | null = null): ReconfigureOptions['items'][number] => ({
  orderId, platformOrderId: orderId.toUpperCase(), itemKey, sku: itemKey.split('#')[0] ?? itemKey, parcelNo, shareGroup,
})
const loaded: ReconfigureOptions = {
  items: [item('o1', 'TEE#1', 1), item('o1', 'TEE#2', 1), item('o2', 'CAP#1', 2)],
  boxes: [
    { code: 'CTN-001', name: 'Thùng nhỏ', kind: 'box', sizeCm: [15, 10, 8], available: 12 },
    { code: 'CTN-005', name: 'Thùng vừa', kind: 'box', sizeCm: [25, 20, 10], available: 3 },
    { code: 'CTN-009', name: 'Thùng lớn', kind: 'box', sizeCm: [35, 25, 20], available: 0 },
  ],
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('bản nháp cấu hình lại (AOFP-772)', () => {
  it('mặc định giữ đúng các kiện của kế hoạch; đủ lý do thì hợp lệ', () => {
    const { parcels, assign } = initialDraft(plan, loaded.items)
    expect(parcels).toEqual([{ id: 1, scope: 'o1', boxCode: 'CTN-005', order: null }, { id: 2, scope: 'o2', boxCode: 'CTN-001', order: null }])
    expect(assign).toEqual({ 'o1|TEE#1': 1, 'o1|TEE#2': 1, 'o2|CAP#1': 2 })
    expect(draftProblem(loaded.items, parcels, assign, 'BOX_TOO_TIGHT', '', true)).toBeNull()
    expect(draftProblem(loaded.items, parcels, assign, '', '', true)).toMatch(/Chọn lý do/)
    expect(draftProblem(loaded.items, parcels, assign, 'OTHER', '', true)).toMatch(/phải ghi rõ/)
  })

  it('kiện gộp 2 đơn cùng người nhận giữ nguyên một kiện; hai đơn cùng mã món không lẫn nhau', () => {
    const shared = [item('o1', 'A/TEE#1', 1, 's1'), item('o2', 'B/TEE#1', 1, 's1')]
    const merged = { ...plan, parcels: [parcel(1, 'CTN-005', [])] } as unknown as PackingPlan
    expect(initialDraft(merged, shared).parcels).toEqual([{ id: 1, scope: 's1', boxCode: 'CTN-005', order: null }])
    const twins = [item('o1', 'TEE#1', 1), item('o2', 'TEE#1', 2)]
    expect(Object.keys(initialDraft(plan, twins).assign)).toEqual(['o1|TEE#1', 'o2|TEE#1'])
  })

  it('kế hoạch tính lỗi (chưa có kiện): mỗi đơn có sẵn một kiện chờ chọn thùng', () => {
    const failed = { ...plan, status: 'failed', parcels: [] } as unknown as PackingPlan
    const units = loaded.items.map((u) => ({ ...u, parcelNo: null }))
    const { parcels, assign } = initialDraft(failed, units)
    // AOFP-848 — kiện chờ không còn bắt chọn thùng tay: mặc định để hệ thống tự chọn, lưu được ngay.
    expect(parcels).toEqual([{ id: 1, scope: 'o1', boxCode: 'auto', order: null }, { id: 2, scope: 'o2', boxCode: 'auto', order: null }])
    expect(draftProblem(units, parcels, assign, 'BOX_TOO_TIGHT', '', true)).toBeNull()
  })

  it('chặn món chưa vào kiện; kiện rỗng chỉ là trạng thái dở dang, không gửi lên', () => {
    const { parcels, assign } = initialDraft(plan, loaded.items)
    const first = loaded.items[0]
    if (!first) throw new Error('thiếu dữ liệu test')
    const orphan = { ...assign, [unitId(first)]: 99 }
    expect(draftProblem(loaded.items, parcels, orphan, 'BOX_TOO_TIGHT', '', true)).toMatch(/1 món chưa nằm trong kiện nào/)
    const withEmpty = [...parcels, { id: 3, scope: 'o1', boxCode: 'CTN-001', order: null }]
    expect(draftProblem(loaded.items, withEmpty, assign, 'BOX_TOO_TIGHT', '', true)).toBeNull()
    expect(sentParcels(withEmpty, loaded.items, assign).map((x) => x.id)).toEqual([1, 2])
  })
})

/** Ô chọn dựng trên menu Radix: mở bằng phím Enter rồi bấm mục. */
async function pickReason(): Promise<void> {
  fireEvent.keyDown(screen.getByLabelText('Vì sao cấu hình lại?'), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Thùng quá chật' }))
}

describe('ReconfigureForm', () => {
  it('thiếu lý do thì không gửi; chọn lý do rồi lưu: gửi đủ mọi kiện kèm đơn của từng món', async () => {
    options.mockResolvedValue(loaded)
    const next = { ...plan, version: 1, source: 'edited' } as unknown as PackingPlan
    reconfigure.mockResolvedValue({ plan: next, learned: [] })
    const onSaved = vi.fn()
    render(<ReconfigureForm groupId="g1" plan={plan} vi onSaved={onSaved} />)
    await screen.findByRole('button', { name: 'Lưu cấu hình' })
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Chọn lý do cấu hình lại.')
    expect(reconfigure).not.toHaveBeenCalled()

    await pickReason()
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(next, []))
    expect(reconfigure).toHaveBeenCalledWith('g1', {
      expectedVersion: 4,
      reason: 'BOX_TOO_TIGHT',
      note: undefined,
      parcels: [
        { boxCode: 'CTN-005', items: [{ orderId: 'o1', itemKey: 'TEE#1' }, { orderId: 'o1', itemKey: 'TEE#2' }], ordered: false },
        { boxCode: 'CTN-001', items: [{ orderId: 'o2', itemKey: 'CAP#1' }], ordered: false },
      ],
    })
  })

  it('tự chọn thứ tự đặt món bằng nút lên / xuống: gửi đúng thứ tự mới kèm cờ ordered; kiện 1 món không có nút', async () => {
    options.mockResolvedValue(loaded)
    reconfigure.mockResolvedValue({ plan: { ...plan, version: 1 }, learned: [] })
    render(<ReconfigureForm groupId="g1" plan={plan} vi onSaved={vi.fn()} />)
    await screen.findByRole('button', { name: 'Lưu cấu hình' })
    expect(screen.getAllByRole('button', { name: 'Tự chọn thứ tự đặt món' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Tự chọn thứ tự đặt món' }))
    fireEvent.click(screen.getByRole('button', { name: 'Đưa TEE · món 2 lên' }))
    await pickReason()
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }))
    await waitFor(() => expect(reconfigure).toHaveBeenCalled())
    const sent = (reconfigure.mock.calls[0] as [string, { parcels: { items: { itemKey: string }[]; ordered: boolean }[] }])[1]
    expect(sent.parcels[0]).toMatchObject({ ordered: true, items: [{ orderId: 'o1', itemKey: 'TEE#2' }, { orderId: 'o1', itemKey: 'TEE#1' }] })
    expect(sent.parcels[1]?.ordered).toBe(false)
  })

  it('BE báo không xếp vừa → hiện nguyên câu nêu kiện và thùng, giữ bản nháp để sửa tiếp', async () => {
    options.mockResolvedValue(loaded)
    reconfigure.mockRejectedValue(new ApiError(422, ['Kiện 2 (CTN-001): không xếp vừa CAP — chọn thùng lớn hơn hoặc chuyển bớt món sang kiện khác.'], 'PACKING_BOX_DOES_NOT_FIT'))
    const onSaved = vi.fn()
    render(<ReconfigureForm groupId="g1" plan={plan} vi onSaved={onSaved} />)
    await screen.findByRole('button', { name: 'Lưu cấu hình' })
    await pickReason()
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Kiện 2 (CTN-001): không xếp vừa CAP')
    expect(onSaved).not.toHaveBeenCalled()
    expect(screen.getAllByText('Kiện 2').length).toBeGreaterThan(0)
  })

  it('AOFP-848 — mở ra là xếp thử ngay: mỗi kiện hiện kết quả; còn kiện không vừa thì chưa lưu được', async () => {
    options.mockResolvedValue(loaded)
    preview.mockResolvedValueOnce({
      ok: false, packagingCostVnd: null, currentPackagingCostVnd: 5_200,
      parcels: [
        { parcelNo: 1, boxCode: 'CTN-005', auto: false, ok: true, message: null, fillRatio: 0.72, estimatedWeightG: 450, packagingCostVnd: 3_300 },
        { parcelNo: 2, boxCode: 'CTN-001', auto: false, ok: false, message: 'Kiện 2 (CTN-001): không xếp vừa CAP — chọn thùng lớn hơn hoặc chuyển bớt món sang kiện khác.', fillRatio: null, estimatedWeightG: null, packagingCostVnd: null },
      ],
    })
    render(<ReconfigureForm groupId="g1" plan={plan} vi onSaved={vi.fn()} />)
    expect(await screen.findByText('Đầy 72% · 0,45 kg · bao bì 3.300 đ')).toBeTruthy()
    expect(screen.getByText('Vừa')).toBeTruthy()
    expect(screen.getByText('Chưa xếp được')).toBeTruthy()
    expect(screen.getByText(/Kiện 2 \(CTN-001\): không xếp vừa CAP/)).toBeTruthy()
    expect(screen.getByText(/Còn 1 kiện chưa xếp được/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Lưu cấu hình' }) as HTMLButtonElement).disabled).toBe(true)
    expect(preview).toHaveBeenCalledWith('g1', [
      expect.objectContaining({ boxCode: 'CTN-005', items: [{ orderId: 'o1', itemKey: 'TEE#1' }, { orderId: 'o1', itemKey: 'TEE#2' }] }),
      expect.objectContaining({ boxCode: 'CTN-001', items: [{ orderId: 'o2', itemKey: 'CAP#1' }] }),
    ])
  })

  it('AOFP-848 — xếp thử được cả: báo tổng tiền bao bì so với kế hoạch đang có; kiện tự chọn ghi thùng hệ thống chọn', async () => {
    options.mockResolvedValue(loaded)
    preview.mockResolvedValueOnce({
      ok: true, packagingCostVnd: 5_900, currentPackagingCostVnd: 5_200,
      parcels: [
        { parcelNo: 1, boxCode: 'CTN-005', auto: false, ok: true, message: null, fillRatio: 0.72, estimatedWeightG: 450, packagingCostVnd: 3_300 },
        { parcelNo: 2, boxCode: 'CTN-001', auto: true, ok: true, message: null, fillRatio: 0.5, estimatedWeightG: 120, packagingCostVnd: 2_600 },
      ],
    })
    render(<ReconfigureForm groupId="g1" plan={plan} vi onSaved={vi.fn()} />)
    expect(await screen.findByText('Hệ thống chọn CTN-001 · đầy 50% · 0,12 kg · bao bì 2.600 đ')).toBeTruthy()
    // Cột tổng kết: tiền bao bì của bản đang thử, của kế hoạch đang có, và chênh lệch.
    expect(screen.getByText('5.900 đ')).toBeTruthy()
    expect(screen.getByText('5.200 đ')).toBeTruthy()
    expect(screen.getByText('+700 đ')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Lưu cấu hình' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('AOFP-848 — thêm kiện (mặc định để hệ thống chọn thùng), chuyển món sang, lưu: gửi kiện mới với boxCode auto', async () => {
    options.mockResolvedValue(loaded)
    reconfigure.mockResolvedValue({ plan: { ...plan, version: 1 }, learned: [] })
    render(<ReconfigureForm groupId="g1" plan={plan} vi onSaved={vi.fn()} />)
    await screen.findByRole('button', { name: 'Lưu cấu hình' })
    fireEvent.click(screen.getAllByRole('button', { name: /Thêm kiện/ })[0] as HTMLElement)
    expect(screen.getByText('Kiện chưa có món sẽ không được lưu.')).toBeTruthy()
    fireEvent.keyDown(screen.getByLabelText('Kiện của TEE · món 2'), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Kiện 3' }))
    await pickReason()
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }))
    await waitFor(() => expect(reconfigure).toHaveBeenCalled())
    const sent = (reconfigure.mock.calls[0] as [string, { parcels: { boxCode: string; items: { itemKey: string }[] }[] }])[1]
    expect(sent.parcels.map((x) => [x.boxCode, x.items.map((i) => i.itemKey)])).toEqual([
      ['CTN-005', ['TEE#1']],
      ['CTN-001', ['CAP#1']],
      ['auto', ['TEE#2']],
    ])
  })

  it('AOFP-848 — danh sách món theo thứ tự hệ thống xếp thử; bật tự chọn thì bắt đầu từ đúng thứ tự đó (hợp lệ sẵn)', async () => {
    options.mockResolvedValue(loaded)
    preview.mockResolvedValue({
      ok: true, packagingCostVnd: 5_900, currentPackagingCostVnd: 5_200,
      parcels: [
        { parcelNo: 1, boxCode: 'CTN-005', auto: false, ok: true, message: null, code: null, fillRatio: 0.72, estimatedWeightG: 450, packagingCostVnd: 3_300, placing: [{ orderId: 'o1', itemKey: 'TEE#2' }, { orderId: 'o1', itemKey: 'TEE#1' }] },
        { parcelNo: 2, boxCode: 'CTN-001', auto: false, ok: true, message: null, code: null, fillRatio: 0.5, estimatedWeightG: 120, packagingCostVnd: 2_600, placing: [{ orderId: 'o2', itemKey: 'CAP#1' }] },
      ],
    })
    reconfigure.mockResolvedValue({ plan: { ...plan, version: 1 }, learned: [] })
    render(<ReconfigureForm groupId="g1" plan={plan} vi onSaved={vi.fn()} />)
    expect(await screen.findByText('Thứ tự đặt: hệ thống tính')).toBeTruthy()
    const first = within(screen.getByRole('region', { name: 'Kiện 1' })).getAllByRole('listitem')
    expect(first.map((li) => li.textContent)).toEqual(['1TEE · món 2', '2TEE · món 1'])
    fireEvent.click(screen.getByRole('button', { name: 'Tự chọn thứ tự đặt món' }))
    expect(screen.getByText('Thứ tự đặt: bạn chọn')).toBeTruthy()
    await pickReason()
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }))
    await waitFor(() => expect(reconfigure).toHaveBeenCalled())
    const sent = (reconfigure.mock.calls[0] as [string, { parcels: { items: { itemKey: string }[]; ordered: boolean }[] }])[1]
    expect(sent.parcels[0]).toMatchObject({ ordered: true, items: [{ orderId: 'o1', itemKey: 'TEE#2' }, { orderId: 'o1', itemKey: 'TEE#1' }] })
    preview.mockImplementation(() => new Promise(() => {}))
  })

  it('AOFP-848 — thứ tự tự chọn chưa đúng luật an toàn chỉ bị nhắc: lời nhắc hiện trên kiện, vẫn lưu được, có lối trả thứ tự cho hệ thống', async () => {
    options.mockResolvedValue(loaded)
    preview.mockResolvedValue({
      ok: true, packagingCostVnd: 5_900, currentPackagingCostVnd: 5_200,
      parcels: [
        { parcelNo: 1, boxCode: 'CTN-005', auto: false, ok: true, message: null, code: null, warning: 'Kiện 1 — thứ tự bạn chọn chưa đúng luật an toàn: không được đặt lên hàng dễ vỡ. Hình 3D xếp đúng theo thứ tự này.', fillRatio: 0.72, estimatedWeightG: 450, packagingCostVnd: 3_300, placing: [{ orderId: 'o1', itemKey: 'TEE#2' }, { orderId: 'o1', itemKey: 'TEE#1' }] },
        { parcelNo: 2, boxCode: 'CTN-001', auto: false, ok: true, message: null, code: null, warning: null, fillRatio: 0.5, estimatedWeightG: 120, packagingCostVnd: 2_600, placing: [{ orderId: 'o2', itemKey: 'CAP#1' }] },
      ],
    })
    render(<ReconfigureForm groupId="g1" plan={plan} vi onSaved={vi.fn()} />)
    await screen.findByRole('button', { name: 'Lưu cấu hình' })
    fireEvent.click(screen.getByRole('button', { name: 'Tự chọn thứ tự đặt món' }))
    expect(await screen.findByText(/không được đặt lên hàng dễ vỡ\. Hình 3D xếp đúng theo thứ tự này\. Bạn vẫn lưu được\./)).toBeTruthy()
    expect(screen.getByText('1 kiện có lời nhắc. Vẫn lưu được.')).toBeTruthy()
    // Lời nhắc không khoá nút Lưu và không đề nghị đổi thùng.
    expect((screen.getByRole('button', { name: 'Lưu cấu hình' }) as HTMLButtonElement).disabled).toBe(false)
    expect(screen.queryByRole('button', { name: 'Để hệ thống tự chọn thùng cho kiện này' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Để hệ thống tính lại thứ tự đặt' }))
    expect(screen.queryByText('Thứ tự đặt: bạn chọn')).toBeNull()
    preview.mockImplementation(() => new Promise(() => {}))
  })

  it('AOFP-848 — thùng không chứa vừa theo thứ tự tự chọn: báo ở kiện, khoá Lưu, gợi ý cả tính lại thứ tự lẫn tự chọn thùng', async () => {
    options.mockResolvedValue(loaded)
    preview.mockResolvedValue({
      ok: false, packagingCostVnd: 2_600, currentPackagingCostVnd: 5_200,
      parcels: [
        { parcelNo: 1, boxCode: 'CTN-005', auto: false, ok: false, message: 'Kiện 1 (CTN-005): thùng này không chứa vừa theo đúng thứ tự bạn chọn — chọn thùng lớn hơn, để hệ thống tự chọn thùng, hoặc đổi thứ tự đặt.', code: 'PACKING_ORDER_INVALID', warning: null, fillRatio: null, estimatedWeightG: null, packagingCostVnd: null, placing: [] },
        { parcelNo: 2, boxCode: 'CTN-001', auto: false, ok: true, message: null, code: null, warning: null, fillRatio: 0.5, estimatedWeightG: 120, packagingCostVnd: 2_600, placing: [{ orderId: 'o2', itemKey: 'CAP#1' }] },
      ],
    })
    render(<ReconfigureForm groupId="g1" plan={plan} vi onSaved={vi.fn()} />)
    await screen.findByRole('button', { name: 'Lưu cấu hình' })
    fireEvent.click(screen.getByRole('button', { name: 'Tự chọn thứ tự đặt món' }))
    expect(await screen.findByText(/thùng này không chứa vừa theo đúng thứ tự bạn chọn/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Để hệ thống tính lại thứ tự đặt' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Để hệ thống tự chọn thùng cho kiện này' })).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Lưu cấu hình' }) as HTMLButtonElement).disabled).toBe(true)
    preview.mockImplementation(() => new Promise(() => {}))
  })

  it('AOFP-848 — kéo một món thả lên món khác trong cùng kiện là đổi thứ tự đặt (tự chuyển sang thứ tự người đóng chọn)', async () => {
    options.mockResolvedValue(loaded)
    reconfigure.mockResolvedValue({ plan: { ...plan, version: 1 }, learned: [] })
    render(<ReconfigureForm groupId="g1" plan={plan} vi onSaved={vi.fn()} />)
    await screen.findByRole('button', { name: 'Lưu cấu hình' })
    const rows = within(screen.getByRole('region', { name: 'Kiện 1' })).getAllByRole('listitem')
    const [first, second] = [rows[0] as HTMLElement, rows[1] as HTMLElement]
    fireEvent.dragStart(second, { dataTransfer: { effectAllowed: '' } })
    fireEvent.dragOver(first)
    fireEvent.drop(first)
    expect(screen.getByText('Thứ tự đặt: bạn chọn')).toBeTruthy()
    await pickReason()
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }))
    await waitFor(() => expect(reconfigure).toHaveBeenCalled())
    const sent = (reconfigure.mock.calls[0] as [string, { parcels: { items: { itemKey: string }[]; ordered: boolean }[] }])[1]
    expect(sent.parcels[0]).toMatchObject({ ordered: true, items: [{ orderId: 'o1', itemKey: 'TEE#2' }, { orderId: 'o1', itemKey: 'TEE#1' }] })
  })

  it('AOFP-848 — bỏ một kiện thì món của nó dồn sang kiện bên cạnh, không món nào bị bỏ rơi', async () => {
    options.mockResolvedValue({ ...loaded, items: [item('o1', 'TEE#1', 1), item('o1', 'TEE#2', 2), item('o2', 'CAP#1', 3)] })
    const twoParcels = { ...plan, parcels: [parcel(1, 'CTN-005', [placement('TEE#1', 'TEE', 'o1')]), parcel(2, 'CTN-001', [placement('TEE#2', 'TEE', 'o1')]), parcel(3, 'CTN-001', [placement('CAP#1', 'CAP', 'o2')])] } as unknown as PackingPlan
    reconfigure.mockResolvedValue({ plan: { ...plan, version: 1 }, learned: [] })
    render(<ReconfigureForm groupId="g1" plan={twoParcels} vi onSaved={vi.fn()} />)
    await screen.findByRole('button', { name: 'Lưu cấu hình' })
    fireEvent.click(screen.getAllByRole('button', { name: 'Bỏ kiện' })[1] as HTMLElement)
    await pickReason()
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }))
    await waitFor(() => expect(reconfigure).toHaveBeenCalled())
    const sent = (reconfigure.mock.calls[0] as [string, { parcels: { boxCode: string; items: { itemKey: string }[] }[] }])[1]
    expect(sent.parcels.map((x) => [x.boxCode, x.items.map((i) => i.itemKey)])).toEqual([
      ['CTN-005', ['TEE#1', 'TEE#2']],
      ['CTN-001', ['CAP#1']],
    ])
  })
})

describe('learnedMessage — báo người vừa lưu cách sửa đã lặp bao nhiêu lần (AOFP-772)', () => {
  const learned = (extra: Partial<ReconfigureProposal>): ReconfigureProposal => ({
    id: 'x', typeKey: 't_shirt', productTypes: ['t_shirt'], kind: 'box', from: 'CTN-005', to: 'CTN-006', count: 1, userCount: 1, reverseCount: 0, contested: false,
    status: 'pending', autoEnabled: false, enabledAt: null, lastSeenAt: '2026-12-27T03:00:00.000Z', lastReasonCode: null, lastGroupId: null, canBecomeRule: true, ...extra,
  })

  it('đã thành luật, đã có N lần, có người sửa ngược, lần đầu', () => {
    expect(learnedMessage([learned({ status: 'active', count: 5 })], true)).toMatch(/đã thành luật/)
    expect(learnedMessage([learned({ count: 12 })], true)).toBe('Đã có 12 lần sửa giống bạn. Đủ nhiều thì hệ thống tự áp cho các kiện sau.')
    expect(learnedMessage([learned({ count: 4, contested: true })], true)).toMatch(/sửa ngược lại/)
    expect(learnedMessage([learned({})], true)).toMatch(/đã ghi lại cách sửa này để học/)
  })

  it('chỉ chuyển món hoặc đổi số kiện thì không có gì để báo', () => {
    expect(learnedMessage([learned({ kind: 'move', canBecomeRule: false, count: 9 })], true)).toBe('')
    expect(learnedMessage([], true)).toBe('')
  })
})

describe('editSummary — dòng "đã cấu hình lại" ở màn đóng gói (AOFP-772)', () => {
  const totals = (parcels: number, cost: number) => ({ parcels, packaging_cost_vnd: cost, box_cost_vnd: cost, materials_cost_vnd: 0, zip_bags: 0, estimated_weight_g: 0, avg_fill_ratio: null })

  it('nêu lý do, thay đổi và chênh lệch bao bì so với bản hệ thống tính', () => {
    const edited = {
      source: 'edited' as const,
      edit: { reasonCode: 'BOX_TOO_TIGHT', note: null, changes: [{ kind: 'box' as const, from: 'CTN-005', to: 'CTN-006', skus: [], detail: 'Kiện 1: CTN-005 → CTN-006' }], materialsDelta: { before: totals(1, 4000), after: totals(2, 5200) } },
    }
    expect(editSummary(edited, true)).toBe('Kế hoạch đã được cấu hình lại (Thùng quá chật). Kiện 1: CTN-005 → CTN-006. So với bản hệ thống tính: bao bì +1.200 đ, +1 kiện.')
  })

  it('kế hoạch do hệ thống tính thì không có dòng này', () => {
    expect(editSummary({ source: 'solver', edit: null }, true)).toBe('')
  })
})

describe('PlanRedoPanel — kế hoạch tính lỗi hoặc bị từ chối từ trước', () => {
  const failed = { ...plan, status: 'failed', failureReason: 'SKU chưa đo', parcels: [] } as unknown as PackingPlan

  it('kế hoạch tính lỗi: nêu lý do, có 3 lối ra Tính lại / Cấu hình lại / Trả về lấy hàng', () => {
    render(<PlanRedoPanel groupId="g1" plan={failed} vi canAct onPlan={vi.fn()} onDone={vi.fn()} />)
    expect(screen.getByText(/Chưa tính được kế hoạch: SKU chưa đo/)).toBeTruthy()
    for (const name of ['Tính lại kế hoạch', 'Cấu hình lại', 'Trả về lấy hàng']) expect(screen.getByRole('button', { name })).toBeTruthy()
    expect(screen.queryByText(/Từ chối kế hoạch|Đóng gói thủ công/)).toBeNull()
  })

  it('kế hoạch bị từ chối (dữ liệu cũ) vẫn hiện lý do và người từ chối', () => {
    const rejected = { ...plan, status: 'rejected', rejectedAt: '2026-11-19T03:00:00.000Z', rejectionReason: 'BOX_TOO_TIGHT: chật quá', rejection: { reasonCode: 'BOX_TOO_TIGHT', rejectedByName: 'Nhân viên A', dueAt: null, overdue: false } } as unknown as PackingPlan
    render(<PlanRedoPanel groupId="g1" plan={rejected} vi canAct onPlan={vi.fn()} onDone={vi.fn()} />)
    expect(screen.getByText(/Kế hoạch đã bị từ chối: Thùng quá chật — chật quá/)).toBeTruthy()
    expect(screen.getByText(/Bởi Nhân viên A/)).toBeTruthy()
  })

  it('không phải Nhân viên đóng gói / Admin thì các nút bị khoá', () => {
    render(<PlanRedoPanel groupId="g1" plan={failed} vi canAct={false} onPlan={vi.fn()} onDone={vi.fn()} />)
    expect((screen.getByRole('button', { name: 'Cấu hình lại' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('Tính lại vẫn lỗi → báo lý do, không rời màn', async () => {
    recompute.mockResolvedValue({ ...failed, failureReason: 'SKU-X chưa đo' })
    const onDone = vi.fn()
    render(<PlanRedoPanel groupId="g1" plan={failed} vi canAct onPlan={vi.fn()} onDone={onDone} />)
    fireEvent.click(screen.getByRole('button', { name: 'Tính lại kế hoạch' }))
    expect(await screen.findByText(/Không tính được: SKU-X chưa đo/)).toBeTruthy()
    expect(onDone).not.toHaveBeenCalled()
  })
})

describe('itemLabels — tên dễ đọc của món (AOFP-848)', () => {
  it('bỏ mã đơn đứng trước và đổi #n thành "món n"; chỉ ghi mã đơn khi hai đơn trùng SKU và số thứ tự', () => {
    expect([...itemLabels(['820000043/SHORT-007-DEN-L#2', '720000096/MATKINH-010#1', 'TEE#1'], true).values()]).toEqual(['SHORT-007-DEN-L · món 2', 'MATKINH-010 · món 1', 'TEE · món 1'])
    expect([...itemLabels(['A1/TEE#1', 'B2/TEE#1', 'A1/CAP#1'], true).values()]).toEqual(['TEE · món 1 · đơn A1', 'TEE · món 1 · đơn B2', 'CAP · món 1'])
    expect(itemLabels(['GIFT'], false).get('GIFT')).toBe('GIFT')
  })
})

describe('AOFP-848 — xếp thử lại không xoá trắng kết quả cũ', () => {
  it('đổi thứ tự xong, trong lúc chờ lượt xếp thử mới: thẻ kiện và cột tổng kết vẫn hiện số của lượt trước (mờ), không hiện "Đang xếp thử…"', async () => {
    options.mockResolvedValue(loaded)
    const result = (parcelNo: number, boxCode: string, keys: string[], orderId: string) => ({
      parcelNo, boxCode, auto: false, ok: true, message: null, code: null, warning: null, fillRatio: 0.7, estimatedWeightG: 400, packagingCostVnd: 3_000,
      placing: keys.map((itemKey) => ({ orderId, itemKey })),
    })
    preview.mockResolvedValueOnce({ ok: true, packagingCostVnd: 6_000, currentPackagingCostVnd: 5_200, parcels: [result(1, 'CTN-005', ['TEE#1', 'TEE#2'], 'o1'), result(2, 'CTN-001', ['CAP#1'], 'o2')] })
    render(<ReconfigureForm groupId="g1" plan={plan} vi onSaved={vi.fn()} />)
    expect(await screen.findByText('Xếp thử được cả 2 kiện.')).toBeTruthy()
    // Đổi thứ tự đặt → bản nháp khác → lượt xếp thử mới chưa về (mock mặc định không trả).
    fireEvent.click(screen.getAllByRole('button', { name: 'Tự chọn thứ tự đặt món' })[0] as HTMLElement)
    fireEvent.click(screen.getByRole('button', { name: 'Đưa TEE · món 2 lên' }))
    await waitFor(() => expect(preview).toHaveBeenCalledTimes(2))
    expect(screen.getByText('Xếp thử được cả 2 kiện.')).toBeTruthy()
    expect(screen.queryByText('Đang xếp thử…')).toBeNull()
    expect(screen.getAllByText('Vừa')).toHaveLength(2)
    expect(screen.getByText('Xếp thử được cả 2 kiện.').closest('[aria-busy]')?.getAttribute('aria-busy')).toBe('true')
    // Chưa có kết quả mới thì vẫn lưu được như trước (máy chủ kiểm lại khi lưu).
    expect((screen.getByRole('button', { name: 'Lưu cấu hình' }) as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('AOFP-881 — người đóng tự chọn vật tư của kiện', () => {
  const result = (parcelNo: number, boxCode: string, keys: string[], orderId: string, materials: { code: string; name: string; unit: string; quantity: number; costVnd: number }[]) => ({
    parcelNo, boxCode, auto: false, ok: true, message: null, code: null, warning: null, fillRatio: 0.7, estimatedWeightG: 400, packagingCostVnd: 4_900, boxPriceVnd: 2_900,
    materials, placing: keys.map((itemKey) => ({ orderId, itemKey })),
  })
  const catalog = [
    { code: 'BUBBLE-WRAP', name: 'Xốp hơi bọc hàng', unit: 'tấm', priceVnd: 700 },
    { code: 'KRAFT-PAPER', name: 'Giấy kraft vò lấp trống', unit: 'tờ', priceVnd: 400 },
  ]

  it('đổi số lượng một dòng: 0 thì bỏ dòng, mã mới thì thêm, tối đa 99', () => {
    const list = [{ code: 'BUBBLE-WRAP', quantity: 2 }]
    expect(setMaterial(list, 'BUBBLE-WRAP', 3)).toEqual([{ code: 'BUBBLE-WRAP', quantity: 3 }])
    expect(setMaterial(list, 'BUBBLE-WRAP', 0)).toEqual([])
    expect(setMaterial(list, 'KRAFT-PAPER', 1)).toEqual([{ code: 'BUBBLE-WRAP', quantity: 2 }, { code: 'KRAFT-PAPER', quantity: 1 }])
    expect(setMaterial(list, 'KRAFT-PAPER', 500)).toEqual([{ code: 'BUBBLE-WRAP', quantity: 2 }, { code: 'KRAFT-PAPER', quantity: 99 }])
    // Sửa dòng đầu của danh sách 2 dòng: dòng đó giữ nguyên vị trí.
    expect(setMaterial([{ code: 'BUBBLE-WRAP', quantity: 2 }, { code: 'KRAFT-PAPER', quantity: 1 }], 'BUBBLE-WRAP', 1)).toEqual([{ code: 'BUBBLE-WRAP', quantity: 1 }, { code: 'KRAFT-PAPER', quantity: 1 }])
  })

  it('thẻ kiện hiện vật tư hệ thống tính + tiền bao bì gồm những khoản nào; bấm thêm một tấm thì kiện chuyển sang "bạn chọn" và lượt xếp thử kế tiếp mang danh sách mới', async () => {
    options.mockResolvedValue({ ...loaded, materials: catalog })
    preview.mockResolvedValueOnce({
      ok: true, packagingCostVnd: 7_500, currentPackagingCostVnd: 5_200,
      parcels: [
        result(1, 'CTN-005', ['TEE#1', 'TEE#2'], 'o1', [{ code: 'BUBBLE-WRAP', name: 'Xốp hơi bọc hàng', unit: 'tấm', quantity: 2, costVnd: 1_400 }]),
        { ...result(2, 'CTN-001', ['CAP#1'], 'o2', []), packagingCostVnd: 2_600, boxPriceVnd: 2_600 },
      ],
    })
    render(<ReconfigureForm groupId="g1" plan={plan} vi onSaved={vi.fn()} />)
    expect(await screen.findByText('Xếp thử được cả 2 kiện.')).toBeTruthy()
    const first = within(screen.getByRole('region', { name: 'Kiện 1' }))
    expect(first.getByText(/Vật tư: hệ thống tính theo luật/)).toBeTruthy()
    expect(first.getByText('Xốp hơi bọc hàng')).toBeTruthy()
    // 4.900 đ = thùng 2.900 + vật tư 1.400 + phần còn lại 600 (túi zip, lót đáy).
    expect(first.getByText(/Bao bì gồm: thùng \/ túi 2\.900 đ \+ vật tư 1\.400 đ \+ túi zip, lót đáy 600 đ/)).toBeTruthy()
    expect(within(screen.getByRole('region', { name: 'Kiện 2' })).getByText('Kiện này không dùng vật tư nào.')).toBeTruthy()

    fireEvent.click(first.getByRole('button', { name: 'Thêm Xốp hơi bọc hàng ở kiện 1' }))
    expect(await first.findByText(/Vật tư: bạn chọn/)).toBeTruthy()
    await waitFor(() => {
      const last = preview.mock.calls.at(-1)?.[1] as { materials?: unknown }[]
      expect(last.map((p) => p.materials)).toEqual([[{ code: 'BUBBLE-WRAP', quantity: 3 }], undefined])
    })
    // Quay về theo luật: không gửi danh sách nữa.
    fireEvent.click(first.getByRole('button', { name: 'Theo luật của hệ thống' }))
    await waitFor(() => {
      const last = preview.mock.calls.at(-1)?.[1] as { materials?: unknown }[]
      expect(last.map((p) => p.materials)).toEqual([undefined, undefined])
    })
  })
})

describe('AOFP-881 — lót đáy thùng', () => {
  it('tỉ lệ lấp đầy ước tính của một thùng: theo thể tích, trừ lớp lót; món không lọt lòng thùng ở mọi dáng thì chắc chắn không vừa', () => {
    // Kiện thật NG-261221-E96EA10576: kính 170×80×70 mm; áo khoác gập hết mức còn 220×150×20 mm.
    const glasses = { ...item('o1', 'KINH#1', 1), volumeMm3: 952_000, shapesMm: [[170, 80, 70], [80, 170, 70], [170, 70, 80], [70, 170, 80], [80, 70, 170], [70, 80, 170]] }
    const jacket = { ...item('o1', 'AO#1', 1), volumeMm3: 2_912_000, shapesMm: [[440, 300, 22], [300, 440, 22], [220, 300, 44], [300, 220, 44], [220, 150, 88], [150, 220, 88]] }
    const box = { code: 'CTN-127', name: 'CTN-127', kind: 'box' as const, sizeCm: [30, 23, 7], available: 9 }
    const items = [glasses, jacket]
    expect(boxFill(box, items, 0)).toEqual({ ratio: 0.8, usable: 0.8, fits: true })
    // Lót 1 lớp xốp hơi (5 mm): lòng còn cao 65 mm, kính cao 70 mm không lọt ở hướng nào → không vừa dù thể tích mới ~86%.
    const bubble = { materialType: 'bubble_wrap' as const, layers: 1 }
    expect(padThicknessMm(bubble, undefined)).toBe(5)
    // Danh mục khai xốp hơi dày 8 mm thì dùng 8 mm; 2 lớp = 16 mm; không lót = 0.
    expect(padThicknessMm({ ...bubble, layers: 2 }, { bubble_wrap: 8 })).toBe(16)
    expect(padThicknessMm(null, { bubble_wrap: 8 })).toBe(0)
    const padded = boxFill(box, items, padThicknessMm(bubble, undefined))
    expect(padded?.fits).toBe(false)
    // Hiển thị gồm cả lớp lót: (hàng 80% của 70 mm + lót 5 mm) / 70 mm ≈ 87%; chỗ còn lại cho hàng đã đầy ~86%.
    expect(Math.round((padded?.ratio ?? 0) * 100)).toBe(87)
    expect(Math.round((padded?.usable ?? 0) * 100)).toBe(86)
    // Ca "đầy ~97% mà không vừa": thùng 20×20×10 đủ thể tích nhưng áo khoác gập hết mức vẫn dài 22 cm.
    const small = boxFill({ ...box, code: 'CTN-026', sizeCm: [20, 20, 10] }, items, 0)
    expect(Math.round((small?.ratio ?? 0) * 100)).toBe(97)
    expect(small?.fits).toBe(false)
    // Thể tích vượt lòng thùng; túi niêm phong / thiếu số đo / kiện rỗng thì không ước.
    expect(boxFill({ ...box, sizeCm: [20, 10, 7] }, items, 0)?.fits).toBe(false)
    expect(boxFill({ ...box, kind: 'mailer', sizeCm: [30, 20] }, items, 0)).toBeNull()
    expect(boxFill(box, [item('o1', 'AO#1', 1)], 0)).toBeNull()
    expect(boxFill(box, [], 0)).toBeNull()
  })

  it('nhãn trong danh sách thùng: mỗi thùng một ý, nói thẳng lý do (đầy / quá chật / có món không lọt / quá nhỏ)', () => {
    const fill = (ratio: number, fits = true, usable = ratio) => ({ ratio, usable, fits })
    expect(boxFillLabel(fill(0.62), false, true)).toBe(' · đầy ~62%')
    expect(boxFillLabel(fill(0.844), false, true)).toBe(' · đầy ~84%')
    // Ca thật CTN-027: hàng chiếm 86% mà xếp thử không vừa → mốc "quá chật" bắt đầu từ 85%.
    expect(boxFillLabel(fill(0.85), false, true)).toBe(' · quá chật (đầy 85%)')
    expect(boxFillLabel(fill(0.86), false, true)).toBe(' · quá chật (đầy 86%)')
    expect(boxFillLabel(fill(0.97), false, true)).toBe(' · quá chật (đầy 97%)')
    // Có lót: số hiển thị gồm lớp lót (90%), nhưng "quá chật" xét theo chỗ còn lại cho hàng (80% → chưa chật).
    expect(boxFillLabel(fill(0.9, true, 0.8), false, true)).toBe(' · đầy ~90%')
    // Thể tích rộng nhưng có món không lọt (VD kính cao hơn lòng thùng sau khi lót).
    expect(boxFillLabel(fill(0.6, false), false, true)).toBe(' · có món không lọt')
    expect(boxFillLabel(fill(1.4, false), false, true)).toBe(' · quá nhỏ')
    expect(boxFillLabel(fill(Number.POSITIVE_INFINITY, false), false, true)).toBe(' · quá nhỏ')
    // Thùng mà lượt xếp thử vừa xếp được thì ghi "đầy" (không mâu thuẫn với dòng "Vừa" trên thẻ kiện).
    expect(boxFillLabel(fill(0.97), true, true)).toBe(' · đầy ~97%')
    expect(boxFillLabel(null, false, true)).toBe('')
  })

  it('kiện buộc đi thùng thì khoá túi niêm phong: có hàng cứng / dễ vỡ, hoặc có lót đáy; toàn hàng mềm thì túi vẫn chọn được', () => {
    const soft = { ...item('o1', 'AO#1', 1), mailerOk: true }
    const rigid = { ...item('o1', 'KINH#1', 1), mailerOk: false }
    expect(cartonOnlyReason([soft], null, true)).toBeNull()
    expect(cartonOnlyReason([soft, rigid], null, true)).toBe('kiện có hàng cứng / dễ vỡ, phải đi thùng')
    expect(cartonOnlyReason([soft], { materialType: 'bubble_wrap', layers: 1 }, true)).toBe('kiện có lót đáy, phải đi thùng')
    // Máy chủ bản cũ chưa trả `mailerOk`: không khoá mù.
    expect(cartonOnlyReason([item('o1', 'AO#1', 1)], null, true)).toBeNull()
  })

  it('lót đáy làm thùng đang chọn chắc chắn không còn đủ chỗ thì chuyển sang để hệ thống tự chọn; chỉ khít thì giữ thùng', () => {
    // Ca thật NG-261221-E96EA10576: kính cao 70 mm, thùng CTN-127 lòng cao 70 mm — lót 1 mm cũng không lọt.
    const glasses = { ...item('o1', 'KINH#1', 1), volumeMm3: 952_000, shapesMm: [[170, 80, 70], [80, 170, 70], [170, 70, 80], [70, 170, 80], [80, 70, 170], [70, 80, 170]] }
    const tight = { code: 'CTN-127', name: 'CTN-127', kind: 'box' as const, sizeCm: [30, 23, 7], available: 9 }
    const roomy = { code: 'CTN-076', name: 'CTN-076', kind: 'box' as const, sizeCm: [26, 20, 16], available: 9 }
    const draft = { id: 1, scope: 'o1', boxCode: 'CTN-127', order: null }
    const tissue = { materialType: 'tissue_paper' as const, layers: 1 }
    expect(padParcel(draft, tissue, tight, [glasses], undefined)).toEqual({ ...draft, pad: tissue, boxCode: 'auto', switchedFrom: 'CTN-127' })
    // Kính là món dễ vỡ đặt đứng (lớp lót thay được 5 mm đệm dưới): lót xốp hơi 5 mm thì vẫn vừa thùng cao 70 mm → giữ thùng.
    const upright = { ...glasses, shapesMm: [[170, 80, 70], [80, 170, 70]], padCreditMm: 5 }
    const bubble = { materialType: 'bubble_wrap' as const, layers: 1 }
    expect(boxFill(tight, [upright], 5)?.fits).toBe(true)
    expect(padParcel(draft, bubble, tight, [upright], undefined)).toEqual({ ...draft, pad: bubble })
    // Lót gối hơi 20 mm thì chỉ thay được 5 mm: kính 65 mm không lọt lòng còn 50 mm → chuyển sang tự chọn thùng.
    expect(padParcel(draft, { materialType: 'air_pillow', layers: 1 }, tight, [upright], undefined).boxCode).toBe('auto')
    // Thùng còn đủ cao: giữ thùng, chỉ thêm lớp lót.
    expect(padParcel({ ...draft, boxCode: 'CTN-076' }, tissue, roomy, [glasses], undefined)).toEqual({ ...draft, boxCode: 'CTN-076', pad: tissue })
    // Bỏ lớp lót, hoặc kiện đã để hệ thống tự chọn: không đổi thùng.
    expect(padParcel(draft, null, tight, [glasses], undefined)).toEqual({ ...draft, pad: null })
    expect(padParcel({ ...draft, boxCode: 'auto' }, tissue, undefined, [glasses], undefined)).toEqual({ ...draft, boxCode: 'auto', pad: tissue })
  })

  it('áp chỉ dẫn vào bản nháp: mọi kiện thùng hoặc đúng kiện được nhắc; kiện túi bỏ qua; bỏ lót thì xoá', () => {
    const { parcels } = initialDraft(plan, loaded.items)
    const set = { action: 'set_bottom_pad' as const, parcel_no: null, material_type: 'bubble_wrap' as const, layers: 2, unsupported: [], model: 'm' }
    const all = applyInstruction(parcels, [1, 2], set, () => false)
    expect(all.changed).toBe(2)
    expect(all.parcels.map((p) => p.pad)).toEqual([{ materialType: 'bubble_wrap', layers: 2 }, { materialType: 'bubble_wrap', layers: 2 }])
    // "kiện 2" là kiện thứ 2 đang có món; kiện đi túi không lót được.
    const second = applyInstruction(parcels, [1, 2], { ...set, parcel_no: 2 }, () => false)
    expect(second.parcels.map((p) => p.pad ?? null)).toEqual([null, { materialType: 'bubble_wrap', layers: 2 }])
    expect(applyInstruction(parcels, [1, 2], set, (code) => code === 'CTN-005').changed).toBe(1)
    const cleared = applyInstruction(all.parcels, [1, 2], { ...set, action: 'remove_bottom_pad', material_type: null, layers: null }, () => false)
    expect(cleared.parcels.every((p) => p.pad === null)).toBe(true)
    expect(applyInstruction(parcels, [1, 2], { ...set, action: 'none' }, () => false)).toEqual({ parcels, changed: 0 })
    // Kiện có lót thì gửi kèm; kiện không lót giữ nguyên dạng cũ.
    const assign = Object.fromEntries(loaded.items.map((u) => [unitId(u), u.parcelNo ?? 0]))
    expect(sentParcels(second.parcels, loaded.items, assign).map((p) => p.bottomPad)).toEqual([undefined, { materialType: 'bubble_wrap', layers: 2 }])
  })

  it('gõ một câu → AI dịch → thẻ kiện đổi theo, xếp thử lại kèm lớp lót, báo việc đã áp và ý chưa làm được', async () => {
    options.mockResolvedValue(loaded)
    instruct.mockResolvedValue({ action: 'set_bottom_pad', parcel_no: null, material_type: 'bubble_wrap', layers: 1, unsupported: ['chèn hông bằng giấy chưa làm được'], model: 'm' })
    render(<ReconfigureForm groupId="g1" plan={plan} vi onSaved={vi.fn()} />)
    await screen.findByRole('button', { name: 'Lưu cấu hình' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Nói điều bạn muốn' }), { target: { value: 'tôi muốn lót 1 lớp dưới đáy thùng và chèn hông' } })
    fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }))
    expect(await screen.findByText('Đã áp: lót đáy 1 lớp xốp hơi cho mọi kiện thùng.')).toBeTruthy()
    expect(screen.getByText(/Chưa làm được: chèn hông bằng giấy chưa làm được/)).toBeTruthy()
    expect(instruct).toHaveBeenCalledWith('g1', 'tôi muốn lót 1 lớp dưới đáy thùng và chèn hông', 2)
    // Bản xếp thử kế tiếp mang lớp lót của cả hai kiện.
    await waitFor(() => {
      const last = preview.mock.calls.at(-1)?.[1] as { bottomPad?: unknown }[]
      expect(last.map((p) => p.bottomPad)).toEqual([{ materialType: 'bubble_wrap', layers: 1 }, { materialType: 'bubble_wrap', layers: 1 }])
    })
    expect(screen.getAllByText('1 lớp').length).toBeGreaterThan(0)
  })

  it('AI lỗi thì báo ngay dưới ô nhập, bản nháp giữ nguyên', async () => {
    options.mockResolvedValue(loaded)
    instruct.mockRejectedValue(new ApiError(503, ['AI tạm thời không dịch được — hãy chọn lớp lót ngay trên thẻ kiện.'], 'PACKING_INSTRUCTION_AI_UNAVAILABLE'))
    render(<ReconfigureForm groupId="g1" plan={plan} vi onSaved={vi.fn()} />)
    await screen.findByRole('button', { name: 'Lưu cấu hình' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Nói điều bạn muốn' }), { target: { value: 'lót đáy giúp tôi' } })
    fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }))
    expect((await screen.findByRole('alert')).textContent).toContain('AI tạm thời không dịch được')
    expect(screen.queryByText(/Đã áp/)).toBeNull()
  })
})

