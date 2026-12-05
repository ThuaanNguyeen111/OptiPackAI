import { describe, expect, it } from 'vitest'
import { toBinGridOptions } from './bin-grid-options'
import type { BinLocationRecord, WarehouseZoneRecord } from '../types/warehouse-admin'

function zone(id: string, zoneCode: string): WarehouseZoneRecord {
  return { id, warehouseId: 'w', zoneCode, zoneName: zoneCode, description: '', isActive: true }
}

function bin(id: string, zoneId: string, binCode: string): BinLocationRecord {
  return {
    id,
    warehouseId: 'w',
    zoneId,
    binCode,
    aisle: '1',
    rack: 1,
    level: 1,
    isActive: true,
    layoutVersion: 2,
    side: 'T',
    cell: 1,
    capacity: null,
    designated: null,
    pickSequence: null,
  }
}

describe('toBinGridOptions', () => {
  it('chia theo thứ tự khu và gắn SKU vào đúng ô', () => {
    const options = toBinGridOptions(
      [bin('b-kb', 'kb', 'KB-01'), bin('b-ka', 'ka', 'KA-01'), bin('orphan', 'x', 'ZZ-01')],
      [zone('ka', 'KA'), zone('kb', 'KB')],
      [{ binLocationId: 'b-ka', sellerSku: 'AO-M' }],
    )
    expect(options.map((row) => `${row.group ?? ''}:${row.code}:${row.sku ?? ''}`)).toEqual([
      'KA:KA-01:AO-M',
      'KB:KB-01:',
      ':ZZ-01:',
    ])
    expect(options[0]?.skus).toEqual([{ sku: 'AO-M', quantity: null }])
  })

  it('cộng tồn của cùng một mã và giữ riêng từng mã', () => {
    const options = toBinGridOptions(
      [bin('b', 'ka', 'KA-01')],
      [zone('ka', 'KA')],
      [
        { binLocationId: 'b', sellerSku: 'AO-M', quantityOnHand: 2 },
        { binLocationId: 'b', sellerSku: 'AO-M', quantityOnHand: 3 },
        { binLocationId: 'b', sellerSku: 'AO-L', quantityOnHand: 1 },
      ],
    )
    expect(options[0]?.skus).toEqual([
      { sku: 'AO-M', quantity: 5 },
      { sku: 'AO-L', quantity: 1 },
    ])
  })
})
