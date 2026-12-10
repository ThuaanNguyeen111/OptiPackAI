import { useEffect, useState } from 'react'
import { listDistricts, listProvinces } from '../../api/warehouse.api'
import { formatApiError } from '../../lib/api'
import type { VnDistrictOption, VnProvinceOption } from '../../types/warehouse-admin'
import { Select } from '../ui/Select'

let provinceCache: Promise<VnProvinceOption[]> | null = null

function loadProvinces(): Promise<VnProvinceOption[]> {
  provinceCache ??= listProvinces().catch((err: unknown) => {
    provinceCache = null
    throw err
  })
  return provinceCache
}

export type WarehouseLocation = { provinceCode: string; districtCode: string }

/** Tỉnh/TP rồi Quận/Huyện theo danh mục BE; đổi tỉnh thì xoá quận đã chọn. */
export function WarehouseLocationFields({
  vi,
  value,
  onChange,
  disabled,
}: {
  vi: boolean
  value: WarehouseLocation
  onChange: (next: WarehouseLocation) => void
  disabled?: boolean
}) {
  const [provinces, setProvinces] = useState<VnProvinceOption[]>([])
  const [loaded, setLoaded] = useState<{ provinceCode: string; rows: VnDistrictOption[] }>({ provinceCode: '', rows: [] })
  const districts = loaded.provinceCode === value.provinceCode ? loaded.rows : []
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    loadProvinces()
      .then((rows) => {
        if (alive) setProvinces(rows)
      })
      .catch((err: unknown) => {
        if (alive) setError(formatApiError(err))
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!value.provinceCode) return
    const provinceCode = value.provinceCode
    let alive = true
    listDistricts(provinceCode)
      .then((rows) => {
        if (alive) setLoaded({ provinceCode, rows })
      })
      .catch((err: unknown) => {
        if (alive) setError(formatApiError(err))
      })
    return () => {
      alive = false
    }
  }, [value.provinceCode])

  return (
    <>
      <Select
        searchable
        label={vi ? 'Tỉnh/Thành phố' : 'Province/City'}
        placeholder={vi ? 'Chọn tỉnh/thành phố' : 'Choose province'}
        value={value.provinceCode}
        disabled={disabled}
        error={error || undefined}
        onChange={(provinceCode) => onChange({ provinceCode, districtCode: '' })}
        options={provinces.map((row) => ({ value: row.code, label: row.fullName || row.name }))}
      />
      <Select
        searchable
        label={vi ? 'Quận/Huyện' : 'District'}
        placeholder={value.provinceCode ? (vi ? 'Chọn quận/huyện' : 'Choose district') : vi ? 'Chọn tỉnh trước' : 'Choose province first'}
        value={value.districtCode}
        disabled={disabled || !value.provinceCode}
        onChange={(districtCode) => onChange({ ...value, districtCode })}
        options={districts.map((row) => ({ value: row.code, label: row.fullName }))}
      />
    </>
  )
}
