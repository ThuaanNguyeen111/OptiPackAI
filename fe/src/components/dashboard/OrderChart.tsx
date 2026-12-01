import { useState } from 'react'

export type OrderDay = {
  date: string
  ordersReceived: number
  ordersDelivered: number
}

const GRID_STEPS = [1, 0.5, 0]

function formatDay(date: string): string {
  const [, month, day] = date.split('-')
  return `${day}/${month}`
}

export function OrderChart({ days, vi }: { days: OrderDay[]; vi: boolean }) {
  const [hovered, setHovered] = useState<number | null>(null)
  // Làm tròn lên số chẵn để vạch giữa không ra số lẻ.
  const peak = Math.max(2, ...days.map((day) => Math.max(day.ordersReceived, day.ordersDelivered)))
  const max = peak + (peak % 2)
  const active = hovered === null ? null : (days[hovered] ?? null)
  const placedLabel = vi ? 'Đơn nhận' : 'Received'
  const deliveredLabel = vi ? 'Đã giao' : 'Delivered'

  if (days.length === 0) {
    return <p className="dash-empty mt-3">{vi ? 'Chưa có đơn trong kỳ.' : 'No orders in range.'}</p>
  }

  return (
    <div className="dash-chart">
      <div className="dash-legend">
        <span>
          <i className="dash-swatch dash-swatch-placed" aria-hidden />
          {placedLabel}
        </span>
        <span>
          <i className="dash-swatch dash-swatch-delivered" aria-hidden />
          {deliveredLabel}
        </span>
      </div>

      <div className="dash-plot" onMouseLeave={() => setHovered(null)}>
        {GRID_STEPS.map((step) => (
          <div key={step} className="dash-grid" style={{ bottom: `${step * 100}%` }}>
            <span>{max * step}</span>
          </div>
        ))}

        <div className="dash-bars" aria-hidden>
          {days.map((day, index) => (
            <div
              key={day.date}
              className={`dash-col ${hovered === index ? 'is-active' : ''}`}
              onMouseEnter={() => setHovered(index)}
            >
              <span
                className="dash-bar dash-bar-placed"
                style={{ height: `${(day.ordersReceived / max) * 100}%` }}
              />
              <span
                className="dash-bar dash-bar-delivered"
                style={{ height: `${(day.ordersDelivered / max) * 100}%` }}
              />
            </div>
          ))}
        </div>

        {active && hovered !== null ? (
          <div
            className="dash-tooltip"
            style={{
              left: `calc(44px + (100% - 44px) * ${(hovered + 0.5) / days.length})`,
              transform: hovered > days.length / 2 ? 'translateX(-100%)' : undefined,
            }}
          >
            <strong>{formatDay(active.date)}</strong>
            <p>
              <i className="dash-swatch dash-swatch-placed" aria-hidden />
              {placedLabel} <b>{active.ordersReceived}</b>
            </p>
            <p>
              <i className="dash-swatch dash-swatch-delivered" aria-hidden />
              {deliveredLabel} <b>{active.ordersDelivered}</b>
            </p>
          </div>
        ) : null}
      </div>

      <div className="dash-axis" aria-hidden>
        <span>{formatDay(days[0]!.date)}</span>
        <span>{formatDay(days[days.length - 1]!.date)}</span>
      </div>

      {/* sr-only đặt trên div: thẻ table bỏ qua height 1px và làm cả trang dài ra */}
      <div className="sr-only">
        {/* eslint-disable-next-line no-restricted-syntax -- bảng ẩn cho trình đọc màn hình */}
        <table>
          <caption>{vi ? 'Đơn theo ngày' : 'Orders by day'}</caption>
          <thead>
            <tr>
              <th>{vi ? 'Ngày' : 'Date'}</th>
              <th>{placedLabel}</th>
              <th>{deliveredLabel}</th>
            </tr>
          </thead>
          <tbody>
            {days.map((day) => (
              <tr key={day.date}>
                <td>{formatDay(day.date)}</td>
                <td>{day.ordersReceived}</td>
                <td>{day.ordersDelivered}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
