import { Check, TriangleAlert } from 'lucide-react'
import { shortRecipient, type PickTray } from '../../../lib/pick-line'
import { HelpLabel } from '../../ui/HelpTip'
import { Button } from '../../ui/Button'

export type TrayRow = { tray: PickTray; placed: number; needed: number; put: number }

/** Mọi khay của nhóm, đứng yên theo thứ tự A, B, C như trên xe đẩy. Khay của món đang lấy có số cần bỏ. */
export function PickTrays({
  vi,
  rows,
  verified,
  namesDiffer,
  unplaced,
  onEdit,
  done,
}: {
  vi: boolean
  rows: readonly TrayRow[]
  verified: boolean
  namesDiffer: boolean
  /** Số cái đã lấy của món đang chọn mà chưa xếp vào khay nào. */
  unplaced: number
  /** Có khi món đang chọn chia nhiều đơn: bấm khay để chuyển số giữa các khay. */
  onEdit?: () => void
  /** Đã lấy xong: khay là phần chính, khay xếp đủ có dấu tích. */
  done?: boolean
}) {
  const heading = done ? (vi ? 'Khay của nhóm' : 'Trays in this group') : vi ? 'Bỏ vào khay' : 'Put in tray'
  const warning = vi
    ? 'Nhóm có nhiều người nhận khác tên. Chia hàng vào đúng khay, không trộn khay.'
    : 'This group has different recipient names. Put items in the matching tray.'
  return (
    <section className="pk-trays" aria-label={done ? heading : vi ? 'Bỏ vào khay' : 'Trays'}>
      <header>
        <h2>
          <HelpLabel
            help={{
              title: done ? heading : vi ? 'Bỏ vào khay' : 'Trays',
              text: vi
                ? 'Mỗi khay là hàng của một đơn. Không trộn khay. Số đã xếp chỉ để bạn tự đối chiếu trên máy này. Món chia nhiều khay thì bấm khay để chuyển số sang khay khác.'
                : 'One tray per order. Do not mix trays. Placed counts are for your own checking on this device. For items split across trays, press a tray to move counts.',
            }}
          >
            {heading}
          </HelpLabel>
        </h2>
        {namesDiffer ? (
          <span className="pk-trays-warn" title={warning}>
            <TriangleAlert aria-hidden />
            {vi ? 'Khác tên' : 'Names differ'}
            <span className="sr-only">{warning}</span>
          </span>
        ) : null}
      </header>
      <ul data-verified={verified || undefined}>
        {rows.map(({ tray, placed, needed, put }) => {
          const body = (
            <>
              <b className="pk-tray-letter">{tray.label}</b>
              <span className="pk-tray-who">
                <span>{shortRecipient(tray.recipientName) || '—'}</span>
                <small>{[tray.platform, vi ? `xếp ${String(placed)}/${String(needed)}` : `${String(placed)}/${String(needed)} in`].filter(Boolean).join(', ')}</small>
              </span>
              {put > 0 ? (
                <strong>
                  {put}
                  <span className="sr-only">{vi ? ' cái bỏ vào khay này' : ' for this tray'}</span>
                </strong>
              ) : done && placed >= needed ? (
                <Check className="pk-tray-full" aria-hidden />
              ) : null}
            </>
          )
          const title = `${vi ? 'Khay' : 'Tray'} ${tray.label}: ${tray.recipientName || '—'}${tray.platform ? `, ${tray.platform}` : ''}`
          return (
            <li key={tray.key} data-put={put > 0 || undefined} data-short={(done && placed < needed) || undefined}>
              {onEdit ? (
                // eslint-disable-next-line no-restricted-syntax -- cả dòng khay là một nút hai dòng chữ, Button chung ép cao 36px và chữ đậm
                <button type="button" title={`${title}. ${vi ? 'Bấm để chuyển số giữa các khay' : 'Press to move counts between trays'}`} onClick={onEdit}>
                  {body}
                </button>
              ) : (
                <div title={title}>{body}</div>
              )}
            </li>
          )
        })}
      </ul>
      {unplaced > 0 && onEdit ? (
        <Button variant="secondary" size="sm" className="pk-trays-unplaced" onClick={onEdit}>
          {vi ? `Chưa xếp ${String(unplaced)} cái, xếp ngay` : `${String(unplaced)} not in a tray, place now`}
        </Button>
      ) : null}
    </section>
  )
}
