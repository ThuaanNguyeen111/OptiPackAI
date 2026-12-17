import { AlertTriangle, Package, Recycle } from 'lucide-react'
import type { PackingBoxSourceParcel } from '../../types/packing-plan'

/**
 * Một dòng cho biết kiện này sẽ lấy thùng tái sử dụng hay thùng mới (hệ thống tự chọn, ưu tiên tái sử dụng).
 * Dữ liệu từ `GET …/packing-plan/box-sources`. Kiện đã hủy / phải tháo thì không hiện gì.
 */
export function BoxSourceNote({ info, vi }: { info: PackingBoxSourceParcel | undefined; vi: boolean }) {
  if (!info || info.state === 'inactive') return null

  let text: string
  let tone = 'text-ink-muted'
  let Icon = Package

  if (info.state === 'consumed') {
    text =
      info.used === 'reused'
        ? vi ? 'Đã dùng thùng tái sử dụng' : 'Reused box used'
        : vi ? 'Đã dùng thùng mới' : 'New box used'
    if (info.used === 'reused') Icon = Recycle
  } else if (info.outOfStock) {
    text = vi
      ? 'Hết thùng này trong kho — đổi sang thùng khác trước khi niêm phong'
      : 'This box is out of stock — switch to another box before sealing'
    tone = 'text-danger'
    Icon = AlertTriangle
  } else if (info.planned === 'reused') {
    text = vi ? 'Sẽ lấy thùng tái sử dụng' : 'Will take a reused box'
    tone = 'text-success'
    Icon = Recycle
  } else {
    const why =
      info.forcedNewReason === 'NO_REUSED_STOCK'
        ? vi ? ' — hết thùng tái sử dụng' : ' — no reused boxes left'
        : info.forcedNewReason === 'NOT_REUSABLE'
          ? vi ? ' — loại thùng này không tái sử dụng' : ' — this box type is not reusable'
          : ''
    text = `${vi ? 'Sẽ lấy thùng mới' : 'Will take a new box'}${why}`
  }

  return (
    <p className={`mt-0.5 flex items-center gap-1.5 text-xs ${tone}`}>
      <Icon aria-hidden className="size-3.5 shrink-0" />
      <span>{text}</span>
    </p>
  )
}
