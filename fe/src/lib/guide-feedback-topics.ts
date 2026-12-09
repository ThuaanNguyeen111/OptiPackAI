import type { GuideFeedbackTopic } from '../api/packing-plan.api'

export const GUIDE_FEEDBACK_TOPICS: { value: GuideFeedbackTopic; vi: string; en: string }[] = [
  { value: 'wrong_step', vi: 'Sai bước / sai thứ tự', en: 'Wrong step or order' },
  { value: 'unclear', vi: 'Khó hiểu', en: 'Hard to follow' },
  { value: 'missing_step', vi: 'Thiếu bước', en: 'Missing step' },
  { value: 'too_long', vi: 'Quá dài dòng', en: 'Too wordy' },
  { value: 'box_choice', vi: 'Có thùng hợp hơn', en: 'A better box' },
  { value: 'other', vi: 'Khác', en: 'Other' },
]
