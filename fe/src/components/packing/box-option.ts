import type { PackagingMaterialStock } from '../../api/packaging-materials.api'
import { formatCm, formatDimsCm } from '../../utils/units'
import type { SelectOption } from '../ui/Select'

/** Phần của thùng trong kho vật tư đủ để người đóng gói nhận ra thùng nào, to cỡ nào. */
export type BoxSpec = Pick<PackagingMaterialStock, 'code' | 'lengthCm' | 'widthCm' | 'heightCm' | 'qtyNew' | 'qtyReused'> &
  Partial<Pick<PackagingMaterialStock, 'kind'>>

/** Thùng: kích thước ngoài (lọt lòng + 2 thành carton). Túi: kích thước trải phẳng. */
function sizeText(box: BoxSpec, vi: boolean): string | null {
  if (box.kind === 'mailer') {
    if (box.widthCm == null || box.lengthCm == null) return null
    return `${vi ? 'phẳng' : 'flat'} ${formatCm(box.widthCm)} × ${formatCm(box.lengthCm)} cm`
  }
  if (box.lengthCm == null || box.widthCm == null || box.heightCm == null) return null
  return `${vi ? 'ngoài' : 'outer'} ${formatDimsCm(box.lengthCm, box.widthCm, box.heightCm)}`
}

function usable(box: BoxSpec): number {
  return box.qtyNew + box.qtyReused
}

/** Chữ phụ bên phải mỗi lựa chọn: kích thước và số thùng còn. Tìm được theo kích thước. */
export function boxSelectOption(box: BoxSpec, vi: boolean, label: string = box.code): SelectOption {
  const stock = usable(box) > 0 ? `${vi ? 'còn' : 'left'} ${String(usable(box))}` : vi ? 'hết' : 'out'
  const size = sizeText(box, vi)
  return { value: box.code, label, hint: size ? `${size} · ${stock}` : stock }
}

/** Dòng mô tả thùng đang chọn, hiện dưới ô chọn. */
export function boxSpecLine(box: BoxSpec | undefined, vi: boolean): string | undefined {
  if (!box) return undefined
  const size = sizeText(box, vi)
  const stock =
    usable(box) > 0
      ? vi
        ? `Còn ${String(usable(box))} thùng (mới ${String(box.qtyNew)}, tái sử dụng ${String(box.qtyReused)})`
        : `${String(usable(box))} left (new ${String(box.qtyNew)}, reused ${String(box.qtyReused)})`
      : vi
        ? 'Hết thùng này'
        : 'Out of stock'
  return size ? `${vi ? 'Kích thước' : 'Size'} ${size} · ${stock}` : stock
}
