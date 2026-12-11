import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PackingSessionPanel } from './PackingSessionPanel'
import { ApiError, isUncertainWrite, RequestCanceledError } from '../../lib/api'
import type { PackingPlan, PackingPlanParcel } from '../../types/packing-plan'

const api = vi.hoisted(() => ({
  scanParcelItem: vi.fn(),
  sealParcel: vi.fn(),
  getPackingBoxSources: vi.fn(),
  confirmAllParcelItems: vi.fn(),
  unscanParcelItem: vi.fn(),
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
 * AOFP-323 — phiên đóng gói: ô cân riêng từng kiện (xoá sau niêm phong), ô quét nhận Enter và
 * giữ focus, "Hoàn tất" bỏ qua kiện đã tháo, lỗi mạng sau khi ghi thì báo + tải lại.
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

beforeEach(() => {
  api.getPackingBoxSources.mockRejectedValue(new Error('no sources'))
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('PackingSessionPanel', () => {
  it('AOFP-474 — chưa in phiếu đơn hàng thì không gửi niêm phong; bấm In phiếu → mở PDF của kiện rồi ghi nhận', async () => {
    const unprinted = { ...parcel(1, 'pending', 1, 1), slipPrintedAt: null } as unknown as PackingPlanParcel
    shippingApi.openShippingDocument.mockResolvedValue(undefined)
    api.markSlipsPrinted.mockResolvedValue(planOf([parcel(1, 'pending', 1, 1)], 2))
    render(<Harness initial={planOf([unprinted])} />)

    fireEvent.change(screen.getByLabelText(/Cân kiện 1/), { target: { value: '0.5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận niêm phong kiện 1' }))
    expect(screen.getByRole('alert').textContent).toMatch(/Chưa in phiếu đơn hàng/)
    expect(api.sealParcel).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'In phiếu đơn hàng' }))
    await flush()
    expect(shippingApi.openShippingDocument).toHaveBeenCalledWith('/documents/packing-slip/g1?parcel=1')
    expect(api.markSlipsPrinted).toHaveBeenCalledWith('g1', 1, 1)
    expect(screen.getByRole('button', { name: 'In lại phiếu' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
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

  it('AC1 — niêm phong kiện 1 xong, ô cân kiện 2 điền sẵn ước tính; xoá trắng rồi bấm thì báo lỗi, không gửi', async () => {
    api.sealParcel.mockResolvedValue(planOf([parcel(1, 'sealed', 2, 2), parcel(2, 'pending', 1, 1)], 2))
    render(<Harness initial={planOf([parcel(1, 'pending', 2, 2), parcel(2, 'pending', 1, 1)])} />)

    fireEvent.change(screen.getByLabelText(/Cân kiện 1/), { target: { value: '1.2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận niêm phong kiện 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Niêm phong không ảnh' }))
    await flush()

    expect(api.sealParcel).toHaveBeenCalledWith('g1', 1, 1, 1.2, [])
    expect((screen.getByLabelText(/Cân kiện 2/) as HTMLInputElement).value).toBe('0,5')
    fireEvent.change(screen.getByLabelText(/Cân kiện 2/), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận niêm phong kiện 2' }))
    expect(screen.getByRole('alert').textContent).toBe('Chưa nhập cân của kiện.')
    expect(document.activeElement).toBe(screen.getByLabelText(/Cân kiện 2/))
    expect(api.sealParcel).toHaveBeenCalledTimes(1)
    fireEvent.change(screen.getByLabelText(/Cân kiện 2/), { target: { value: '0.8' } })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('kiện đã cân trước đó (mở ra đóng lại) thì ô cân trống, phải cân thật; nhận dấu phẩy', async () => {
    const reopened = {
      ...parcel(1, 'pending', 1, 1),
      weighings: [{ weightKg: 2, kind: 'seal', isAbnormal: true }],
    } as unknown as PackingPlanParcel
    api.sealParcel.mockResolvedValue(planOf([parcel(1, 'sealed', 1, 1)], 2))
    render(<Harness initial={planOf([reopened])} />)

    const input = screen.getByLabelText(/Cân kiện 1/) as HTMLInputElement
    expect(input.value).toBe('')
    expect(screen.getByText(/Kiện đã cân trước đó/)).toBeTruthy()
    const seal = screen.getByRole('button', { name: 'Xác nhận niêm phong kiện 1' }) as HTMLButtonElement
    fireEvent.click(seal)
    expect(screen.getByText('Chưa nhập cân của kiện.')).toBeTruthy()
    expect(api.sealParcel).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: '0,55' } })
    fireEvent.click(seal)
    fireEvent.click(screen.getByRole('button', { name: 'Niêm phong không ảnh' }))
    await flush()
    expect(api.sealParcel).toHaveBeenCalledWith('g1', 1, 1, 0.55, [])
  })

  it('cài đặt bắt buộc ảnh: bấm niêm phong khi chưa có ảnh → báo tại chỗ, không có lối bỏ qua', async () => {
    render(<Harness initial={planOf([parcel(1, 'pending', 1, 1)])} requireSealPhoto />)
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận niêm phong kiện 1' }))
    expect(screen.getByRole('alert').textContent).toContain('Chưa có ảnh chứng minh đã đóng gói')
    expect(screen.queryByRole('button', { name: 'Niêm phong không ảnh' })).toBeNull()
    expect(document.activeElement?.textContent).toContain('Chụp bằng điện thoại') // AOFP-526 — máy tính: nút điện thoại đứng đầu
    expect(api.sealParcel).not.toHaveBeenCalled()
  })

  it('không bắt buộc ảnh: vẫn hỏi lại giữa màn hình; chọn "Chụp ảnh" thì chưa gửi gì', async () => {
    render(<Harness initial={planOf([parcel(1, 'pending', 1, 1)])} />)
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận niêm phong kiện 1' }))
    expect(screen.getByRole('alertdialog').textContent).toContain('Kiện 1 chưa có ảnh')
    fireEvent.click(screen.getByRole('button', { name: 'Chụp ảnh' }))
    await flush()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(api.sealParcel).not.toHaveBeenCalled()
  })

  it('AC2 — súng quét gửi mã + Enter → ghi nhận món, báo số món còn lại, ô quét giữ focus', async () => {
    api.scanParcelItem.mockResolvedValue({
      plan: planOf([parcel(1, 'pending', 1, 3)], 2),
      scan: { parcelNo: 1, sku: 'AO-M-01', itemKeys: ['k1'], remainingInParcel: 2, duplicate: false },
    })
    render(<Harness initial={planOf([parcel(1, 'pending', 0, 3)])} />)

    const input = screen.getByPlaceholderText(/SKU sàn hoặc SKU nội bộ/) as HTMLInputElement
    expect(document.activeElement).toBe(input)
    fireEvent.change(input, { target: { value: 'AO-M-01' } })
    const form = input.closest('form')
    expect(form).not.toBeNull()
    if (form) fireEvent.submit(form)
    await flush()

    expect(api.scanParcelItem).toHaveBeenCalledWith('g1', 1, expect.objectContaining({ code: 'AO-M-01', quantity: 1 }))
    expect(screen.getByText('Đã quét AO-M-01 · kiện 1 còn 2 món')).toBeTruthy()
    expect(input.value).toBe('')
    expect(document.activeElement).toBe(input)
  })

  it('quét món của kiện khác → báo "Món này thuộc kiện 3", không coi là lỗi hệ thống', async () => {
    const onError = vi.fn()
    api.scanParcelItem.mockRejectedValue(
      new ApiError(409, ['x'], 'PACKING_SCAN_WRONG_PARCEL', { parcelNo: 1, sku: 'Q-1', belongsToParcels: [3] }),
    )
    render(<Harness initial={planOf([parcel(1, 'pending', 0, 1), parcel(3, 'pending', 0, 1)])} onError={onError} />)
    const input = screen.getByPlaceholderText(/SKU sàn hoặc SKU nội bộ/)
    fireEvent.change(input, { target: { value: 'Q-1' } })
    const form = input.closest('form')
    if (form) fireEvent.submit(form)
    await flush()

    expect(screen.getByText('Món này thuộc kiện 3')).toBeTruthy()
    expect(onError).not.toHaveBeenCalled()
  })

  it('AC3 — kiện đã tháo + các kiện còn lại đã niêm phong → hiện "Hoàn tất đóng gói"', () => {
    render(<Harness initial={planOf([parcel(1, 'voided', 0, 1), parcel(2, 'sealed', 1, 1)])} />)
    expect(screen.getByRole('button', { name: 'Hoàn tất đóng gói' })).toBeTruthy()
    expect(screen.getByText('Đã tháo')).toBeTruthy()
    expect(screen.getByText('Đã niêm phong')).toBeTruthy()
  })

  it('chỉ kiện đang làm được mở; thanh tiến độ "Kiện 1/2 · đã quét 0/2 món"', () => {
    render(<Harness initial={planOf([parcel(1, 'pending', 0, 2), parcel(2, 'pending', 0, 1)])} />)
    expect(screen.getByText('Kiện 1/2 · đã quét 0/2 món')).toBeTruthy()
    expect(screen.getAllByPlaceholderText(/SKU sàn hoặc SKU nội bộ/)).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Làm kiện 2' }))
    expect(screen.getByText('Kiện 2/2 · đã quét 0/1 món')).toBeTruthy()
  })

  it('"Đủ cả kiện" hỏi lại rồi mới gửi; ô cân và nút niêm phong có sẵn từ trước, không đổi bố cục', async () => {
    const withItems = {
      ...parcel(1, 'pending', 0, 2),
      placements: [
        { itemKey: 'TEE#1', sku: 'TEE', step: 1 },
        { itemKey: 'TEE#2', sku: 'TEE', step: 2 },
      ],
    } as unknown as PackingPlanParcel
    api.confirmAllParcelItems.mockResolvedValue(planOf([parcel(1, 'pending', 2, 2)], 2))
    render(<Harness initial={planOf([withItems])} />)

    // Chưa quét: ô cân + nút niêm phong đã có; bấm thì báo còn thiếu món, không gửi.
    expect(screen.getByLabelText(/Cân kiện 1/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận niêm phong kiện 1' }))
    expect(screen.getByRole('alert').textContent).toContain('Còn 2 món chưa quét')
    expect(api.sealParcel).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Đủ cả kiện' }))
    expect(screen.getByRole('dialog').textContent).toContain('TEE×2')
    expect(api.confirmAllParcelItems).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Đủ 2 món' }))
    await flush()
    expect(api.confirmAllParcelItems).toHaveBeenCalledWith('g1', 1, 1)
    expect(screen.getByLabelText(/Cân kiện 1/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Xác nhận niêm phong kiện 1' })).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Đủ cả kiện' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByText(/chưa quét/)).toBeNull()
  })

  it('mỗi SKU một dòng; gỡ 1 cái phải nhập lý do rồi gửi đúng món quét sau cùng', async () => {
    const half = {
      ...parcel(1, 'pending', 2, 3),
      placements: [
        { itemKey: 'TEE#1', sku: 'TEE', step: 1 },
        { itemKey: 'TEE#2', sku: 'TEE', step: 2 },
        { itemKey: 'TEE#3', sku: 'TEE', step: 3 },
      ],
      scans: [
        { itemKey: 'TEE#1', sku: 'TEE' },
        { itemKey: 'TEE#3', sku: 'TEE' },
      ],
    } as unknown as PackingPlanParcel
    api.unscanParcelItem.mockResolvedValue(planOf([parcel(1, 'pending', 1, 3)], 2))
    render(<Harness initial={planOf([half])} />)

    expect(screen.getByLabelText('Đã quét 2 trên 3')).toBeTruthy()
    expect(screen.queryByLabelText(/Lý do gỡ/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Gỡ 1 cái TEE' }))
    const confirm = screen.getByRole('button', { name: 'Gỡ món' }) as HTMLButtonElement
    expect(confirm.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/Lý do gỡ/), { target: { value: 'Quét nhầm' } })
    fireEvent.click(confirm)
    await flush()
    expect(api.unscanParcelItem).toHaveBeenCalledWith('g1', 1, {
      expectedVersion: 1,
      itemKey: 'TEE#3',
      reason: 'Quét nhầm',
    })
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
