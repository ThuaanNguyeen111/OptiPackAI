import type { ReactElement } from 'react'
import { Camera, ImageOff } from 'lucide-react'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'

/** Hỏi lại trước khi niêm phong kiện không có ảnh (chỉ dùng khi cài đặt KHÔNG bắt buộc ảnh). */
export function MissingPhotoDialog({
  parcelNos,
  vi,
  onTakePhoto,
  onProceed,
  onClose,
}: {
  /** Rỗng = đóng hộp. */
  parcelNos: number[]
  vi: boolean
  onTakePhoto: () => void
  onProceed: () => void
  onClose: () => void
}): ReactElement {
  const list = parcelNos.join(', ')
  return (
    <Modal
      open={parcelNos.length > 0}
      onClose={onClose}
      role="alertdialog"
      size="sm"
      closeLabel={vi ? 'Đóng' : 'Close'}
      icon={<ImageOff aria-hidden className="text-warning" />}
      title={vi ? `Kiện ${list} chưa có ảnh` : `Parcel ${list} has no photo`}
      description={
        vi
          ? 'Không có ảnh thì không có bằng chứng đã đóng đủ hàng khi khách khiếu nại thiếu món hoặc hàng bể.'
          : 'Without a photo there is no proof of what was packed if the customer reports a missing or broken item.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onProceed}>
            {vi ? 'Niêm phong không ảnh' : 'Seal without photo'}
          </Button>
          <Button data-autofocus icon={<Camera aria-hidden />} onClick={onTakePhoto}>
            {vi ? 'Chụp ảnh' : 'Take photo'}
          </Button>
        </>
      }
    />
  )
}
