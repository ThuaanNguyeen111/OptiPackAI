import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { MarketplaceConsolidationBadge } from '../components/marketplace/MarketplaceConsolidationBadge'
import { consolidationBadgeLabel } from '../lib/consolidation-display'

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

  it('2 nền tảng khác nhau ghi "Gộp đa sàn (2 đơn)", không còn "Gộp 2 sàn"', () => {
    render(
      <MarketplaceConsolidationBadge
        grouped
        multiPlatform
        orderCount={2}
        platformCount={2}
        compact
      />,
    )
    expect(screen.getByText('Gộp đa sàn (2 đơn)')).toBeTruthy()
    expect(screen.queryByText('Gộp 2 sàn')).toBeNull()
    expect(screen.queryByText('Đơn gộp')).toBeNull()
  })

  it('nhóm đa sàn 3 đơn vẫn đếm theo số đơn', () => {
    render(
      <MarketplaceConsolidationBadge
        grouped
        multiPlatform
        orderCount={3}
        platformCount={2}
        compact
      />,
    )
    expect(screen.getByText('Gộp đa sàn (3 đơn)')).toBeTruthy()
    expect(screen.queryByText('Gộp 3 sàn')).toBeNull()
    expect(screen.queryByText('Gộp 2 sàn')).toBeNull()
  })
})

describe('consolidationBadgeLabel', () => {
  it('đa sàn compact và đầy đủ cùng một nhãn theo số đơn', () => {
    expect(consolidationBadgeLabel(true, 2, 'vi', true).label).toBe('Gộp đa sàn (2 đơn)')
    expect(consolidationBadgeLabel(true, 2, 'vi', false).label).toBe('Gộp đa sàn (2 đơn)')
    expect(consolidationBadgeLabel(true, 2, 'en', true).label).toBe('Multi-platform (2)')
  })
})
