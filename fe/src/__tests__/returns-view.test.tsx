import { describe, expect, it } from 'vitest'
import type { ReturnCost } from '@optipack/ops-core/returns'
import { missingLossText, parseVnd } from '../lib/return-cost'
import { createdRange, readReturnsView, returnsQuery, tabForStatus } from '../lib/returns-view'

const NOW = new Date('2026-12-25T03:00:00Z')
const view = (search: string, seesMoney = true) => readReturnsView(new URLSearchParams(search), seesMoney)

describe('Trả hàng: bộ lọc trên địa chỉ', () => {
  it('Tất cả xếp việc cần làm trước, tab khác mới nhất trước', () => {
    expect(returnsQuery(view(''), 20, NOW)).toMatchObject({ sort: 'work_first', tab: undefined })
    expect(returnsQuery(view('tab=done'), 20, NOW)).toMatchObject({ sort: 'newest', tab: 'done' })
  })

  it('vai trò không xem tiền: bỏ tab kiện mất và không gửi loss_*', () => {
    expect(view('tab=lost&sort=loss_desc', false)).toMatchObject({ tab: 'all', sort: '' })
    expect(returnsQuery(view('sort=loss_desc', false), 20, NOW).sort).toBe('work_first')
  })

  it('ngày tạo theo giờ Việt Nam, ngày cuối tính trọn ngày', () => {
    expect(createdRange(view('created=custom&from=2026-12-25&to=2026-12-25'), NOW)).toEqual({
      from: '2026-12-24T17:00:00.000Z',
      to: '2026-12-25T17:00:00.000Z',
    })
    expect(createdRange(view('created=7'), NOW).from).toBe('2026-12-18T17:00:00.000Z')
  })

  it('đường dẫn cũ ?status= vẫn dùng được, kể cả hãng đang hoàn về', () => {
    expect(view('status=requested').status).toBe('requested')
    expect(view('status=carrier_returning')).toMatchObject({ tab: 'warehouse', status: 'carrier_returning' })
    expect(tabForStatus('done', 'requested')).toBe('all')
    expect(tabForStatus('need_action', 'closed')).toBe('need_action')
  })
})

describe('Trả hàng: tiền lỗ', () => {
  const cost = (over: Partial<ReturnCost>): ReturnCost => ({ status: 'ready', totalVnd: 0, estimated: false, ...over }) as ReturnCost
  it('Chưa tính khác 0', () => {
    expect(missingLossText(cost({ totalVnd: 0 }))).toBeNull()
    expect(missingLossText(cost({ status: 'pending', totalVnd: null }))?.vi).toBe('Chưa tính')
    expect(missingLossText(cost({ status: 'missing_fee', totalVnd: null }))?.vi).toBe('Thiếu phí hãng')
  })
  it('đọc số tiền có dấu chấm', () => expect(parseVnd('37.000')).toBe(37000))
})
