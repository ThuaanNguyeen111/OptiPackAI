import { useEffect, useState, type ReactNode } from 'react'
import { MessageSquarePlus, ThumbsUp } from 'lucide-react'
import { listSimilarFeedback, sendGuideFeedback, supportGuideFeedback, type GuideFeedbackItem, type GuideFeedbackTopic } from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import { STAFF_FEEDBACK_TOPICS } from '../../lib/guide-feedback-topics'
import { Button } from '../ui/Button'
import { Textarea } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { Select } from '../ui/Select'
import { useToast } from '../ui/toast-context'

const MIN_LENGTH = 5
const WHOLE = '0'

/**
 * Nút "Góp ý cho AI": chọn bước, vấn đề và ghi nội dung. Admin duyệt ở Cài đặt đóng gói & AI; chỉ góp ý đã duyệt
 * mới được AI dùng (AOFP-490). AOFP-772: chọn một bước thì hiện trước góp ý đã có cho đúng bước đó của kiện cùng
 * loại hàng — giống ý mình thì bấm "+1", không phải viết lại. Muốn đổi thùng thì dùng Cấu hình lại, không góp ý.
 */
export function GuideFeedbackButton({
  groupId,
  parcelNo,
  vi,
  stepCount = 0,
}: {
  groupId: string
  parcelNo: number
  vi: boolean
  /** Số bước đặt món của kiện, để chọn góp ý cho đúng một bước. 0 = kiện chưa có hướng dẫn: không có gì để góp ý. */
  stepCount?: number
}): ReactNode {
  const { toast } = useToast()
  const t = (a: string, b: string): string => (vi ? a : b)
  const [open, setOpen] = useState(false)
  const [topic, setTopic] = useState<GuideFeedbackTopic>('unclear')
  const [step, setStep] = useState(WHOLE)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [similar, setSimilar] = useState<GuideFeedbackItem[]>([])
  const tooShort = comment.trim().length < MIN_LENGTH
  const stepNo = Number(step)

  // Góp ý đã có cho đúng bước này: tải khi mở hộp và mỗi khi đổi bước.
  useEffect(() => {
    if (!open || stepNo < 1) return
    let live = true
    listSimilarFeedback(groupId, parcelNo, stepNo)
      .then((items) => {
        if (live) setSimilar(items)
      })
      .catch(() => {
        if (live) setSimilar([])
      })
    return () => {
      live = false
    }
  }, [open, stepNo, groupId, parcelNo])

  if (stepCount === 0) return null

  function close(): void {
    if (busy) return
    setOpen(false)
    setError(null)
  }

  async function submit(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      await sendGuideFeedback(groupId, parcelNo, { topic, comment, stepNo: stepNo > 0 ? stepNo : null })
      toast({ message: t('Đã gửi góp ý cho quản trị viên.', 'Feedback sent to the admin.'), tone: 'success' })
      setComment('')
      setOpen(false)
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  async function plusOne(id: string): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      const supportCount = await supportGuideFeedback(id)
      setSimilar((items) => items.map((item) => (item.id === id ? { ...item, supportCount, supportedByMe: true } : item)))
      toast({ message: t('Đã ghi nhận +1. Không cần viết lại góp ý này.', 'Counted. No need to write it again.'), tone: 'success' })
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button variant="secondary" size="sm" className="text-xs" icon={<MessageSquarePlus aria-hidden />} onClick={() => setOpen(true)}>
        {t('Góp ý cho AI', 'Give AI feedback')}
      </Button>
      <Modal
        open={open}
        onClose={close}
        size="md"
        title={t('Góp ý cho hướng dẫn AI', 'Feedback on the AI guide')}
        closeLabel={t('Đóng', 'Close')}
        footer={
          <>
            <Button variant="secondary" onClick={close} disabled={busy}>
              {t('Hủy', 'Cancel')}
            </Button>
            <Button onClick={() => void submit()} disabled={tooShort || busy} loading={busy}>
              {t('Gửi góp ý', 'Send feedback')}
            </Button>
          </>
        }
      >
        <div className="space-y-4 text-sm">
          <p className="text-ink-muted">
            {t(
              `Góp ý về câu chữ của kiện ${String(parcelNo)}. Quản trị viên duyệt thì AI mới dùng. Muốn đổi thùng hay chuyển món thì bấm Cấu hình lại ở thanh nút dưới cùng.`,
              `About the wording for parcel ${String(parcelNo)}. Admins approve before the AI uses it. To change the box or move items, use Reconfigure in the bottom bar.`,
            )}
          </p>
          <Select
            label={t('Góp ý cho bước nào', 'Which step')}
            value={step}
            onChange={(next) => {
              setStep(next)
              setSimilar([])
            }}
            options={[
              { value: WHOLE, label: t('Cả kiện', 'The whole parcel') },
              ...Array.from({ length: stepCount }, (_, i) => ({ value: String(i + 1), label: `${t('Bước đặt món', 'Placement step')} ${String(i + 1)}` })),
            ]}
          />
          {stepNo > 0 && similar.length > 0 ? (
            <section aria-label={t('Góp ý đã có cho bước này', 'Existing feedback for this step')}>
              <p className="mb-2 font-medium text-ink">{t('Đã có người góp ý bước này. Giống ý bạn thì bấm +1:', 'Others already commented on this step. Same as yours? Press +1:')}</p>
              <ul className="space-y-2">
                {similar.map((item) => (
                  <li key={item.id} className="flex items-start gap-3 rounded-lg border border-line p-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="whitespace-pre-wrap text-ink">{item.comment}</p>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        {t(`${String(item.supportCount ?? 0)} người +1`, `${String(item.supportCount ?? 0)} +1`)}
                        {item.decision === 'approved' ? t(' · AI đang dùng', ' · used by the AI') : t(' · chờ duyệt', ' · awaiting approval')}
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="shrink-0 text-xs"
                      icon={<ThumbsUp aria-hidden />}
                      disabled={busy || item.supportedByMe === true}
                      onClick={() => void plusOne(item.id)}
                    >
                      {item.supportedByMe ? t('Đã +1', '+1 sent') : t('+1 Tôi cũng thấy vậy', '+1 Same here')}
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <fieldset>
            <legend className="mb-2 font-medium text-ink">{t('Vấn đề gặp phải', 'What went wrong')}</legend>
            <div className="flex flex-wrap gap-2">
              {STAFF_FEEDBACK_TOPICS.map((option) => (
                <Button
                  key={option.value}
                  variant={topic === option.value ? 'primary' : 'secondary'}
                  size="sm"
                  aria-pressed={topic === option.value}
                  className="text-xs"
                  onClick={() => setTopic(option.value)}
                >
                  {vi ? option.vi : option.en}
                </Button>
              ))}
            </div>
          </fieldset>
          <Textarea
            label={t('Nội dung góp ý', 'Your feedback')}
            hint={t(`Ít nhất ${String(MIN_LENGTH)} ký tự, tối đa 500.`, `${String(MIN_LENGTH)}–500 characters.`)}
            value={comment}
            maxLength={500}
            rows={4}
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
