import { describe, expect, it } from 'vitest'
import type { PackagingModelEntry } from '../../api/packaging-materials.api'
import { toModelUrls } from './use-packaging-models'

function entry(code: string, kind: PackagingModelEntry['kind'], url: string | null, materialType: string | null = null): PackagingModelEntry {
  return {
    code,
    kind,
    material_type: materialType,
    model: { id: code, version: 1, source: url ? 'upload' : 'primitive', kind: 'rigid', url, primitive: null, name: code },
  }
}

describe('toModelUrls — mô hình 3D gắn cho vật tư', () => {
  it('thùng / túi theo mã; bỏ mô hình không có file', () => {
    const r = toModelUrls([entry('CTN-003', 'box', 'https://x/a.glb'), entry('MLR-01', 'mailer', null)])
    expect(r.byCode).toEqual({ 'CTN-003': 'https://x/a.glb' })
  })

  it('vật liệu chống sốc theo loại: mã có trong kiện thắng mã khác cùng loại', () => {
    const list = [entry('AIR-A', 'cushioning', 'https://x/a.glb', 'air_pillow'), entry('AIR-B', 'cushioning', 'https://x/b.glb', 'air_pillow')]
    expect(toModelUrls(list).byMaterialType.air_pillow).toBe('https://x/a.glb')
    expect(toModelUrls(list, ['AIR-B']).byMaterialType.air_pillow).toBe('https://x/b.glb')
  })
})
