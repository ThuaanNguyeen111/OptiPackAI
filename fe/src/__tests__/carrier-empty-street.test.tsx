import { beforeEach, describe, expect, it, vi } from 'vitest'
import { startShipment } from '../api/shipments.api'
import { quoteShippingGroup } from '../api/shipping.api'
import { apiRequest, CARRIER_REQUEST_TIMEOUT_MS } from '../lib/api'

vi.mock('../lib/api', async (original) => ({
  ...(await original<typeof import('../lib/api')>()),
  apiRequest: vi.fn(),
}))
const request = vi.mocked(apiRequest)

// GHN từ chối số nhà lệch phường ("Địa chỉ nhận không hợp lệ"): Điều phối xoá số nhà thì phải gửi street '' để BE không lấy lại số nhà của đơn.
describe('Xoá số nhà gửi hãng', () => {
  beforeEach(() => request.mockReset())

  it('báo giá gửi street rỗng', async () => {
    request.mockResolvedValue({ quotes: [] })
    await quoteShippingGroup('g1', { street: '', ward_name: 'Xã Bàu Bàng' })
    expect(String(request.mock.calls[0]?.[0])).toContain('street=&')
  })

  it('báo giá chờ hãng lâu hơn API thường (hãng được hỏi giá từng kiện)', async () => {
    request.mockResolvedValue({ quotes: [] })
    await quoteShippingGroup('g1')
    expect(request.mock.calls[0]?.[1]?.timeoutMs).toBe(CARRIER_REQUEST_TIMEOUT_MS)
  })

  it('tạo vận đơn gửi to_location.street rỗng', async () => {
    request.mockResolvedValue({})
    await startShipment('g1', undefined, { carrierCode: 'GHN', toLocation: { street: '', ward_name: 'Xã Bàu Bàng' } }).catch(() => undefined)
    const body = request.mock.calls[0]?.[1]?.body as { to_location?: { street?: string } }
    expect(body.to_location?.street).toBe('')
  })
})
