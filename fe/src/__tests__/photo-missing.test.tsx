import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { EvidenceButton } from '../components/incidents/IncidentWarning'
import { PhotoThumbs } from '../components/ui/PhotoThumbs'

const A = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/a.jpg'
const B = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/b.jpg'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('ảnh không còn: bỏ khung của ảnh đó, giữ ảnh khác', () => {
  render(<PhotoThumbs urls={[A, B]} alt="Ảnh" />)
  fireEvent.error(screen.getAllByRole('img')[0]!)
  expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([B])
})

it('không còn ảnh nào: không hiện khung, không hiện chữ', () => {
  const { container } = render(<PhotoThumbs urls={[A]} alt="Ảnh" />)
  fireEvent.error(screen.getByRole('img'))
  expect(container.innerHTML).toBe('')
})

it('nút Xem ảnh bằng chứng chỉ đếm ảnh còn, hết ảnh thì ẩn nút', () => {
  const probes: { src: string; onerror: (() => void) | null }[] = []
  vi.stubGlobal('Image', class {
    src = ''
    onerror: (() => void) | null = null
    constructor() {
      probes.push(this)
    }
  })
  const { container } = render(<EvidenceButton urls={[A, B]} label="Ảnh" vi />)
  act(() => probes[0]!.onerror?.())
  expect(screen.getByRole('button', { name: 'Xem ảnh bằng chứng (1)' })).toBeTruthy()
  act(() => probes[1]!.onerror?.())
  expect(container.innerHTML).toBe('')
})
