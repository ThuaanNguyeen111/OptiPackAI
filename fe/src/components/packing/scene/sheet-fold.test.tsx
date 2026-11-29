import { describe, expect, it } from 'vitest'
import { BoxGeometry, Matrix4, Mesh, MeshStandardMaterial, type BufferAttribute } from 'three'
import { foldSheets, prepareSheet } from './sheet-fold'

/** Màng xốp hơi trong bubble_wrap.glb: một hộp phẳng 24 đỉnh, không có đỉnh nào trên đường gập. */
function film(): Mesh {
  return new Mesh(new BoxGeometry(1, 0.002, 0.6), new MeshStandardMaterial())
}

describe('sheet-fold', () => {
  it('chia nhỏ màng phẳng ít đỉnh để có đỉnh nằm trên đường gập (không gập ra tam giác)', () => {
    const mesh = film()
    const sheet = prepareSheet(mesh, new Matrix4(), 1)
    const pos = mesh.geometry.attributes.position as BufferAttribute
    expect(pos.count).toBeGreaterThan(24)
    let nearHinge = 0
    for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getX(i)) <= 1 / 48 + 1e-6) nearHinge++
    expect(nearHinge).toBeGreaterThan(0)
    expect(sheet.rest.length).toBe(pos.count * 3)
  })

  it('gập 180°: nửa phải lật đè lên nửa trái, pháp tuyến lật theo, không làm méo hình gốc', () => {
    const mesh = film()
    const original = mesh.geometry
    const sheet = prepareSheet(mesh, new Matrix4(), 1)
    expect(mesh.geometry).not.toBe(original)
    foldSheets([sheet], 0, 0.001, Math.PI)
    const pos = mesh.geometry.attributes.position as BufferAttribute
    const nor = mesh.geometry.attributes.normal as BufferAttribute
    // Gộp kiểm tra (lưới đã chia có hàng nghìn đỉnh — expect từng đỉnh quá chậm).
    let minX = Infinity
    let maxX = -Infinity
    let flippedWrong = 0
    for (let i = 0; i < pos.count; i++) {
      minX = Math.min(minX, pos.getX(i))
      maxX = Math.max(maxX, pos.getX(i))
      // Mặt trên của nửa lật sang phải quay xuống dưới.
      if (sheet.rest[i * 3] > 0.01 && sheet.restNormal && sheet.restNormal[i * 3 + 1] > 0.9 && nor.getY(i) > -0.9) flippedWrong++
    }
    expect(maxX).toBeLessThanOrEqual(1e-6)
    expect(minX).toBeGreaterThanOrEqual(-0.5 - 1e-6)
    expect(flippedWrong).toBe(0)
    foldSheets([sheet], 0, 0.001, 0)
    let drift = 0
    for (let i = 0; i < pos.count; i++) drift = Math.max(drift, Math.abs(pos.getX(i) - sheet.rest[i * 3]))
    expect(drift).toBeLessThan(1e-6)
  })
})
