import { describe, expect, it } from 'vitest'
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three'
import { applyTint, cushionMotion, loopProgress, previewProgress } from './material-look'
import { DEFAULT_MATERIAL_LOOK } from '../../../api/packaging-materials.api'

describe('material-look', () => {
  it('đổi màu trên vật liệu riêng, không đụng vật liệu dùng chung; null = về màu gốc', () => {
    const shared = new MeshStandardMaterial({ color: '#b98a55', name: 'kraft' })
    const root = new Group()
    const mesh = new Mesh(new BoxGeometry(), shared)
    root.add(mesh)
    applyTint(root, '#ff0000')
    expect(mesh.material).not.toBe(shared)
    expect((mesh.material as MeshStandardMaterial).color.getHexString()).toBe('ff0000')
    expect(shared.color.getHexString()).toBe('b98a55')
    applyTint(root, null)
    expect((mesh.material as MeshStandardMaterial).color.getHexString()).toBe('b98a55')
  })

  it('chỉ đổi vật liệu theo tiền tố tên', () => {
    const root = new Group()
    const body = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ color: '#ffffff', name: 'pe_white' }))
    const label = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ color: '#ffffff', name: 'label_paper' }))
    root.add(body, label)
    applyTint(root, '#000000', ['pe_white'])
    expect((body.material as MeshStandardMaterial).color.getHexString()).toBe('000000')
    expect((label.material as MeshStandardMaterial).color.getHexString()).toBe('ffffff')
  })

  it('vòng lặp: nghỉ → chạy → giữ → lùi; tắt chuyển động = trạng thái cuối; tốc độ nhân thời gian', () => {
    expect(loopProgress(0.5)).toBe(0)
    expect(loopProgress(3.5)).toBe(1)
    expect(loopProgress(6.5)).toBe(0)
    expect(previewProgress({ ...DEFAULT_MATERIAL_LOOK, animate: false }, 0)).toBe(1)
    expect(previewProgress({ ...DEFAULT_MATERIAL_LOOK, speed: 2 }, 1.75)).toBe(1)
  })

  it('cách gập theo loại vật liệu chống sốc', () => {
    expect(cushionMotion('air_pillow')).toBe('inflate')
    expect(cushionMotion('kraft_paper')).toBe('crumple')
    expect(cushionMotion('foam_corner')).toBe('fitCorner')
    expect(cushionMotion('bubble_wrap')).toBe('halfFold')
  })
})
