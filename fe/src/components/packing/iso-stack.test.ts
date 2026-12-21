import { describe, expect, it } from 'vitest'
import { layerHeights, paintOrder, project, rotateBlock, rotatedSize } from './iso-stack'

const b = (key: string, x: number, y: number, z: number, dx = 10, dy = 20, dz = 5) => ({ key, x, y, z, dx, dy, dz })

describe('iso-stack — AOFP-699', () => {
  it('xoay 90° bốn lần quay về chỗ cũ, kích thước dài/rộng đổi chỗ ở góc lẻ', () => {
    const a = b('a', 5, 7, 0)
    expect(rotateBlock(a, 100, 60, 1)).toMatchObject({ x: 60 - 27, y: 5, dx: 20, dy: 10 })
    expect(rotateBlock(a, 100, 60, 4)).toMatchObject({ x: 5, y: 7, dx: 10, dy: 20 })
    expect(rotateBlock(a, 100, 60, -1)).toEqual(rotateBlock(a, 100, 60, 3))
    expect(rotatedSize(100, 60, 1)).toEqual({ length: 60, width: 100 })
  })

  it('tầng theo độ cao đáy; khối gần vẽ sau khối xa', () => {
    expect(layerHeights([b('a', 0, 0, 0), b('b', 0, 0, 12.2), b('c', 50, 0, 0)])).toEqual([0, 12])
    expect(paintOrder([b('near', 50, 50, 0), b('far', 0, 0, 0)]).map((x) => x.key)).toEqual(['far', 'near'])
  })

  it('chiếu đẳng trắc: cao hơn thì lên trên màn hình', () => {
    expect(project(0, 0, 10)[1]).toBeLessThan(project(0, 0, 0)[1])
  })
})
