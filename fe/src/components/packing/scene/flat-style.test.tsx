import { describe, expect, it } from 'vitest'
import { BoxGeometry, Group, LineSegments, Mesh, MeshLambertMaterial, MeshPhongMaterial, MeshStandardMaterial, SphereGeometry } from 'three'
import { illustrate, paletteColor } from './flat-style'

const groupOf = (mesh: Mesh): Group => new Group().add(mesh)
const lines = (mesh: Mesh): number => mesh.children.filter((c) => c instanceof LineSegments).length

describe('illustrate — đổi mô hình sang kiểu minh hoạ', () => {
  it('không sửa vật liệu gốc (file nằm trong cache dùng chung), giữ màu file tải lên', () => {
    const source = new MeshStandardMaterial({ name: 'my_fabric', color: '#123456', roughness: 0.1 })
    const mesh = new Mesh(new BoxGeometry(), source)
    illustrate(groupOf(mesh))
    expect(mesh.material).toBeInstanceOf(MeshLambertMaterial)
    expect((mesh.material as unknown as MeshLambertMaterial).color.getHexString()).toBe('123456')
    expect(source.color.getHexString()).toBe('123456')
  })

  it('file có sẵn đổi theo bảng màu, kể cả tên có đuôi .001 của Blender', () => {
    expect(paletteColor('cardboard_box.001')).toBe(paletteColor('cardboard_box'))
    expect(paletteColor('my_fabric')).toBeNull()
  })

  it('viền chỉ cho khối cứng ít cạnh: bỏ khi tắt và khi là màng trong suốt', () => {
    const make = (transparent: boolean): Mesh => new Mesh(new BoxGeometry(), new MeshStandardMaterial({ transparent, opacity: transparent ? 0.3 : 1 }))
    const [solid, film, bent] = [make(false), make(true), make(false)]
    const smooth = new Mesh(new SphereGeometry(1, 8, 200), new MeshStandardMaterial())
    illustrate(groupOf(solid))
    illustrate(groupOf(film))
    illustrate(groupOf(bent), { edges: false })
    illustrate(groupOf(smooth))
    expect([solid, film, bent, smooth].map(lines)).toEqual([1, 0, 0, 0])
  })

  it('hình cơ bản bóng vẫn khác hình nhám', () => {
    const make = (roughness: number): Mesh => new Mesh(new BoxGeometry(), new MeshStandardMaterial({ roughness }))
    const [gloss, matte] = [make(0.2), make(0.85)]
    illustrate(groupOf(gloss), { gloss: true })
    illustrate(groupOf(matte), { gloss: true })
    expect(gloss.material).toBeInstanceOf(MeshPhongMaterial)
    expect(matte.material).toBeInstanceOf(MeshLambertMaterial)
  })
})
