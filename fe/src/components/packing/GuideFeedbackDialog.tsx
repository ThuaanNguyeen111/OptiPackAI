import { useState, type ReactNode } from 'react'
import { MessageSquarePlus } from 'lucide-react'
import { sendGuideFeedback, type GuideFeedbackTopic } from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import { GUIDE_FEEDBACK_TOPICS } from '../../lib/guide-feedback-topics'
import { Button } from '../ui/Button'
import { Textarea } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { useToast } from '../ui/toast-context'


const MIN_LENGTH = 5

/** Nút "Góp ý cho AI": chọn vấn đề + ghi nội dung; Admin xem ở Cài đặt đóng gói & AI. */
export function GuideFeedbackButton({
  groupId,
  parcelNo,
  vi,
}: {
  groupId: string
  parcelNo: number
  vi: boolean
}): ReactNode {
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [topic, setTopic] = useState<GuideFeedbackTopic>('unclear')
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const tooShort = comment.trim().length < MIN_LENGTH

  function close(): void {
    if (busy) return
    setOpen(false)
    setError(null)
  }

  async function submit(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      await sendGuideFeedback(groupId, parcelNo, { topic, comment })
      toast({ message: vi ? 'Đã gửi góp ý cho quản trị viên.' : 'Feedback sent to the admin.', tone: 'success' })
      setComment('')
      setOpen(false)
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        className="text-xs"
        icon={<MessageSquarePlus aria-hidden />}
        onClick={() => setOpen(true)}
      >
        {vi ? 'Góp ý cho AI' : 'Give AI feedback'}
      </Button>
      <Modal
        open={open}
        onClose={close}
        size="md"
        title={vi ? 'Góp ý cho hướng dẫn AI' : 'Feedback on the AI guide'}
        closeLabel={vi ? 'Đóng' : 'Close'}
        footer={
          <>
            <Button variant="secondary" onClick={close} disabled={busy}>
              {vi ? 'Hủy' : 'Cancel'}
            </Button>
            <Button onClick={() => void submit()} disabled={tooShort || busy} loading={busy}>
              {vi ? 'Gửi góp ý' : 'Send feedback'}
            </Button>
          </>
        }
      >
        <div className="space-y-4 text-sm">
          <p className="text-ink-muted">
            {vi
              ? `Góp ý cho hướng dẫn kiện ${String(parcelNo)}. Quản trị viên sẽ đọc ở trang Cài đặt đóng gói & AI để chỉnh cách AI viết.`
              : `About the guide for parcel ${String(parcelNo)}. Admins read it in Packing & AI settings.`}
          </p>
          <fieldset>
            <legend className="mb-2 font-medium text-ink">{vi ? 'Vấn đề gặp phải' : 'What went wrong'}</legend>
            <div className="flex flex-wrap gap-2">
              {GUIDE_FEEDBACK_TOPICS.map((option) => (
                <Button
                  key={option.value}
                  variant={topic === option.value ? 'primary' : 'secondary'}
                  size="sm"
                  aria-pressed={topic === option.value}
                  className={cn('text-xs')}
                  onClick={() => setTopic(option.value)}
                >
                  {vi ? option.vi : option.en}
                </Button>
              ))}
            </div>
          </fieldset>
          <Textarea
            label={vi ? 'Nội dung góp ý' : 'Your feedback'}
            hint={vi ? `Ít nhất ${String(MIN_LENGTH)} ký tự, tối đa 500.` : `${String(MIN_LENGTH)}–500 characters.`}
            value={comment}
            maxLength={500}
            rows={4}
            autoFocus
            placeholder={vi ? 'Ví dụ: bước 3 bảo gập áo trước khi cho vào túi, nhưng thực tế phải bỏ giấy lót trước.' : undefined}
            onChange={(event) => setComment(event.target.value)}
          />
          {error ? (
            <p className="text-danger" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      </Modal>
    </>
  )
}
