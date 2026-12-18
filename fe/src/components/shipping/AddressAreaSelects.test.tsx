import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { findProvince, findWard, loadProvinces, loadWards } from '../../lib/vn-admin-units'
import { AddressAreaSelects } from './AddressAreaSelects'

afterEach(cleanup)

describe('danh mục địa giới mới', () => {
  it('tên tỉnh của đơn thiếu tiền tố vẫn khớp danh mục', async () => {
    const provinces = await loadProvinces()
    expect(provinces.length).toBe(34)
    expect(findProvince(provinces, 'Hồ Chí Minh')?.name).toBe('Thành phố Hồ Chí Minh')
    expect(findProvince(provinces, 'thanh pho ho chi minh')?.name).toBe('Thành phố Hồ Chí Minh')
    expect(findProvince(provinces, 'Đồng Nai')?.name).toBe('Đồng Nai')
    expect(findProvince(provinces, 'Không có')).toBeUndefined()
  })

  it('phường khớp cả khi thiếu chữ "Phường"', async () => {
    const provinces = await loadProvinces()
    const hcm = findProvince(provinces, 'Hồ Chí Minh')
    const wards = await loadWards(hcm?.id ?? '')
    expect(wards.length).toBeGreaterThan(100)
    expect(findWard(wards, 'Phường Tân Bình')?.name).toBe('Phường Tân Bình')
    expect(findWard(wards, 'Tân Bình')?.name).toBe('Phường Tân Bình')
  })
})

describe('AddressAreaSelects', () => {
  it('hiện tỉnh và phường của đơn sau khi nạp danh mục', async () => {
    render(
      <AddressAreaSelects
        province="Hồ Chí Minh"
        ward="Phường Tân Bình"
        vi
        onProvince={() => {}}
        onWard={() => {}}
      />,
    )
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Tỉnh / thành' }).textContent).toContain('Thành phố Hồ Chí Minh')
      expect(screen.getByRole('button', { name: 'Phường' }).textContent).toContain('Phường Tân Bình')
    })
  })

  it('chưa chọn tỉnh thì ô phường bị khoá và nhắc chọn tỉnh trước', async () => {
    render(<AddressAreaSelects province="" ward="" vi onProvince={() => {}} onWard={() => {}} />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Tỉnh / thành' }).textContent).toContain('Chọn tỉnh / thành')
    })
    const ward = screen.getByRole('button', { name: 'Phường' }) as HTMLButtonElement
    expect(ward.disabled).toBe(true)
    expect(ward.textContent).toContain('Chọn tỉnh trước')
  })

  it('chọn một tỉnh khác trong danh sách gọi onProvince với tên đầy đủ', async () => {
    const onProvince = vi.fn()
    render(<AddressAreaSelects province="" ward="" vi onProvince={onProvince} onWard={() => {}} />)
    await waitFor(() => {
      expect((screen.getByRole('button', { name: 'Tỉnh / thành' }) as HTMLButtonElement).disabled).toBe(false)
    })
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Tỉnh / thành' }), { button: 0, ctrlKey: false })
    const option = await screen.findByRole('menuitemradio', { name: /Đồng Nai/ })
    fireEvent.click(option)
    expect(onProvince).toHaveBeenCalledWith('Đồng Nai')
  })
})
