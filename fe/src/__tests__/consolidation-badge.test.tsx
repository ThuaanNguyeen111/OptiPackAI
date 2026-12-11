import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { MarketplaceConsolidationBadge } from '../components/marketplace/MarketplaceConsolidationBadge'

afterEach(cleanup)

describe('Nhãn đơn gộp ở danh sách đơn hàng', () => {
  it('đơn gộp mà đơn cùng nhóm chưa được tải (đếm được 1) vẫn ghi "Đơn gộp"', () => {
    render(<MarketplaceConsolidationBadge grouped multiPlatform={false} orderCount={1} />)
    expect(screen.getByText('Đơn gộp')).toBeTruthy()
    expect(screen.queryByText('Đơn lẻ')).toBeNull()
  })

  it('đã tải đủ đơn trong nhóm thì giữ đúng số đếm', () => {
    render(
      <MarketplaceConsolidationBadge grouped multiPlatform={false} orderCount={5} compact={false} />,
    )
    expect(screen.getByText('Đơn gộp (5 đơn · cùng sàn)')).toBeTruthy()
  })

  it('đơn không gộp vẫn ghi "Đơn lẻ"', () => {
    render(<MarketplaceConsolidationBadge grouped={false} multiPlatform={false} orderCount={1} />)
    expect(screen.getByText('Đơn lẻ')).toBeTruthy()
  })

  it('gộp nhiều sàn trên list ghi "Gộp đa sàn", không đếm số sàn', () => {
    render(
      <MarketplaceConsolidationBadge
        grouped
        multiPlatform
        orderCount={4}
        platformCount={4}
        compact
      />,
    )
    expect(screen.getByText('Gộp đa sàn')).toBeTruthy()
    expect(screen.queryByText('Gộp 4 sàn')).toBeNull()
    expect(screen.queryByText('Gộp 2 sàn')).toBeNull()
  })
})
