import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ReplaceSkuImpact } from './ReplaceSkuImpact'

afterEach(cleanup)

describe('ReplaceSkuImpact', () => {
  it('nêu mã đổi, website tự đổi và sàn phải sửa tay', () => {
    const { container } = render(
      <ReplaceSkuImpact
        oldCode="AOTHUN-001-BE-L"
        newCode="AOTHUN-001-DEN-L"
        mappingCount={4}
        vi
        website={{
          newCode: 'AOTHUN-001-DEN-L',
          renamed: [{ platform: 'aurelle', shopId: '200000000101', from: 'AOTHUN-001-BE-L', to: 'AOTHUN-001-DEN-L' }],
          manual: [
            { platform: 'lazada', shopId: '201182096267', sellerSku: 'AOTHUN-001-BE-L', reason: 'Sửa mã trên sàn rồi nối lại.' },
          ],
          blockers: [],
        }}
      />,
    )
    const text = container.textContent ?? ''
    expect(text).toContain('AOTHUN-001-DEN-L')
    expect(text).toContain('4 liên kết SKU sàn')
    expect(text).toContain('Website tự đổi mã biến thể')
    expect(text).toContain('Phải sửa tay')
    expect(text).toContain('201182096267')
  })

  it('không có website nào đổi hoặc phải sửa tay thì không hiện hai khối đó', () => {
    const { container } = render(
      <ReplaceSkuImpact
        oldCode="A"
        newCode="B"
        mappingCount={0}
        vi
        website={{ newCode: 'B', renamed: [], manual: [], blockers: [] }}
      />,
    )
    const text = container.textContent ?? ''
    expect(text).not.toContain('Website tự đổi mã biến thể')
    expect(text).not.toContain('Phải sửa tay')
  })
})
