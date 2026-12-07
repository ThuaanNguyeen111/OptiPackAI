import { describe, expect, it } from 'vitest'
import { EMPTY_RECEIPT_EVIDENCE, receiptEvidencePayload, receiptEvidenceProblem } from '../components/warehouse/receipt-evidence'
import { isMeaningfulNote, isReasonComplete } from './reason-codes'

const scanned = {
  ...EMPTY_RECEIPT_EVIDENCE,
  photoUrls: ['https://example.test/slip.jpg'],
  scan: { scanId: 's1', lines: [{ index: 0, quantity: 10 }] } as never,
  ocrLineIndex: 0,
}

describe('lý do chọn từ danh sách', () => {
  it('ghi chú "Khác" phải có nghĩa như BE', () => {
    expect(isMeaningfulNote('Thùng bị ướt 5 cái')).toBe(true)
    expect(isMeaningfulNote('aaaaaaaaaa')).toBe(false)
    expect(isReasonComplete({ code: 'other', note: '.' })).toBe(false)
    expect(isReasonComplete({ code: 'supplier_short', note: '' })).toBe(true)
  })

  it('lệch phiếu: chưa chọn lý do thì chặn, chọn rồi gửi mã', () => {
    expect(receiptEvidenceProblem(scanned, 8, true)).toContain('chọn lý do lệch')
    const ready = { ...scanned, mismatchReason: { code: 'supplier_short', note: '' } }
    expect(receiptEvidenceProblem(ready, 8, true)).toBeNull()
    expect(receiptEvidencePayload(ready)).toMatchObject({ mismatch_reason_code: 'supplier_short' })
    expect(receiptEvidencePayload(ready)).not.toHaveProperty('mismatch_reason')
  })
})
