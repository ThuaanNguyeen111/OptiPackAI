import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { assignSkuToBin } from '../api/warehouse.api'
import { useMarketplaceOrders } from '../hooks/useMarketplaceOrders'
import { apiRequest } from '../lib/api'

vi.mock('../lib/api', async (original) => ({
  ...(await original<typeof import('../lib/api')>()),
  apiRequest: vi.fn(),
}))
const request = vi.mocked(apiRequest)

describe('Mã sàn gửi lên BE đúng sàn của dữ liệu, không mặc định Lazada', () => {
  beforeEach(() => {
    request.mockReset()
  })

  it('gán SKU Chợ Phiên vào ô kho giữ nguyên sàn', async () => {
    request.mockResolvedValue({ id: 'a1' })
    const input = { platform: 'chophien', shop_id: 's', seller_sku: 'AO-M', bin_location_id: 'b1' }
    await assignSkuToBin('w1', input).catch(() => undefined)
    expect(request.mock.calls[0]?.[1]).toMatchObject({ body: { platform: 'chophien' } })
  })

  it('đồng bộ nhiều shop: cộng kết quả, shop lỗi không chặn shop sau và vẫn báo lỗi', async () => {
    request.mockImplementation((path: string) => {
      if (path.startsWith('/orders/lazada/sync')) return Promise.reject(new Error('token hết hạn'))
      if (path.includes('/sync')) return Promise.resolve({ fetched: 2, upserted: 2, newlyConsolidated: 1 })
      return Promise.resolve({ orders: [], nextCursor: null })
    })
    const { result } = renderHook(() => useMarketplaceOrders())
    let total: unknown
    await act(async () => {
      total = await result.current.sync(
        [
          { platform: 'lazada', shopId: '1' },
          { platform: 'aurelle', shopId: '2' },
          { platform: 'chophien', shopId: '3' },
        ],
        {},
      )
    })
    expect(total).toEqual({ fetched: 4, upserted: 4, newlyConsolidated: 2 })
    expect(result.current.error).toBeTruthy()
    expect(result.current.syncing).toBe(false)
  })
})
