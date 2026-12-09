import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { OpenIncident } from '../../api/order-groups.api'
import { IncidentChip } from './IncidentWarning'

afterEach(cleanup)

const damaged: OpenIncident = {
  groupId: 'g1abcdef12',
  groupCode: 'NG-1',
  kind: 'damaged',
  step: 'picking',
  stepLabel: 'Đang lấy hàng',
  assigneeId: 'u1',
  assigneeName: 'Nhân viên kho',
  waitingOn: 'picker',
  detail: 'Báo hỏng AO-M ×1 — Người báo (Rách)',
  note: null,
  reporterName: 'Người báo',
  reportedAt: '2026-12-09T08:00:00.000Z',
  photoUrls: ['https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/a.jpg'],
  reports: [],
  startedAt: '2026-12-09T08:00:00.000Z',
}

describe('IncidentChip', () => {
  it('không có sự cố thì không hiện gì', () => {
    const { container } = render(<IncidentChip incidents={undefined} vi />)
    expect(container.textContent).toBe('')
  })

  it('bấm chip: ghi rõ bước, người đang thực hiện và có nút xem ảnh bằng chứng', () => {
    render(<IncidentChip incidents={[damaged]} vi />)
    fireEvent.click(screen.getByRole('button', { name: /Sự cố/ }))
    expect(screen.getByText('Đang lấy hàng')).toBeTruthy()
    expect(screen.getByText(/Nhân viên kho \(nhân viên lấy hàng\) đang lấy món thay/)).toBeTruthy()
    expect(screen.getByText('Báo hỏng AO-M ×1')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Xem ảnh bằng chứng \(1\)/ }))
    expect(screen.getByRole('img', { name: /Ảnh bằng chứng 1/ })).toBeTruthy()
  })

  it('báo hỏng thêm món: một sự cố, liệt kê từng lần báo kèm ảnh của lần đó', () => {
    const second = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/b.jpg'
    render(
      <IncidentChip
        vi
        incidents={[
          {
            ...damaged,
            photoUrls: [...damaged.photoUrls, second],
            reports: [
              { detail: 'Báo hỏng AO-M ×1', reporterName: 'Người báo', at: '2026-12-09T08:00:00.000Z', photoUrls: damaged.photoUrls },
              { detail: 'Báo hỏng AO-M ×1', reporterName: 'Người báo', at: '2026-12-09T09:00:00.000Z', photoUrls: [second] },
            ],
          },
        ]}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /Sự cố/ }))
    expect(screen.getByText(/Lần 1/)).toBeTruthy()
    expect(screen.getByText(/Lần 2/)).toBeTruthy()
    expect(screen.getAllByRole('img').length).toBe(2)
    expect(screen.getByRole('button', { name: /Xem ảnh bằng chứng \(2\)/ })).toBeTruthy()
  })

  it('thiếu hàng: ghi chờ nhân viên đóng gói hoặc Admin quyết định, không có nút ảnh', () => {
    render(<IncidentChip incidents={[{ ...damaged, kind: 'missing', step: 'partial_needs_review', stepLabel: 'Thiếu hàng — chờ quyết định', waitingOn: 'packaging_or_admin', photoUrls: [] }]} vi />)
    fireEvent.click(screen.getByRole('button', { name: /Sự cố/ }))
    expect(screen.getByText(/Chờ nhân viên lấy hàng lấy bổ sung/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Xem ảnh bằng chứng/ })).toBeNull()
  })
})
