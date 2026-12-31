import { useEffect, useState } from 'react'
import { Input } from '../ui/Input'
import { Select, type SelectOption } from '../ui/Select'
import {
  findProvince,
  findWard,
  loadProvinces,
  loadWards,
  type AdminUnit,
} from '../../lib/vn-admin-units'

/**
 * Hai ô chọn Tỉnh / thành và Phường theo danh mục địa giới MỚI (34 tỉnh, phường theo tỉnh).
 * Hãng (GHN) đối chiếu tên phường với tỉnh, nên chọn từ danh sách thay vì gõ tay để khỏi sai chính tả.
 * Tên của đơn không có trong danh mục (đơn cũ, địa chỉ sàn che) vẫn hiện nguyên để Điều phối biết
 * đang là giá trị nào; không nạp được danh mục thì lùi về hai ô gõ tay như trước.
 */
export function AddressAreaSelects({
  province,
  ward,
  vi,
  labelled = false,
  onProvince,
  onWard,
}: {
  province: string
  ward: string
  vi: boolean
  labelled?: boolean
  onProvince: (name: string) => void
  onWard: (name: string) => void
}) {
  const [provinces, setProvinces] = useState<AdminUnit[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [wardList, setWardList] = useState<{ provinceId: string; list: AdminUnit[] } | null>(null)

  useEffect(() => {
    let cancelled = false
    void loadProvinces()
      .then((list) => {
        if (!cancelled) setProvinces(list)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const provinceUnit = provinces ? findProvince(provinces, province) : undefined
  const provinceId = provinceUnit?.id ?? null

  useEffect(() => {
    if (!provinceId) return
    let cancelled = false
    void loadWards(provinceId)
      .then((list) => {
        if (!cancelled) setWardList({ provinceId, list })
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [provinceId])

  /** Form cỡ thường có nhãn nhìn thấy; trang Giao hàng dùng cỡ nhỏ, nhãn chỉ cho trình đọc màn hình. */
  const look = (name: string) => (labelled ? { label: name } : { controlSize: 'sm' as const, className: 'text-xs', 'aria-label': name })

  if (failed) {
    return (
      <>
        <Input
          {...look(vi ? 'Tỉnh / thành' : 'Province')}
          value={province}
          onChange={(e) => onProvince(e.target.value)}
          placeholder={vi ? 'Tỉnh / thành (nếu địa chỉ bị che)' : 'Province if masked'}
        />
        <Input
          {...look(vi ? 'Phường' : 'Ward')}
          value={ward}
          onChange={(e) => onWard(e.target.value)}
          placeholder={vi ? 'Phường' : 'Ward'}
        />
      </>
    )
  }

  const wards = wardList && wardList.provinceId === provinceId ? wardList.list : []
  const wardUnit = findWard(wards, ward)

  // Giá trị của đơn không có trong danh mục: thêm làm một lựa chọn để ô không trống một cách khó hiểu.
  const provinceOptions: SelectOption[] = (provinces ?? []).map((row) => ({ value: row.name, label: row.name }))
  const provinceValue = provinceUnit?.name ?? province.trim()
  if (provinceValue && !provinceUnit) provinceOptions.unshift({ value: provinceValue, label: provinceValue })

  const wardOptions: SelectOption[] = wards.map((row) => ({ value: row.name, label: row.name }))
  const wardValue = wardUnit?.name ?? ward.trim()
  if (wardValue && !wardUnit) wardOptions.unshift({ value: wardValue, label: wardValue })

  return (
    <>
      <Select
        {...look(vi ? 'Tỉnh / thành' : 'Province')}
        value={provinceValue}
        options={provinceOptions}
        searchable
        disabled={!provinces}
        placeholder={provinces ? (vi ? 'Chọn tỉnh / thành' : 'Choose province') : vi ? 'Đang tải…' : 'Loading…'}
        emptyText={vi ? 'Không có tỉnh phù hợp.' : 'No matching province.'}
        onChange={onProvince}
      />
      <Select
        {...look(vi ? 'Phường' : 'Ward')}
        value={wardValue}
        options={wardOptions}
        searchable
        disabled={!provinceUnit}
        placeholder={
          !provinceUnit
            ? vi
              ? 'Chọn tỉnh trước'
              : 'Choose province first'
            : wardList?.provinceId === provinceId
              ? vi
                ? 'Chọn phường'
                : 'Choose ward'
              : vi
                ? 'Đang tải…'
                : 'Loading…'
        }
        emptyText={vi ? 'Không có phường phù hợp.' : 'No matching ward.'}
        onChange={onWard}
      />
    </>
  )
}
