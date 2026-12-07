import { describe, expect, it } from 'vitest'
import { EMPTY_REASON } from '../../lib/reason-codes'
import { EMPTY_RECEIPT_EVIDENCE } from './receipt-evidence'
import {
  autoLinkSlip,
  buildReceiptInput,
  documentNoDiffers,
  isBackdated,
  receiptProblems,
  type ReceiptHeader,
  type ReceiptLine,
} from './receipt-form'

const header: ReceiptHeader = {
  receivedAt: '',
  backdateReason: EMPTY_REASON,
  lotCode: '',
  supplier: '',
  documentNo: '',
  documentNoReason: EMPTY_REASON,
  note: '',
  partialReason: EMPTY_REASON,
}
const line = (patch: Partial<ReceiptLine>): ReceiptLine => ({
  key: 'a1',
  assignmentId: 'a1',
  binLocationId: 'b1',
  binCode: 'KA-1',
  platform: 'lazada',
  shopId: 's',
  sellerSku: 'AO',
  onHand: 0,
  capacity: 20,
  quantity: 10,
  slipIndex: 0,
  reason: EMPTY_REASON,
  ...patch,
})
const scanned = {
  ...EMPTY_RECEIPT_EVIDENCE,
  photoUrls: ['u'],
  scan: { scanId: 'sc', model: '', supplier: null, documentDate: null, documentNo: 'PX-001', lines: [{ index: 0, text: 'Ao', code: null, quantity: 10, unit: null }] },
}
const staff = { isAdmin: false, vi: true }

describe('phiếu nhập nhiều dòng', () => {
  it('khớp phiếu thì lưu được ngay', () => {
    expect(receiptProblems(scanned, header, [line({})], staff)).toEqual([])
  })

  it('chia sang ô thứ hai không gắn dòng phiếu → bắt lý do khớp một phần', () => {
    const lines = [line({}), line({ key: 'new', assignmentId: null, binLocationId: 'b2', slipIndex: null, quantity: 5 })]
    expect(receiptProblems(scanned, header, lines, staff)).toEqual(['lý do khớp một phần'])
    const body = buildReceiptInput(scanned, { ...header, partialReason: { code: 'ai_missed_line', note: '' } }, lines, 'e1')
    expect(body.partial_reason_code).toBe('ai_missed_line')
    expect(body.lines[1]).toMatchObject({ bin_location_id: 'b2', assign_if_missing: true, confirm_other_bin: true })
    expect(body.lines[1]).not.toHaveProperty('assignment_id')
  })

  it('số lệch và số phiếu khác ảnh đều cần lý do', () => {
    expect(receiptProblems(scanned, { ...header, documentNo: 'PX-999' }, [line({ quantity: 8 })], staff)).toEqual([
      'lý do lệch (1 mục)',
      'lý do số phiếu khác ảnh',
    ])
    expect(documentNoDiffers('px 001', 'PX-001')).toBe(false)
  })

  it('nhân viên không được lùi quá 30 ngày, Admin được khi có lý do', () => {
    const old = { ...header, receivedAt: '2020-01-01T08:00' }
    expect(isBackdated(old.receivedAt)).toBe(true)
    expect(receiptProblems(scanned, old, [line({})], staff)).toEqual(['ngày nhập trong 30 ngày gần đây'])
    expect(
      receiptProblems(scanned, { ...old, backdateReason: { code: 'late_entry', note: '' } }, [line({})], { isAdmin: true, vi: true }),
    ).toEqual([])
  })

  it('một mã cất nhiều ô gắn chung một dòng phiếu và so theo tổng', () => {
    const scan = { ...scanned.scan, lines: [{ index: 0, text: 'Ao', code: 'AO', quantity: 45, unit: null }] }
    const ev = { ...scanned, scan }
    const three = autoLinkSlip(
      [20, 20, 5].map((quantity, i) => line({ key: `k${i}`, binLocationId: `b${i}`, quantity, slipIndex: null })),
      scan,
    )
    expect(three.map((l) => l.slipIndex)).toEqual([0, 0, 0])
    expect(receiptProblems(ev, header, three, staff)).toEqual([])
    expect(autoLinkSlip([line({ sellerSku: 'KHAC', slipIndex: null })], scan)[0]?.slipIndex).toBeNull()

    const short = three.map((l, i) => (i === 1 ? { ...l, quantity: 15 } : l))
    expect(receiptProblems(ev, header, short, staff)).toEqual(['lý do lệch (1 mục)'])
    const withReason = short.map((l, i) => (i === 0 ? { ...l, reason: { code: 'supplier_short', note: '' } } : l))
    expect(buildReceiptInput(ev, header, withReason, 'e3').lines.map((l) => l.mismatch_reason_code)).toEqual([
      'supplier_short',
      'supplier_short',
      'supplier_short',
    ])
  })

  it('đang đọc phiếu thì chưa lưu được', () => {
    expect(receiptProblems({ ...scanned, scan: null, pending: true }, header, [line({ slipIndex: null })], staff)).toEqual([
      'AI đọc xong phiếu',
    ])
  })

  it('AI đọc lỗi: lưu tay và gửi kèm mã lần đọc', () => {
    const failed = { ...EMPTY_RECEIPT_EVIDENCE, photoUrls: ['u'], ocrError: 'x', ocrAttemptId: 'att' }
    const body = buildReceiptInput(failed, header, [line({ slipIndex: null })], 'e2')
    expect(body.ocr_attempt_id).toBe('att')
    expect(body.ocr_scan_id).toBeUndefined()
  })
})
