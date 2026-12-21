import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReportDamagedDialog, type DamagedCandidate } from './ReportDamagedDialog'

// Ô chụp ảnh thật gọi mạng; ở đây chỉ cần bấm một nút là có ảnh cho sản phẩm.
vi.mock('../packing/SealPhotoPicker', () => ({
  SealPhotoPicker: ({ value, onChange }: { value: string[]; onChange: (urls: string[]) => void }) => (
    <button type="button" onClick={() => onChange([...value, 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/a.jpg'])}>
      Thêm ảnh
    </button>
  ),
}))

const PHOTO = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/a.jpg'

afterEach(cleanup)

const line = (over: Partial<DamagedCandidate> = {}): DamagedCandidate => ({
  key: 'g1|AO-M',
  groupId: 'g1',
  sku: 'AO-M',
  binCode: 'KA-D1-T01-1',
  binLocationId: 'bin1',
  ordered: 3,
  picked: 1,
  ...over,
})

function open(candidates: DamagedCandidate[], onSubmit = vi.fn(), initialKey = candidates[0]?.key ?? '') {
  render(
    <ReportDamagedDialog
      vi
      candidates={candidates}
      initialKey={initialKey}
      busy={false}
      canSubmit
      error={null}
      returnsToPicking={false}
      onClose={() => undefined}
      onSubmit={onSubmit}
    />,
  )
  return onSubmit
}

const addPhotos = () => screen.getAllByRole('button', { name: 'Thêm ảnh' }).forEach((b) => fireEvent.click(b))
// 21/12/2026 — bố cục 3 bước: nút gửi «Gửi báo hỏng», tóm tắt số sản phẩm/món ở chân hộp, thiếu ảnh báo trong từng thẻ.
const submitButton = () => screen.getByRole('button', { name: 'Gửi báo hỏng' })

describe('ReportDamagedDialog', () => {
  it('sản phẩm đang chọn sẵn; còn món chưa quét thì mặc định "còn trên kệ"', () => {
    const onSubmit = open([line()])
    addPhotos()
    fireEvent.click(submitButton())
    expect(onSubmit).toHaveBeenCalledWith({
      lines: [expect.objectContaining({ quantity: 1, alreadyScanned: false, photoUrls: [PHOTO] })],
      note: '',
    })
  })

  it('chọn thêm sản phẩm khác: báo hỏng nhiều sản phẩm một lần', () => {
    const onSubmit = open([line(), line({ key: 'g1|MU-1', sku: 'MU-1', ordered: 2, picked: 2 })])
    fireEvent.click(screen.getByRole('checkbox', { name: /MU-1/ }))
    expect(screen.getByText(/2 sản phẩm · 2 món · kho trừ 4/)).toBeTruthy()
    addPhotos()
    fireEvent.click(submitButton())
    const [[arg]] = onSubmit.mock.calls as [[{ lines: { candidate: DamagedCandidate; alreadyScanned: boolean }[] }]]
    expect(arg.lines.map((l) => l.candidate.sku)).toEqual(['AO-M', 'MU-1']);
    // MU-1 đã quét đủ → chỉ còn "đã quét".
    expect(arg.lines[1]?.alreadyScanned).toBe(true)
  })

  it('bỏ tích thì sản phẩm đó không được gửi, hết sản phẩm thì khóa nút', () => {
    open([line()])
    fireEvent.click(screen.getByRole('checkbox', { name: /AO-M/ }))
    const button = submitButton() as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(screen.getByText('Chưa chọn sản phẩm')).toBeTruthy()
  })

  it('mỗi sản phẩm có số lượng riêng, tối đa theo trạng thái', () => {
    const onSubmit = open([line({ picked: 2 })])
    fireEvent.click(screen.getByRole('button', { name: 'Đã quét vào khay' }))
    fireEvent.click(screen.getByRole('button', { name: /Tăng số lượng AO-M/ }))
    fireEvent.click(screen.getByRole('button', { name: /Tăng số lượng AO-M/ }))
    addPhotos()
    fireEvent.click(submitButton())
    expect(onSubmit).toHaveBeenCalledWith({
      lines: [expect.objectContaining({ quantity: 2, alreadyScanned: true })],
      note: '',
    })
  })

  it('chưa có ảnh thì khóa nút gửi và mỗi thẻ thiếu ảnh báo «Cần ít nhất 1 ảnh»', () => {
    open([line(), line({ key: 'g1|MU-1', sku: 'MU-1', ordered: 2, picked: 2 })])
    fireEvent.click(screen.getByRole('checkbox', { name: /MU-1/ }))
    expect((submitButton() as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getAllByText('Cần ít nhất 1 ảnh')).toHaveLength(2)
  })

  it('mỗi sản phẩm hỏng có ảnh riêng: thêm ảnh cho một sản phẩm thì sản phẩm kia vẫn thiếu', () => {
    const onSubmit = open([line(), line({ key: 'g1|MU-1', sku: 'MU-1', ordered: 2, picked: 2 })])
    fireEvent.click(screen.getByRole('checkbox', { name: /MU-1/ }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Thêm ảnh' })[0] as HTMLElement)
    expect((submitButton() as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getAllByText('Cần ít nhất 1 ảnh')).toHaveLength(1)
    fireEvent.click(screen.getAllByRole('button', { name: 'Thêm ảnh' })[1] as HTMLElement)
    fireEvent.click(submitButton())
    const [[arg]] = onSubmit.mock.calls as [[{ lines: { photoUrls: string[] }[] }]]
    expect(arg.lines.map((l) => l.photoUrls)).toEqual([[PHOTO], [PHOTO]])
  })

  it('chưa quét món nào: không chọn được "Đã quét"', () => {
    open([line({ picked: 0 })])
    expect((screen.getByRole('button', { name: 'Đã quét vào khay' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('đã lấy đủ: chỉ còn "Đã quét", mặc định chọn sẵn', () => {
    const onSubmit = open([line({ picked: 3 })])
    expect((screen.getByRole('button', { name: 'Còn trên kệ' }) as HTMLButtonElement).disabled).toBe(true)
    addPhotos()
    fireEvent.click(submitButton())
    expect(onSubmit).toHaveBeenCalledWith({ lines: [expect.objectContaining({ alreadyScanned: true, photoUrls: [PHOTO] })], note: '' })
  })

  it('ghi chú nhanh áp cho cả lần báo', () => {
    const onSubmit = open([line()])
    fireEvent.click(screen.getByRole('button', { name: 'Rách, thủng' }))
    addPhotos()
    fireEvent.click(submitButton())
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ note: 'Rách, thủng' }))
  })
})
