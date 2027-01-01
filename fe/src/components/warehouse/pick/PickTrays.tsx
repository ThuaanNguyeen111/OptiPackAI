import { Check, TriangleAlert } from 'lucide-react'
import { shortRecipient, type PickTray } from '../../../lib/pick-line'
import { HelpLabel } from '../../ui/HelpTip'
import { Button } from '../../ui/Button'

export type TrayRow = { tray: PickTray; placed: number; needed: number; put: number; /** Vừa có hàng rơi vào. */ landed?: number }

/** Mọi khay của nhóm, đứng yên theo thứ tự A, B, C như trên xe đẩy. Khay của món đang lấy có số cần bỏ. */
export function PickTrays({ vi, rows, verified, namesDiffer, unplaced, onEdit, done }: {
  vi: boolean
  rows: readonly TrayRow[]
  verified: boolean
  namesDiffer: boolean
  unplaced: number
  onEdit?: () => void
  done?: boolean
}) {
  const warning = vi ? 'Khác tên người nhận, bỏ đúng khay' : 'Different recipients. Use the right tray.'
  return (
    <section className="pk-trays" data-dense={rows.length > 6 || undefined} aria-label={vi ? 'Khay' : 'Trays'}>
      <header>
        <h2>
          <HelpLabel help={{ title: vi ? 'Khay' : 'Tray', text: vi ? 'Mỗi đơn một khay trên xe đẩy. Khay có viền nâu là khay phải bỏ món đang lấy vào, kèm số cái.' : 'One tray per order on the cart. The brown tray is where this item goes, with the count.' }}>
            {done ? (vi ? 'Khay trên xe' : 'Trays on the cart') : vi ? 'Bỏ vào khay' : 'Put in tray'}
          </HelpLabel>
        </h2>
        {namesDiffer ? (
          <span className="pk-trays-warn" title={warning}>
            <TriangleAlert aria-hidden />
            {vi ? 'Khác tên' : 'Names differ'}
            <span className="sr-only">{warning}</span>
          </span>
        ) : null}
        {unplaced > 0 && onEdit ? (
          <Button variant="secondary" size="sm" className="pk-trays-unplaced" onClick={onEdit}>
            {vi ? `Chưa xếp ${String(unplaced)} cái, xếp ngay` : `${String(unplaced)} not in a tray, place now`}
          </Button>
        ) : null}
      </header>
      <ul data-verified={verified || undefined} data-many={rows.length > 4 || undefined} data-done={done || undefined}>
        {rows.map(({ tray, placed, needed, put, landed }, i) => {
          const full = needed > 0 && placed >= needed
          const body = (
            <>
              <b className="pk-tray-letter" data-drop>
                {tray.label}
              </b>
              <span className="pk-tray-who">
                <span>{shortRecipient(tray.recipientName) || '—'}</span>
                <small>
                  {[tray.platform].filter(Boolean).map((text) => `${text}, `)}
                  {vi && rows.length <= 2 ? 'xếp ' : ''}
                  <i key={placed}>{placed}</i>/{needed}
                  {vi ? '' : ' in'}
                </small>
              </span>
              {put > 0 ? (
                <strong>
                  {put}
                  <span className="sr-only">{vi ? ' cái bỏ vào khay này' : ' for this tray'}</span>
                </strong>
              ) : done && full ? (
                <Check className="pk-tray-full" style={{ animationDelay: `${String(i * 70)}ms` }} aria-hidden />
              ) : null}
              <span className="pk-tray-level" aria-hidden>
                <i style={{ transform: `scaleX(${String(needed > 0 ? Math.min(1, placed / needed) : 0)})` }} />
              </span>
            </>
          )
          const title = `${vi ? 'Khay' : 'Tray'} ${tray.label}: ${tray.recipientName || '—'}${tray.platform ? `, ${tray.platform}` : ''}`
          return (
            <li key={tray.key} data-tray={tray.key} data-put={put > 0 || undefined} data-full={full || undefined} data-short={(done && placed < needed) || undefined}>
              {landed ? <span key={landed} className="pk-tray-hit" aria-hidden /> : null}
              {onEdit ? (
                // eslint-disable-next-line no-restricted-syntax -- cả khay là một nút hai dòng chữ, Button chung ép cao 36px và chữ đậm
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
    </section>
  )
}
