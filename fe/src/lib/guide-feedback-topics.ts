import type { GuideFeedbackTopic } from '../api/packing-plan.api'

export const GUIDE_FEEDBACK_TOPICS: { value: GuideFeedbackTopic; vi: string; en: string }[] = [
  { value: 'wrong_step', vi: 'Sai bước / sai thứ tự', en: 'Wrong step or order' },
  { value: 'unclear', vi: 'Khó hiểu', en: 'Hard to follow' },
  { value: 'missing_step', vi: 'Thiếu bước', en: 'Missing step' },
  { value: 'too_long', vi: 'Quá dài dòng', en: 'Too wordy' },
  { value: 'box_choice', vi: 'Có thùng hợp hơn', en: 'A better box' },
  { value: 'other', vi: 'Khác', en: 'Other' },
  // AOFP-772 — đề xuất sửa bước đặt món: gửi qua hộp "Đề xuất sửa bước", không chọn ở nút Góp ý.
  { value: 'step_edit', vi: 'Đề xuất sửa bước đặt món', en: 'Placement step proposal' },
]

/** Chủ đề nhân viên chọn được ở nút Góp ý. AOFP-772: bỏ "Có thùng hợp hơn" — muốn đổi thùng thì Cấu hình lại. */
export const STAFF_FEEDBACK_TOPICS = GUIDE_FEEDBACK_TOPICS.filter((t) => t.value !== 'box_choice' && t.value !== 'step_edit')
