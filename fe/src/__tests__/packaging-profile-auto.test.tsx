// Hồ sơ đóng gói: loại hàng theo SKU, mô hình theo loại hàng (và ngược lại), túi zip theo số đo.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LinkSkuTab } from '../pages/admin-warehouse/CatalogPanels'

const save = vi.fn((...args: unknown[]) => new Promise(() => args))
const packageFit = vi.fn((query: { length_cm: number }) =>
  Promise.resolve({
    heightCm: 0.5,
    folded: query.length_cm >= 70 ? { lengthCm: 30, widthCm: 22 } : null,
    zipBags: (query.length_cm > 30 ? ['ZIP-M'] : ['ZIP-S', 'ZIP-M']).map((code) => ({ code, widthCm: 25, lengthCm: 35 })),
  }),
)
const suggest = vi.fn((_id: string, category: string) =>
  Promise.resolve(
    category === 'dress'
      ? { fromSku: 'DAM-004-DEN-M', lengthCm: 30, widthCm: 22, heightCm: null, weightKg: 0.3, fabricGsm: null, isFragile: false, orientationRule: 'any', maxStackLoadKg: null, canFoldInHalf: true, outerRequirement: 'mailer_ok' }
      : null,
  ),
)
const model = (id: string, name: string, categoryKey: string) => ({
  id,
  name,
  source: 'category',
  sourceLabel: 'Theo loại',
  kind: 'garment',
  categoryKey,
  version: 1,
  status: 'active',
  hasFoldRig: true,
  bboxM: null,
  snapshot: {},
})

vi.mock('@react-three/fiber', () => ({ Canvas: () => null, useFrame: () => undefined, useThree: () => undefined }))
vi.mock('../api/product-models.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/product-models.api')>()),
  listProductModels: () => Promise.resolve({ items: [model('m-thun', 'Áo thun', 't_shirt'), model('m-dam', 'Đầm', 'dress')], total: 2 }),
  getModelSuggestions: () => Promise.resolve([]),
}))
vi.mock('../api/catalog.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/catalog.api')>()),
  listUnmappedSellerSkus: () => Promise.resolve([]),
  listMasterSkus: () => Promise.resolve({ items: [], total: 0 }),
  listProductMaster: () =>
    Promise.resolve({
      total: 1,
      items: [{ id: 'p1', platform: 'lazada', sellerSku: 'DAM-004-XANHLA-S', packagingProfileStatus: 'needs_measurement', productCategory: null, detectedCategory: 'dress', zipBagCode: null, modelId: null, warnings: [] }],
    }),
  getPackageFit: (query: { length_cm: number }) => packageFit(query),
  getProfileSuggestion: (id: string, category: string) => suggest(id, category),
  confirmPackagingProfile: (...args: unknown[]) => save(...args),
}))

const estimate = vi.fn((items: { profile?: { has_brand_box?: boolean } }[]) =>
  Promise.resolve({
    parcelCount: 1,
    totalVnd: items[0]?.profile?.has_brand_box ? 7300 : 1300,
    parcels: [
      {
        boxCode: items[0]?.profile?.has_brand_box ? 'CTN-003' : 'MAILER-25X35',
        boxName: 'x',
        boxKind: items[0]?.profile?.has_brand_box ? 'box' : 'mailer',
        items: [],
        lines: [],
        costVnd: 0,
        reasons: items[0]?.profile?.has_brand_box ? ['brand_box'] : ['mailer'],
      },
    ],
    notReady: [],
    unplaced: [],
  }),
)
vi.mock('../api/packing-estimate.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/packing-estimate.api')>()),
  estimatePacking: (items: { profile?: { has_brand_box?: boolean } }[]) => estimate(items),
}))

afterEach(() => {
  cleanup()
  save.mockClear()
  estimate.mockClear()
})

async function openProfile() {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  render(<LinkSkuTab vi onNotice={() => undefined} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Nhập số đo' }))
  const dialog = within(await screen.findByRole('dialog'))
  await waitFor(() => expect(dialog.getByLabelText('Dáng sản phẩm').textContent).toContain('Đầm'))
  return dialog
}

const valueOf = (input: HTMLElement) => (input as HTMLInputElement).value

function pick(trigger: HTMLElement, option: RegExp) {
  fireEvent.keyDown(trigger, { key: 'Enter' })
  fireEvent.click(screen.getByRole('menuitemradio', { name: option }))
}

describe('Hồ sơ đóng gói tự nhận', () => {
  it('SKU chưa đo được điền sẵn theo SKU cùng mẫu, bấm lưu là đủ', async () => {
    const dialog = await openProfile()
    await waitFor(() => expect(valueOf(dialog.getByLabelText(/Dài/))).toBe('30'))
    expect(valueOf(dialog.getByLabelText(/Nặng/))).toBe('0.3')
    expect(dialog.getByText(/Điền sẵn theo DAM-004-DEN-M/)).toBeTruthy()
    await waitFor(() => expect(dialog.getByLabelText('Túi zip').textContent).toBe('ZIP-S'))
    fireEvent.click(dialog.getByRole('button', { name: 'Lưu hồ sơ' }))
    await waitFor(() => expect(save).toHaveBeenCalled())
    expect(save.mock.calls[0]?.[1]).toMatchObject({ length_cm: 30, width_cm: 22, weight_kg: 0.3, can_fold_in_half: true, outer_requirement: 'mailer_ok', zip_bag_code: 'ZIP-S' })
    expect(save.mock.calls[0]?.[1]).not.toHaveProperty('height_cm')
  })

  it('nhập cỡ trải phẳng: báo cỡ đã gấp và lưu cỡ đã gấp, kể cả khi bấm Lưu ngay', async () => {
    const dialog = await openProfile()
    await waitFor(() => expect(valueOf(dialog.getByLabelText(/Dài đã gấp/))).toBe('30'))
    fireEvent.change(dialog.getByLabelText(/Dài đã gấp/), { target: { value: '70' } })
    fireEvent.change(dialog.getByLabelText(/Rộng đã gấp/), { target: { value: '50' } })
    fireEvent.change(dialog.getByLabelText(/Độ dày/), { target: { value: '0.3' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Lưu hồ sơ' }))
    await waitFor(() => expect(save).toHaveBeenCalled())
    expect(save.mock.calls[0]?.[1]).toMatchObject({ length_cm: 30, width_cm: 22 })
    expect(save.mock.calls[0]?.[1]).not.toHaveProperty('height_cm')
    expect(await dialog.findByText(/70 × 50 cm là cỡ trải phẳng/)).toBeTruthy()
  })

  it('đổi loại hàng: ô tự điền đổi theo, ô sửa tay giữ nguyên', async () => {
    const dialog = await openProfile()
    await waitFor(() => expect(valueOf(dialog.getByLabelText(/Dài/))).toBe('30'))
    fireEvent.change(dialog.getByLabelText(/Nặng/), { target: { value: '0.28' } })
    pick(dialog.getByLabelText(/Loại hàng/), /Áo thun/)
    await waitFor(() => expect(valueOf(dialog.getByLabelText(/Dài/))).toBe(''))
    expect(valueOf(dialog.getByLabelText(/Nặng/))).toBe('0.28')
  })

  it('loại hàng lấy theo SKU; túi zip theo số đo, đổi số đo thì đổi túi; lưu đúng giá trị', async () => {
    const dialog = await openProfile()
    expect(dialog.getByLabelText(/Loại hàng/).textContent).toContain('Váy/đầm')
    fireEvent.change(dialog.getByLabelText(/Dài/), { target: { value: '30' } })
    fireEvent.change(dialog.getByLabelText(/Rộng/), { target: { value: '22' } })
    fireEvent.change(dialog.getByLabelText(/Nặng/), { target: { value: '0.3' } })
    await waitFor(() => expect(dialog.getByLabelText('Túi zip').textContent).toBe('ZIP-S'))
    expect(dialog.getByText('Tự tính: 0.5 cm')).toBeTruthy()

    fireEvent.change(dialog.getByLabelText(/Dài/), { target: { value: '33' } })
    await waitFor(() => expect(dialog.getByLabelText('Túi zip').textContent).toBe('ZIP-M'))
    fireEvent.click(dialog.getByRole('button', { name: 'Lưu hồ sơ' }))
    await waitFor(() => expect(save).toHaveBeenCalled())
    expect(save.mock.calls[0]?.[1]).toMatchObject({ product_category: 'dress', model_id: 'm-dam', zip_bag_code: 'ZIP-M', length_cm: 33 })
  })

  it('AOFP-763 — khung ước tính dùng quy cách đang gõ; tick Có hộp hãng thì ước tính đổi theo và lưu kèm has_brand_box', async () => {
    const dialog = await openProfile()
    await waitFor(() => expect(valueOf(dialog.getByLabelText(/Dài/))).toBe('30'))
    await waitFor(() => expect(dialog.getByText('1.300 đ')).toBeTruthy(), { timeout: 3000 })
    expect(estimate.mock.calls.at(-1)?.[0]).toMatchObject([{ product_id: 'p1', quantity: 1, profile: { length_cm: 30, width_cm: 22, weight_kg: 0.3, product_category: 'dress', has_brand_box: false } }])

    fireEvent.click(dialog.getByLabelText('Có hộp hãng, đóng riêng'))
    await waitFor(() => expect(dialog.getByText('7.300 đ')).toBeTruthy(), { timeout: 3000 })
    expect(dialog.getByText(/hàng có hộp hãng nên đóng kiện riêng/)).toBeTruthy()
    expect(dialog.getByText('Hàng có hộp hãng luôn vào thùng.')).toBeTruthy()

    fireEvent.click(dialog.getByRole('button', { name: 'Lưu hồ sơ' }))
    await waitFor(() => expect(save).toHaveBeenCalled())
    expect(save.mock.calls[0]?.[1]).toMatchObject({ has_brand_box: true })
  })

  it('AOFP-763 — Ép được: số ngoài 1–60 bị chặn không lưu; số hợp lệ và ô cạnh sắc được lưu kèm', async () => {
    const dialog = await openProfile()
    await waitFor(() => expect(valueOf(dialog.getByLabelText(/Dài/))).toBe('30'))
    await waitFor(() => expect(dialog.getByLabelText('Túi zip').textContent).toBe('ZIP-S'))
    const squeeze = dialog.getByLabelText('Ép được')
    fireEvent.change(squeeze, { target: { value: '70' } })
    expect(dialog.getByText('Nhập số nguyên từ 1 đến 60.')).toBeTruthy()
    fireEvent.click(dialog.getByRole('button', { name: 'Lưu hồ sơ' }))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(save).not.toHaveBeenCalled()

    fireEvent.change(squeeze, { target: { value: '30' } })
    fireEvent.click(dialog.getByLabelText('Có cạnh sắc / nhô góc'))
    fireEvent.click(dialog.getByRole('button', { name: 'Lưu hồ sơ' }))
    await waitFor(() => expect(save).toHaveBeenCalled())
    expect(save.mock.calls[0]?.[1]).toMatchObject({ compressible_pct: 30, has_sharp_edges: true, has_brand_box: false })
  })

  it('đổi loại hàng thì mô hình đổi theo, chọn mô hình loại khác thì loại hàng đổi theo', async () => {
    const dialog = await openProfile()
    pick(dialog.getByLabelText(/Loại hàng/), /Áo thun/)
    await waitFor(() => expect(dialog.getByLabelText('Dáng sản phẩm').textContent).toContain('Áo thun'))
    pick(dialog.getByLabelText('Dáng sản phẩm'), /Đầm/)
    await waitFor(() => expect(dialog.getByLabelText(/Loại hàng/).textContent).toContain('Váy/đầm'))
    expect(dialog.getByLabelText('Dáng sản phẩm').textContent).toContain('Đầm')
  })
})
