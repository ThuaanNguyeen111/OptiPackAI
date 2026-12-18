import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PackingSessionPanel } from './PackingSessionPanel'
import { ApiError, isUncertainWrite, RequestCanceledError } from '../../lib/api'
import type { PackingPlan, PackingPlanParcel } from '../../types/packing-plan'
import { clearDraft } from '../../lib/draft-store'

const api = vi.hoisted(() => ({
  sealParcel: vi.fn(),
  getPackingBoxSources: vi.fn(),
  markSlipsPrinted: vi.fn(),
}))
vi.mock('../../api/packing-plan.api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...api,
}))
const shippingApi = vi.hoisted(() => ({ openShippingDocument: vi.fn() }))
vi.mock('../../api/shipping.api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...shippingApi,
}))
// AOFP-331: panel đọc người đang đăng nhập (người niêm phong không tự xem lại kiện lệch cân).
vi.mock('../../context/use-auth', () => ({ useAuth: () => ({ session: null }) }))

/**
 * AOFP-323 — phiên đóng gói: ô cân riêng từng kiện (xoá sau niêm phong), "Hoàn tất" bỏ qua kiện đã tháo, lỗi mạng sau khi ghi thì báo + tải lại.
 */
function parcel(no: number, status: string, scanned: number, items: number): PackingPlanParcel {
  return {
    parcelNo: no,
    box: { code: `BOX-${String(no)}`, name: 'Thùng', outerMm: { length: 300, width: 200, height: 100 } },
    estimatedWeightG: 500,
    volumetricWeightG: 1800,
    billableWeightG: 2000,
    actualWeightKg: null,
    materials: [],
    shippingCostVnd: null,
    status,
    scannedCount: scanned,
    itemCount: items,
    scans: [],
    // AOFP-474 — test cũ coi như đã in phiếu đơn hàng; test riêng bên dưới cho trường hợp chưa in.
    slipPrintedAt: '2026-12-09T08:00:00.000Z',
  } as unknown as PackingPlanParcel
}

function planOf(parcels: PackingPlanParcel[], version = 1): PackingPlan {
  return {
    id: 'plan-1',
    orderGroupId: 'g1',
    version,
    status: 'packing',
    failureReason: null,
    orders: [],
    parcels,
    totals: { parcels: parcels.length, packagingCostVnd: 0, estimatedWeightG: 0 },
  } as unknown as PackingPlan
}

function Harness({
  initial,
  onError = () => {},
  requireSealPhoto = false,
}: {
  initial: PackingPlan
  onError?: (e: unknown) => void
  requireSealPhoto?: boolean
}): ReactElement {
  const [plan, setPlan] = useState(initial)
  return <PackingSessionPanel groupId="g1" plan={plan} boxes={[]} vi requireSealPhoto={requireSealPhoto} onPlan={setPlan} onError={onError} />
}

const flush = (): Promise<void> => act(async () => { await new Promise((r) => setTimeout(r, 0)) })

/** Bước 4: đã dán băng keo (mở bước 5). */
function tape(): void {
  fireEvent.click(screen.getByRole('button', { name: 'Đã dán băng keo' }))
}

/** Bước 2: in tem mã nhóm của kiện đang làm (mở bước 3). */
async function printLabel(): Promise<void> {
  shippingApi.openShippingDocument.mockResolvedValue(undefined)
  fireEvent.click(screen.getByRole('button', { name: 'In tem mã nhóm' }))
  await flush()
}

const isDisabled = (name: string): boolean => (screen.getByRole('button', { name }) as HTMLButtonElement).disabled

beforeEach(() => {
  api.getPackingBoxSources.mockRejectedValue(new Error('no sources'))
})
afterEach(() => {
  cleanup()
  clearDraft('packing-label-printed:g1')
  clearDraft('packing-taped:g1')
  clearDraft('packing-seal-photos:g1')
  vi.clearAllMocks()
})

describe('PackingSessionPanel', () => {
  it('12/12/2026 — 5 bước tuần tự: chưa in phiếu thì tem, cân, băng keo, ảnh, xác nhận đều khoá; in phiếu → mở bước 2', async () => {
    const unprinted = { ...parcel(1, 'pending', 1, 1), slipPrintedAt: null } as unknown as PackingPlanParcel
    shippingApi.openShippingDocument.mockResolvedValue(undefined)
    api.markSlipsPrinted.mockResolvedValue(planOf([parcel(1, 'pending', 1, 1)], 2))
    render(<Harness initial={planOf([unprinted])} />)

    expect(isDisabled('In tem mã nhóm')).toBe(true)
    expect((screen.getByLabelText(/Cân kiện 1/) as HTMLInputElement).disabled).toBe(true)
    expect(isDisabled('Đã dán băng keo')).toBe(true)
    expect(isDisabled('Xác nhận niêm phong kiện 1')).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'In phiếu đơn hàng' }))
    await flush()
    expect(shippingApi.openShippingDocument).toHaveBeenCalledWith('/documents/packing-slip/g1?parcel=1')
    expect(api.markSlipsPrinted).toHaveBeenCalledWith('g1', 1, 1)
    expect(screen.getByRole('button', { name: 'In lại phiếu' })).toBeTruthy()
    expect(isDisabled('In tem mã nhóm')).toBe(false)
    expect((screen.getByLabelText(/Cân kiện 1/) as HTMLInputElement).disabled).toBe(true)

    await printLabel()
    const input = screen.getByLabelText(/Cân kiện 1/) as HTMLInputElement
    expect(input.disabled).toBe(false)
    expect(document.activeElement).toBe(input)
    // Ô cân trống, số ước tính chỉ hiện mờ làm gợi ý: chưa gõ thì chưa tính là đã cân.
    expect(input.value).toBe('')
    expect(input.placeholder).toBe('≈ 0,5')
    expect(isDisabled('Xác nhận niêm phong kiện 1')).toBe(true)
    fireEvent.change(input, { target: { value: 'abc' } })
    expect(isDisabled('Xác nhận niêm phong kiện 1')).toBe(true)
    fireEvent.change(input, { target: { value: '0.5' } })
    // Bước 4 — dán băng keo rồi mới chụp ảnh bằng chứng + xác nhận.
    expect(isDisabled('Xác nhận niêm phong kiện 1')).toBe(true)
    tape()
    await flush()
    expect(isDisabled('Xác nhận niêm phong kiện 1')).toBe(false)
    expect(document.activeElement?.textContent).toContain('Chụp bằng điện thoại')
  })

  it('AOFP-518 — trước khi niêm phong: bước 2 in tem mã nhóm của kiện đang làm; kiện đã niêm phong có nút in lại', async () => {
    shippingApi.openShippingDocument.mockResolvedValue(undefined)
    render(<Harness initial={planOf([parcel(1, 'sealed', 1, 1), parcel(2, 'pending', 1, 1)])} />)
    expect(screen.getByText(/Gập nắp, in tem mã nhóm rồi dán ra mặt ngoài kiện/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'In tem mã nhóm' }))
    await flush()
    expect(shippingApi.openShippingDocument).toHaveBeenLastCalledWith('/documents/group-label/g1?parcel=2')
    expect(screen.getByRole('button', { name: 'In lại tem' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'In lại tem mã nhóm kiện 1' }))
    await flush()
    expect(shippingApi.openShippingDocument).toHaveBeenLastCalledWith('/documents/group-label/g1?parcel=1')
  })

  it('AC1 — niêm phong kiện 1 xong, kiện 2 gợi ý ước tính nhưng phải in tem + gõ cân thật mới niêm phong', async () => {
    api.sealParcel.mockResolvedValue(planOf([parcel(1, 'sealed', 2, 2), parcel(2, 'pending', 1, 1)], 2))
    render(<Harness initial={planOf([parcel(1, 'pending', 2, 2), parcel(2, 'pending', 1, 1)])} />)

    await printLabel()
    fireEvent.change(screen.getByLabelText(/Cân kiện 1/), { target: { value: '1.2' } })
    tape()
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận niêm phong kiện 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Niêm phong không ảnh' }))
    await flush()

    expect(api.sealParcel).toHaveBeenCalledWith('g1', 1, 1, 1.2, [])
    const next = screen.getByLabelText(/Cân kiện 2/) as HTMLInputElement
    expect(next.value).toBe('')
    expect(next.placeholder).toBe('≈ 0,5')
    expect(next.disabled).toBe(true)
    await printLabel()
    expect(isDisabled('Xác nhận niêm phong kiện 2')).toBe(true)
    // Gõ một lần là đủ, kể cả gõ đúng số ước tính.
    fireEvent.change(next, { target: { value: '0,5' } })
    tape()
    expect(isDisabled('Xác nhận niêm phong kiện 2')).toBe(false)
  })

  it('kiện đã cân trước đó (mở ra đóng lại) thì ô cân trống, phải cân thật; nhận dấu phẩy', async () => {
    const reopened = {
      ...parcel(1, 'pending', 1, 1),
      weighings: [{ weightKg: 2, kind: 'seal', isAbnormal: true }],
    } as unknown as PackingPlanParcel
    api.sealParcel.mockResolvedValue(planOf([parcel(1, 'sealed', 1, 1)], 2))
    render(<Harness initial={planOf([reopened])} />)

    await printLabel()
    const input = screen.getByLabelText(/Cân kiện 1/) as HTMLInputElement
    expect(input.value).toBe('')
    expect(screen.getByText(/Kiện đã cân trước đó/)).toBeTruthy()
    expect(isDisabled('Xác nhận niêm phong kiện 1')).toBe(true)
    fireEvent.change(input, { target: { value: '0,55' } })
    tape()
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận niêm phong kiện 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Niêm phong không ảnh' }))
    await flush()
    expect(api.sealParcel).toHaveBeenCalledWith('g1', 1, 1, 0.55, [])
  })

  it('cài đặt bắt buộc ảnh: bấm niêm phong khi chưa có ảnh → báo tại chỗ, không có lối bỏ qua', async () => {
    render(<Harness initial={planOf([parcel(1, 'pending', 1, 1)])} requireSealPhoto />)
    await printLabel()
    fireEvent.change(screen.getByLabelText(/Cân kiện 1/), { target: { value: '0.5' } })
    tape()
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận niêm phong kiện 1' }))
    expect(screen.getByRole('alert').textContent).toContain('Chưa có ảnh chứng minh đã đóng gói')
    expect(screen.queryByRole('button', { name: 'Niêm phong không ảnh' })).toBeNull()
    expect(document.activeElement?.textContent).toContain('Chụp bằng điện thoại') // AOFP-526 — máy tính: nút điện thoại đứng đầu
    expect(api.sealParcel).not.toHaveBeenCalled()
  })

  it('không bắt buộc ảnh: vẫn hỏi lại giữa màn hình; chọn "Chụp ảnh" thì chưa gửi gì', async () => {
    render(<Harness initial={planOf([parcel(1, 'pending', 1, 1)])} />)
    await printLabel()
    fireEvent.change(screen.getByLabelText(/Cân kiện 1/), { target: { value: '0.5' } })
    tape()
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận niêm phong kiện 1' }))
    expect(screen.getByRole('alertdialog').textContent).toContain('Kiện 1 chưa có ảnh')
    fireEvent.click(screen.getByRole('button', { name: 'Chụp ảnh' }))
    await flush()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(api.sealParcel).not.toHaveBeenCalled()
  })

  it('AC3 — kiện đã tháo + các kiện còn lại đã niêm phong → hiện "Hoàn tất đóng gói"', () => {
    render(<Harness initial={planOf([parcel(1, 'voided', 0, 1), parcel(2, 'sealed', 1, 1)])} />)
    expect(screen.getByRole('button', { name: 'Hoàn tất đóng gói' })).toBeTruthy()
    expect(screen.getByText('Đã tháo')).toBeTruthy()
    expect(screen.getByText('Đã niêm phong')).toBeTruthy()
  })

  it('12/12/2026 — web không quét: không ô SKU / nút điện thoại / Đủ cả kiện; chưa quét món nào vẫn niêm phong', async () => {
    api.sealParcel.mockResolvedValue(planOf([parcel(1, 'sealed', 2, 2), parcel(2, 'pending', 0, 1)], 2))
    render(<Harness initial={planOf([parcel(1, 'pending', 0, 2), parcel(2, 'pending', 0, 1)])} />)
    expect(screen.getByText('Kiện 1/2 · 2 món')).toBeTruthy()
    expect(screen.queryByPlaceholderText(/SKU/)).toBeNull()
    expect(screen.queryByRole('button', { name: /Quét bằng điện thoại|Đủ cả kiện/ })).toBeNull()
    await printLabel()
    fireEvent.change(screen.getByLabelText(/Cân kiện 1/), { target: { value: '0.5' } })
    tape()
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận niêm phong kiện 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Niêm phong không ảnh' }))
    await flush()
    expect(api.sealParcel).toHaveBeenCalledWith('g1', 1, 1, 0.5, [])
  })

  it('AC4 — lỗi mạng / hết giờ là "chưa chắc đã lưu"; lỗi nghiệp vụ và huỷ thì không', () => {
    expect(isUncertainWrite(new TypeError('Failed to fetch'))).toBe(true)
    expect(isUncertainWrite(new ApiError(0, ['timeout']))).toBe(true)
    expect(isUncertainWrite(new ApiError(504, ['gateway']))).toBe(true)
    expect(isUncertainWrite(new ApiError(409, ['conflict']))).toBe(false)
    expect(isUncertainWrite(new ApiError(400, ['bad']))).toBe(false)
    expect(isUncertainWrite(new RequestCanceledError())).toBe(false)
  })
})
