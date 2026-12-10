import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearDraft, useDraft } from '../lib/draft-store'
import { SealPhotoPicker } from './packing/SealPhotoPicker'
import { ProofPhotoPicker } from './proof/ProofPhotoPicker'

vi.mock('../api/proof-photos.api', () => ({
  MAX_PROOF_PHOTOS: 3,
  MAX_PROOF_PHOTO_BYTES: 10 * 1024 * 1024,
  uploadProofPhotos: vi.fn(),
}))
vi.mock('./proof/camera', async (importOriginal) => ({ ...(await importOriginal<typeof import('./proof/camera')>()), canUseCamera: () => false }))

afterEach(cleanup)

const NONE: string[] = []

const A = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/a.jpg'
const B = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/b.jpg'
const C = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/c.jpg'

describe('SealPhotoPicker', () => {
  it('có nút X cho từng ảnh và chỉ bỏ đúng ảnh đó', () => {
    const onChange = vi.fn()
    render(<SealPhotoPicker vi value={[A, B, C]} onChange={onChange} required={false} />)
    expect(screen.getAllByRole('button', { name: /Bỏ ảnh \d/ })).toHaveLength(3)
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ ảnh 2' }))
    expect(onChange).toHaveBeenCalledWith([A, C])
  })
})

describe('bản nháp ảnh', () => {
  it('giữ ảnh khi trang bị gỡ rồi dựng lại, bỏ một ảnh thì lần sau chỉ còn ảnh còn lại', () => {
    clearDraft('test-seal-2')
    function Harness({ seed }: { seed?: string[] }) {
      const [urls, setUrls] = useDraft<string[]>('test-seal-2', NONE)
      return (
        <>
          {seed ? (
            <button type="button" onClick={() => setUrls(seed)}>
              seed
            </button>
          ) : null}
          <SealPhotoPicker vi value={urls} onChange={setUrls} required={false} />
        </>
      )
    }
    const first = render(<Harness seed={[A, B]} />)
    fireEvent.click(screen.getByText('seed'))
    expect(screen.getAllByRole('button', { name: /Bỏ ảnh \d/ })).toHaveLength(2)
    first.unmount()

    const second = render(<Harness />)
    expect(screen.getAllByRole('button', { name: /Bỏ ảnh \d/ })).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ ảnh 1' }))
    second.unmount()

    render(<Harness />)
    expect(screen.getAllByRole('button', { name: /Bỏ ảnh \d/ })).toHaveLength(1)
  })

  it('bản nháp của hai đối tượng khác nhau không lẫn vào nhau', () => {
    clearDraft('test-a')
    clearDraft('test-b')
    function Draft({ k }: { k: string }) {
      const [files, setFiles] = useDraft<File[]>(k, [])
      return (
        <>
          <span data-testid={k}>{files.length}</span>
          <button type="button" onClick={() => setFiles([new File(['x'], 'x.jpg', { type: 'image/jpeg' })])}>
            add-{k}
          </button>
        </>
      )
    }
    const view = render(
      <>
        <Draft k="test-a" />
        <Draft k="test-b" />
      </>,
    )
    fireEvent.click(screen.getByText('add-test-a'))
    expect(screen.getByTestId('test-a').textContent).toBe('1')
    expect(screen.getByTestId('test-b').textContent).toBe('0')
    view.unmount()
    clearDraft('test-a')
    render(<Draft k="test-a" />)
    expect(screen.getByTestId('test-a').textContent).toBe('0')
  })
})

describe('ProofPhotoPicker', () => {
  it('bỏ riêng từng ảnh bằng nút X', () => {
    const onChange = vi.fn()
    const files = [1, 2, 3].map((n) => new File([String(n)], `p${String(n)}.jpg`, { type: 'image/jpeg' }))
    URL.createObjectURL = vi.fn((f: Blob | MediaSource) => `blob:${(f as File).name}`)
    URL.revokeObjectURL = vi.fn()
    render(<ProofPhotoPicker vi files={files} onChange={onChange} label="Ảnh" />)
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ ảnh 3' }))
    expect(onChange).toHaveBeenCalledWith([files[0], files[1]])
  })
})
