import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { PanelLeftClose, PanelLeftOpen, Zap } from 'lucide-react'
import { platformName } from '../../../lib/platforms'
import { Button } from '../../ui/Button'

export type QueueRow = { id: string; code: string; platform: string; orders: number; express: boolean }

/** Các nhóm còn lại của ô chọn nhóm, cùng thứ tự. */
export function PickQueue({ vi, rows, onOpen }: { vi: boolean; rows: readonly QueueRow[]; onOpen: (id: string) => void }) {
  const title = vi ? 'Nhóm chờ lấy' : 'Groups waiting'
  return (
    <section className="pk-queue" aria-label={title}>
      <h2>
        {title} <span>{rows.length}</span>
      </h2>
      {rows.length === 0 ? (
        <p>{vi ? 'Không còn nhóm nào khác trong tab này' : 'No other groups in this tab'}</p>
      ) : (
        <ul>
          {rows.map((row) => (
            <li key={row.id}>
              {/* eslint-disable-next-line no-restricted-syntax -- cả dòng nhóm là một nút hai dòng chữ, Button chung ép cao 36px và chữ đậm */}
              <button type="button" onClick={() => onOpen(row.id)}>
                <b>{row.code}</b>
                <span>
                  {platformName(row.platform)}, {row.orders} {vi ? 'đơn' : row.orders === 1 ? 'order' : 'orders'}
                </span>
                {row.express ? (
                  <em>
                    <Zap aria-hidden />
                    {vi ? 'Hỏa tốc' : 'Express'}
                  </em>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/**
 * Chỗ chứa nhóm chờ: bề ngang chạy từ 0 tới 248 px và đẩy khu lấy hàng ngay trong cùng bố cục, nên mép bảng và mép kệ
 * luôn là một. Bảng bên trong giữ cố định 248 px. Mở trang thì hiện thẳng, chỉ trượt khi có thu, mở sau đó.
 */
export function QueueRail({ open, children }: { open: boolean | null; children: ReactNode }) {
  const rail = useRef<HTMLDivElement>(null)
  const was = useRef(open)
  useLayoutEffect(() => {
    if (was.current === open) return
    const first = was.current === null
    was.current = open
    if (first) return
    rail.current?.setAttribute('data-live', '')
    rail.current?.closest('.pk-body')?.dispatchEvent(new Event('pk-rail'))
  }, [open])
  return (
    <div ref={rail} id="pk-rail" className="pk-rail" data-open={open === true || undefined} inert={open !== true}>
      {children}
    </div>
  )
}

/** Nút thu, mở nhóm chờ: luôn đứng đầu hàng trên cùng nên bấm qua lại không phải tìm. */
export function QueueToggle({ vi, rows, open, onToggle }: { vi: boolean; rows: readonly QueueRow[]; open: boolean; onToggle: () => void }) {
  const express = rows.filter((row) => row.express).length
  return (
    <Button
      variant="secondary"
      className="pk-queue-toggle"
      data-express={(!open && express > 0) || undefined}
      icon={open ? <PanelLeftClose /> : <PanelLeftOpen />}
      aria-expanded={open}
      aria-controls="pk-rail"
      aria-label={`${open ? (vi ? 'Thu danh sách nhóm chờ lấy' : 'Hide waiting groups') : vi ? 'Mở danh sách nhóm chờ lấy' : 'Show waiting groups'}, ${String(rows.length)} ${vi ? 'nhóm' : 'groups'}${express > 0 ? `, ${String(express)} ${vi ? 'hỏa tốc' : 'express'}` : ''}`}
      onClick={onToggle}
    >
      <span className="pk-queue-word">{open ? (vi ? 'Thu nhóm chờ' : 'Hide waiting') : vi ? 'Nhóm chờ' : 'Waiting'}</span>
      {open ? null : <b>{rows.length}</b>}
      {!open && express > 0 ? (
        <em>
          <Zap aria-hidden />
          {express} <span>{vi ? 'hỏa tốc' : 'express'}</span>
        </em>
      ) : null}
    </Button>
  )
}
