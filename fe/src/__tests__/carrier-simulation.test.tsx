import { describe, expect, it } from 'vitest'
import { defaultSimulationStatus, simulationOptions } from '../lib/carrier-simulation'

const allCodes = ['ready_to_pick', 'picking', 'money_collect_picking', 'picked', 'delivering', 'delivered', 'delivery_fail', 'waiting_to_return', 'exception', 'lost'].map(
  (status) => ({ status }),
)

describe('simulationOptions', () => {
  it('các trạng thái ứng với tab, thêm thất lạc, theo đúng thứ tự', () => {
    expect(simulationOptions(allCodes, '', true).map((row) => row.label)).toEqual([
      'Đang giao',
      'Đã giao',
      'Giao thất bại',
      'Đang hoàn về',
      'Thất lạc',
    ])
  })

  it('bỏ trạng thái trùng với trạng thái hãng hiện tại', () => {
    const options = simulationOptions(allCodes, 'delivering', true)
    expect(options.map((row) => row.status)).not.toContain('delivering')
  })

  it('không đưa ra mã mà BE không cho mô phỏng', () => {
    const options = simulationOptions([{ status: 'delivered' }], '', true)
    expect(options.map((row) => row.status)).toEqual(['delivered'])
  })
})

describe('defaultSimulationStatus', () => {
  const options = simulationOptions(allCodes, '', true)
  it('chờ hãng lấy / trung chuyển → đang giao', () => {
    expect(defaultSimulationStatus('awaiting_pickup', options)).toBe('delivering')
    expect(defaultSimulationStatus('in_transit', options)).toBe('delivering')
  })
  it('đang giao → đã giao', () => {
    expect(defaultSimulationStatus('out_for_delivery', options)).toBe('delivered')
  })
  it('giao thất bại → đang hoàn về', () => {
    expect(defaultSimulationStatus('delivery_failed', options)).toBe('waiting_to_return')
  })
  it('không có lựa chọn nào thì để trống', () => {
    expect(defaultSimulationStatus('awaiting_pickup', [])).toBe('')
  })
})
