// Dữ liệu dùng chung cho test khung chọn ô kệ.
import type { ColorRecord } from '../../../api/catalog.api'
import type { BinLocationRecord, CategoryRecord, SkuBinAssignmentRecord, WarehouseZoneRecord } from '../../../types/warehouse-admin'

export const zone = (id: string, zoneCode: string, zoneName: string, zoneType: 'pick' | 'reserve' = 'pick'): WarehouseZoneRecord => ({ id, warehouseId: 'w', zoneCode, zoneName, description: '', isActive: true, zoneType })

/** `KA-D1-P02-T01-3`; mã cũ hơn (`KA-01-01`) thì không có bên, không có số ô. */
export function bin(binCode: string, more: Partial<BinLocationRecord> & { plan?: string } = {}): BinLocationRecord {
  const { plan, ...rest } = more
  const m = /^([A-Z]+)-(D\d+)-([TP])(\d+)-T(\d+)-(\d+)$/.exec(binCode)
  const old = binCode.split('-')
  const [categoryCode = null, size = null, colorCode = null] = plan?.split('/').map((part) => part || null) ?? []
  return {
    id: binCode, warehouseId: 'w', zoneId: `z-${m?.[1] ?? old[0]}`, binCode, aisle: m?.[2] ?? old[1] ?? '', rack: Number(m?.[4] ?? 1), level: Number(m?.[5] ?? old[2] ?? 1),
    isActive: true, layoutVersion: m ? 2 : 1, side: (m?.[3] as 'T' | 'P' | undefined) ?? null, cell: m ? Number(m[6]) : null, capacity: 20,
    designated: plan ? { categoryCode, size, colorCode } : null, pickSequence: null, ...rest,
  }
}

export const row = (binLocationId: string, masterSku: string, quantityOnHand: number, productName = 'Áo thun cổ tròn'): SkuBinAssignmentRecord =>
  ({ id: `${binLocationId}|${masterSku}`, warehouseId: 'w', platform: 'aurelle', shopId: 's', sellerSku: masterSku, binLocationId, quantityOnHand, masterSku, productName }) as SkuBinAssignmentRecord

const category = (code: string, name: string, parentCode: string | null, sizeScale: string[] = [], allowOverCapacity = true) =>
  ({ id: code, code, name, parentCode, level: parentCode ? 2 : 1, sizeScale, allowOverCapacity, isActive: true }) as unknown as CategoryRecord
export const categories = [
  category('AO', 'Áo', null), category('AOTHUN', 'Áo thun', 'AO', ['S', 'M', 'L']), category('SOMI', 'Áo sơ mi', 'AO', ['S', 'M', 'L']),
  category('GIAYDEP', 'Giày dép', null), category('DEP', 'Dép', 'GIAYDEP', ['38', '39'], false),
]
// eslint-disable-next-line no-restricted-syntax -- màu của sản phẩm là dữ liệu, không phải màu giao diện
export const colors = [{ code: 'VANG', name: 'Vàng', hex: '#f4c542' }, { code: 'DEN', name: 'Đen', hex: '#111111' }] as unknown as ColorRecord[]
export const zones = [zone('z-KA', 'KA', 'Áo'), zone('z-KC', 'KC', 'Giày dép')]
