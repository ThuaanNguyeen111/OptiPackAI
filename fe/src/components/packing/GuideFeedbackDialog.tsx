import { useState, type ReactNode } from 'react'
import { MessageSquarePlus } from 'lucide-react'
import { sendGuideFeedback, type GuideFeedbackTopic } from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import { GUIDE_FEEDBACK_TOPICS } from '../../lib/guide-feedback-topics'
import type { BoxComparisonRow } from '../../types/packing-plan'
import { Button } from '../ui/Button'
import { Textarea } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { Select } from '../ui/Select'
import { useToast } from '../ui/toast-context'


const MIN_LENGTH = 5

/**
 * Nút "Góp ý cho AI" của cả kiện: chọn vấn đề + ghi nội dung. Admin duyệt ở Cài đặt đóng gói & AI;
 * chỉ góp ý đã duyệt mới được AI dùng (AOFP-490). "Có thùng hợp hơn" gửi được cả khi kiện chưa có hướng dẫn.
 */
export function GuideFeedbackButton({
  groupId,
  parcelNo,
  vi,
  hasGuide = true,
  boxRows = [],
}: {
  groupId: string
  parcelNo: number
  vi: boolean
  hasGuide?: boolean
  /** Bảng so sánh thùng của kiện — lấy danh sách thùng xếp vừa để đề xuất. */
  boxRows?: BoxComparisonRow[]
}): ReactNode {
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [topic, setTopic] = useState<GuideFeedbackTopic>(hasGuide ? 'unclear' : 'box_choice')
  const [comment, setComment] = useState('')
  const [boxCode, setBoxCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const topics = hasGuide ? GUIDE_FEEDBACK_TOPICS : GUIDE_FEEDBACK_TOPICS.filter((t) => t.value === 'box_choice')
  const boxOptions = boxRows
    .filter((r) => r.kind === 'box' && r.eligible && !r.isChosen)
    .map((r) => ({ value: r.boxCode, label: `${r.boxCode} · ${r.boxName}`, hint: r.rank ? `#${String(r.rank)}` : undefined }))
  const pickingBox = topic === 'box_choice'
  const tooShort = comment.trim().length < MIN_LENGTH
  const missingBox = pickingBox && boxCode === ''

  function close(): void {
    if (busy) return
    setOpen(false)
    setError(null)
  }

  async function submit(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      await sendGuideFeedback(groupId, parcelNo, { topic, comment, suggestedBoxCode: boxCode })
      toast({ message: vi ? 'Đã gửi góp ý cho quản trị viên.' : 'Feedback sent to the admin.', tone: 'success' })
      setComment('')
      setBoxCode('')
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
            <Button onClick={() => void submit()} disabled={tooShort || missingBox || busy} loading={busy}>
              {vi ? 'Gửi góp ý' : 'Send feedback'}
            </Button>
          </>
        }
      >
        <div className="space-y-4 text-sm">
          <p className="text-ink-muted">
            {vi
              ? `Góp ý cho kiện ${String(parcelNo)}. Quản trị viên duyệt ở trang Cài đặt đóng gói & AI — góp ý được duyệt mới giúp AI viết hướng dẫn và chọn thùng tốt hơn.`
              : `About parcel ${String(parcelNo)}. Admins approve it in Packing & AI settings; only approved feedback teaches the AI.`}
          </p>
          <fieldset>
            <legend className="mb-2 font-medium text-ink">{vi ? 'Vấn đề gặp phải' : 'What went wrong'}</legend>
            <div className="flex flex-wrap gap-2">
              {topics.map((option) => (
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
          {pickingBox ? (
            <Select
              label={vi ? 'Thùng bạn thấy hợp hơn' : 'Better box'}
              hint={
                boxOptions.length === 0
                  ? vi
                    ? 'Kế hoạch này chưa có bảng so sánh thùng — tính lại kế hoạch rồi góp ý.'
                    : 'No box comparison for this plan yet — recompute first.'
                  : vi
                    ? 'Chỉ liệt kê thùng xếp vừa hàng của kiện. Được duyệt thì lần sau kiện cùng loại hàng sẽ thử thùng này trước.'
                    : 'Only boxes that fit. Once approved, parcels with the same kinds of items try this box first.'
              }
              value={boxCode}
              onChange={setBoxCode}
              options={boxOptions}
              disabled={boxOptions.length === 0}
              placeholder={vi ? 'Chọn thùng…' : 'Pick a box…'}
            />
          ) : null}
          <Textarea
            label={vi ? 'Nội dung góp ý' : 'Your feedback'}
            hint={vi ? `Ít nhất ${String(MIN_LENGTH)} ký tự, tối đa 500.` : `${String(MIN_LENGTH)}–500 characters.`}
            value={comment}
            maxLength={500}
            rows={4}
            autoFocus
            placeholder={
              vi
                ? pickingBox
                  ? 'Ví dụ: áo + quần gập tư vừa khít CTN-002, không cần CTN-003.'
                  : 'Ví dụ: bước 3 bảo gập áo trước khi cho vào túi, nhưng thực tế phải bỏ giấy lót trước.'
                : undefined
            }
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
