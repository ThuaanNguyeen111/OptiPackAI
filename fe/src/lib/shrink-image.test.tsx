import { afterEach, describe, expect, it, vi } from 'vitest'
import { uploadProofPhotos } from '../api/proof-photos.api'
import { apiRequest } from './api'
import { shrinkImage } from './shrink-image'

vi.mock('./api', () => ({ apiRequest: vi.fn(() => Promise.resolve({ photos: [{ url: 'https://x/a.jpg' }] })) }))

const photo = () => new File([new Uint8Array(4_000_000)], 'IMG_1.PNG', { type: 'image/png' })

function fakeBrowser(outBytes: number) {
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ fillRect: vi.fn(), drawImage: vi.fn() }),
    toBlob: (cb: (b: Blob) => void) => cb(new Blob([new Uint8Array(outBytes)], { type: 'image/jpeg' })),
  }
  vi.stubGlobal('createImageBitmap', vi.fn(() => Promise.resolve({ width: 4032, height: 3024, close: vi.fn() })))
  vi.spyOn(document, 'createElement').mockReturnValue(canvas as unknown as HTMLCanvasElement)
  return canvas
}

function sentFile(): File {
  const options = vi.mocked(apiRequest).mock.lastCall?.[1] as { body: FormData }
  return options.body.get('files') as File
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('shrinkImage', () => {
  it('ảnh 12 MP thu về 1600 px JPG', async () => {
    const canvas = fakeBrowser(200_000)
    const out = await shrinkImage(photo())
    expect([canvas.width, canvas.height]).toEqual([1600, 1200])
    expect([out.size, out.type, out.name]).toEqual([200_000, 'image/jpeg', 'IMG_1.jpg'])
  })

  it('không đọc được ảnh (HEIC trên Chrome) hoặc ra lớn hơn thì gửi file gốc', async () => {
    const original = photo()
    fakeBrowser(5_000_000)
    expect(await shrinkImage(original)).toBe(original)
    vi.stubGlobal('createImageBitmap', vi.fn(() => Promise.reject(new Error('decode'))))
    expect(await shrinkImage(original)).toBe(original)
  })
})

describe('uploadProofPhotos', () => {
  it('ảnh bằng chứng và ảnh phiếu đều gửi bản đã thu nhỏ', async () => {
    fakeBrowser(200_000)
    await uploadProofPhotos([photo()])
    expect(sentFile().size).toBe(200_000)
    await uploadProofPhotos([photo()], 'receipt')
    expect(sentFile().size).toBe(200_000)
  })

  it('phiếu PDF gửi nguyên file', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(() => Promise.reject(new Error('decode'))))
    await uploadProofPhotos([new File([new Uint8Array(900_000)], 'phieu.pdf', { type: 'application/pdf' })], 'receipt')
    expect([sentFile().size, sentFile().name, sentFile().type]).toEqual([900_000, 'phieu.pdf', 'application/pdf'])
  })
})
