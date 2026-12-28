import { Zap } from 'lucide-react'
import { platformName } from '../../../lib/platforms'

export type QueueRow = { id: string; code: string; platform: string; orders: number; express: boolean }

/** Các nhóm còn lại của ô chọn nhóm, cùng thứ tự, mở sẵn khi dưới danh sách còn chỗ. */
export function PickQueue({ vi, rows, onOpen }: { vi: boolean; rows: readonly QueueRow[]; onOpen: (id: string) => void }) {
  const title = vi ? 'Nhóm chờ lấy' : 'Groups waiting'
  return (
    <section className="pk-queue" aria-label={title}>
      <h2>{title}</h2>
      {rows.length === 0 ? (
        <p>{vi ? 'Không còn nhóm nào khác trong tab này' : 'No other groups in this tab'}</p>
      ) : (
        <ul>
          {rows.map((row) => (
            <li key={row.id}>
              {/* eslint-disable-next-line no-restricted-syntax -- cả dòng nhóm là một nút hai dòng chữ, Button chung ép cao 36px và chữ đậm */}
              <button type="button" onClick={() => onOpen(row.id)}>
                <b>{row.code}</b>
                {row.express ? (
                  <em>
                    <Zap aria-hidden />
                    {vi ? 'Hỏa tốc' : 'Express'}
                  </em>
                ) : null}
                <span>
                  {platformName(row.platform)}, {row.orders} {vi ? 'đơn' : row.orders === 1 ? 'order' : 'orders'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
