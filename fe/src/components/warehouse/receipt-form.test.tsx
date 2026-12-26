import { describe, expect, it } from 'vitest'
import { ApiError } from '../../lib/api'
import { describeBinPlacementBlock } from '../../lib/bin-placement'
import { EMPTY_REASON } from '../../lib/reason-codes'
import { EMPTY_RECEIPT_EVIDENCE } from './receipt-evidence'
import {
  autoLinkSlip,
  buildReceiptInput,
  buildRejectLines,
  displaySku,
  documentNoDiffers,
  extraDocumentCount,
  isBackdated,
  lineSku,
  movedToReserve,
  ocrDateToLocal,
  pickOverflowNote,
  projectBinFill,
  primaryDocumentNo,
  nextDraftAfterClose,
  receiptDraftKey,
  receiptDraftLabel,
  receiptProblems,
  seedLinesFromScan,
  unmatchedWarehouseNotice,
  type ReceiptHeader,
  savedCostDiffers,
  withUnitCost,
  type ReceiptLine,
} from './receipt-form'

const header: ReceiptHeader = {
  receivedAt: '',
  backdateReason: EMPTY_REASON,
  lotCode: '',
  supplier: 'Xưởng may Bình Tân',
  documentNo: 'PX-001',
  documentNoReason: EMPTY_REASON,
  note: '',
  aiMisread: false,
  aiMisreadNote: '',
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
  unitCost: 90000,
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

describe('từ chối lô — dòng bằng chứng', () => {
  it('chỉ gửi label/quantity/ocr_line_index (BE chặn assignment_id, seller_sku)', () => {
    const out = buildRejectLines([line({ quantity: 499 }), line({ key: 'b', sellerSku: 'QUAN', slipIndex: null, quantity: 3 }), line({ key: 'c', quantity: 0 })])
    expect(out).toEqual([
      { label: 'AO', quantity: 499, ocr_line_index: 0 },
      { label: 'QUAN', quantity: 3, ocr_line_index: undefined },
    ])
  })
})

describe('phiếu nhập nhiều dòng', () => {
  it('khớp phiếu thì lưu được ngay', () => {
    expect(receiptProblems(scanned, header, [line({})], staff)).toEqual([])
  })

  it('chia sang ô thứ hai không gắn dòng phiếu → chặn lưu, chọn "AI đọc sai" thì nhận theo số đếm', () => {
    const lines = [line({}), line({ key: 'new', assignmentId: null, binLocationId: 'b2', slipIndex: null, quantity: 5 })]
    expect(receiptProblems(scanned, header, lines, staff)).toEqual(['số đếm khớp phiếu (1 dòng chưa khớp phiếu)'])
    const misread = { ...header, aiMisread: true, aiMisreadNote: 'phiếu mờ' }
    expect(receiptProblems(scanned, misread, lines, staff)).toEqual([])
    const body = buildReceiptInput(scanned, misread, lines, 'e1')
    expect(body.ai_misread).toBe(true)
    expect(body.ai_misread_note).toBe('phiếu mờ')
    expect(body.lines[1]).toMatchObject({ bin_location_id: 'b2', assign_if_missing: true, confirm_other_bin: true })
    expect(body.lines[1]).not.toHaveProperty('assignment_id')
    // Khớp phiếu thì không gửi cờ dù công tắc đang bật.
    expect(buildReceiptInput(scanned, misread, [line({})], 'e2').ai_misread).toBeUndefined()
  })

  it('số lệch chặn lưu; số phiếu khác ảnh vẫn cần lý do', () => {
    expect(receiptProblems(scanned, { ...header, documentNo: 'PX-999' }, [line({ quantity: 8 })], staff)).toEqual([
      'số đếm khớp phiếu (1 mục lệch số)',
      'lý do số phiếu khác ảnh',
    ])
    expect(documentNoDiffers('px 001', 'PX-001')).toBe(false)
  })

  it('ô tích giữ phần dư gửi keep_extra_in_bin', () => {
    const body = buildReceiptInput(scanned, header, [line({ keepExtra: true })], 'e5')
    expect(body.lines[0]?.keep_extra_in_bin).toBe(true)
    expect(buildReceiptInput(scanned, header, [line({})], 'e6').lines[0]?.keep_extra_in_bin).toBeUndefined()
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
    expect(receiptProblems(ev, header, short, staff)).toEqual(['số đếm khớp phiếu (1 mục lệch số)'])
  })

  it('đang đọc phiếu thì chưa lưu được', () => {
    expect(receiptProblems({ ...scanned, scan: null, pending: true }, header, [line({ slipIndex: null })], staff)).toEqual([
      'AI đọc xong phiếu',
    ])
  })

  it('AI đọc lỗi: lưu tay và gửi kèm mã lần đọc', () => {
    const failed = { ...EMPTY_RECEIPT_EVIDENCE, photoUrls: ['u'], ocrError: 'x', ocrAttemptId: 'att' }
    expect(receiptProblems(failed, header, [line({ slipIndex: null })], staff)).toEqual([])
    const body = buildReceiptInput(failed, header, [line({ slipIndex: null })], 'e2')
    expect(body.ocr_attempt_id).toBe('att')
    expect(body.ocr_scan_id).toBeUndefined()
  })

  it('ảnh không phải phiếu (không có mã lần đọc) thì chưa lưu được', () => {
    const notSlip = { ...EMPTY_RECEIPT_EVIDENCE, photoUrls: ['u'], ocrError: 'Ảnh không giống phiếu' }
    expect(receiptProblems(notSlip, header, [line({ slipIndex: null })], staff)).toEqual(['ảnh AI đọc được là phiếu (chụp lại)'])
  })

  it('chưa cấu hình AI thì chưa lưu được và nói rõ cần API key', () => {
    const noAi = { ...EMPTY_RECEIPT_EVIDENCE, photoUrls: ['u'], ocrError: 'x', ocrErrorCode: 'WH_RECEIPT_OCR_UNAVAILABLE' }
    expect(receiptProblems(noAi, header, [line({ slipIndex: null })], staff)).toEqual(['AI đọc phiếu (Admin chưa nhập API key)'])
  })

  it('thiếu nhà cung cấp hoặc số phiếu thì chưa lưu được', () => {
    expect(receiptProblems(scanned, { ...header, supplier: ' A ', documentNo: 'PX' }, [line({})], staff)).toEqual([
      'nhà cung cấp',
      'số phiếu nhà cung cấp',
    ])
  })

  it('mã đã nối SKU nội bộ gom chung mọi sàn, chưa nối thì tách theo sàn', () => {
    const lazada = { platform: 'lazada', shopId: 's1', sellerSku: 'DAM-L', masterSku: 'DAM-004-DEN-M' }
    const tiki = { platform: 'tiki', shopId: 's2', sellerSku: 'DAM-T', masterSku: 'DAM-004-DEN-M' }
    expect(lineSku(lazada)).toBe(lineSku(tiki))
    expect(displaySku(tiki)).toBe('DAM-004-DEN-M')
    expect(lineSku({ ...lazada, masterSku: null })).not.toBe(lineSku({ ...tiki, masterSku: null }))
    expect(displaySku({ ...lazada, masterSku: null })).toBe('DAM-L')
  })

  it('điền dòng nhập từ ảnh phiếu khi mã kho khớp mã in hoặc tên hàng', () => {
    const scan = {
      scanId: 'sc',
      model: '',
      supplier: 'Xưởng may Bình Tân',
      documentDate: '2026-12-01',
      documentNo: 'PX-9201',
      lines: [
        { index: 0, text: 'Áo thun trắng M', code: 'ATHUN-021-TRANG-M', quantity: 37, unit: 'cái' },
        { index: 1, text: 'QJEAN-007-DEN-32 Quần jean', code: null, quantity: 20, unit: 'cái' },
        { index: 2, text: 'Hàng lạ', code: 'KHONG-CO', quantity: 3, unit: 'cái' },
      ],
    }
    const bins = [
      {
        id: 'a1',
        platform: 'lazada',
        shopId: 's',
        sellerSku: 'ATHUN-021-TRANG-M',
        binLocationId: 'b1',
        binLabel: 'KA-1',
        quantityOnHand: 2,
        capacity: 20,
      },
      {
        id: 'a2',
        platform: 'lazada',
        shopId: 's',
        sellerSku: 'QJEAN-007-DEN-32',
        binLocationId: 'b2',
        binLabel: 'KA-2',
        quantityOnHand: 0,
        capacity: 40,
      },
    ]
    const priced = { ...scan, lines: scan.lines.map((l) => ({ ...l, unitPriceVnd: l.index === 0 ? 90_000 : null })) }
    expect(seedLinesFromScan(priced, bins).lines.map((l) => l.unitCost)).toEqual([90_000, undefined])
    const typed = seedLinesFromScan(priced, bins).lines.map((l) => ({ ...l, slipIndex: null, unitCost: undefined as number | undefined }))
    expect(autoLinkSlip(typed, priced)[0].unitCost).toBe(90_000)
    expect(autoLinkSlip([{ ...typed[0], unitCost: 85_000 }], priced)[0].unitCost).toBe(85_000)
    const seeded = seedLinesFromScan(scan, bins)
    expect(seeded.lines).toHaveLength(2)
    expect(seeded.lines[0]).toMatchObject({ sellerSku: 'ATHUN-021-TRANG-M', quantity: 37, slipIndex: 0, binCode: 'KA-1' })
    expect(seeded.lines[1]).toMatchObject({ sellerSku: 'QJEAN-007-DEN-32', quantity: 20, slipIndex: 1 })
    expect(seeded.unmatched.map((l) => l.code)).toEqual(['KHONG-CO'])
    expect(unmatchedWarehouseNotice(1, true)).toBe(
      '1 dòng không có mã SKU cũng không khớp tên sản phẩm trong kho.',
    )
    expect(unmatchedWarehouseNotice(0, true)).toBeNull()
    expect(ocrDateToLocal('2026-12-01', true)).toBe('2026-12-01T08:00')
    expect(ocrDateToLocal('01/12/2026', true)).toBe('2026-12-01T08:00')
    expect(ocrDateToLocal('2020-01-01', false)).toBe('')
  })

  it('không in mã SKU thì nhận diện từ tên hàng khi khớp đúng một mã đã gán ô', () => {
    const bin = (id: string, sellerSku: string) => ({
      id,
      platform: 'lazada',
      shopId: 's',
      sellerSku,
      binLocationId: `b-${id}`,
      binLabel: `KA-${id}`,
      quantityOnHand: 0,
      capacity: 40,
    })
    const scan = {
      scanId: 'sc',
      model: '',
      supplier: 'Xưởng may Bình Tân',
      documentDate: null,
      documentNo: 'PX-9202',
      lines: [
        { index: 0, text: 'Quần dài đen size L', code: null, quantity: 10, unit: 'cái' },
        { index: 1, text: 'Váy đen size S', code: null, quantity: 6, unit: 'cái' },
      ],
    }
    const seeded = seedLinesFromScan(scan, [
      bin('1', 'QUANDAI-006-TRANG-L'),
      bin('2', 'QUANDAI-006-DEN-L'),
      bin('3', 'SHORT-007-BE-L'),
      bin('4', 'VAY-005-DEN-S'),
      bin('5', 'DAM-004-DEN-S'),
    ])
    expect(seeded.unmatched).toEqual([])
    expect(seeded.lines).toMatchObject([
      { sellerSku: 'QUANDAI-006-DEN-L', quantity: 10, slipIndex: 0 },
      { sellerSku: 'VAY-005-DEN-S', quantity: 6, slipIndex: 1 },
    ])
  })

  it('váy không in mã khớp DAM nếu kho chỉ có đầm cùng màu size', () => {
    const scan = {
      scanId: 'sc',
      model: '',
      supplier: null,
      documentDate: null,
      documentNo: 'PX-9202',
      lines: [{ index: 0, text: 'Váy đen size S', code: null, quantity: 6, unit: null }],
    }
    const seeded = seedLinesFromScan(scan, [
      {
        id: 'd1',
        platform: 'lazada',
        shopId: 's',
        sellerSku: 'DAM-004-DEN-S',
        binLocationId: 'b1',
        binLabel: 'KA-1',
        quantityOnHand: 0,
        capacity: 20,
      },
    ])
    expect(seeded.lines).toMatchObject([{ sellerSku: 'DAM-004-DEN-S', quantity: 6, slipIndex: 0 }])
    expect(seeded.unmatched).toEqual([])
  })

  it('có mã SKU thì khớp dù phiếu không ghi tên', () => {
    const seeded = seedLinesFromScan(
      {
        scanId: 'sc',
        model: '',
        supplier: null,
        documentDate: null,
        documentNo: 'PX-1',
        lines: [{ index: 0, text: '', code: 'ATHUN-021-TRANG-M', quantity: 37, unit: null }],
      },
      [
        {
          id: 'a1',
          platform: 'lazada',
          shopId: 's',
          sellerSku: 'ATHUN-021-TRANG-M',
          binLocationId: 'b1',
          binLabel: 'KA-1',
          quantityOnHand: 0,
          capacity: 20,
        },
      ],
    )
    expect(seeded.lines).toMatchObject([{ sellerSku: 'ATHUN-021-TRANG-M', quantity: 37, slipIndex: 0 }])
    expect(seeded.unmatched).toEqual([])
  })

  it('kho có tên sản phẩm thì khớp dù phiếu không in mã SKU', () => {
    const seeded = seedLinesFromScan(
      {
        scanId: 'sc',
        model: '',
        supplier: null,
        documentDate: null,
        documentNo: 'PX-9202',
        lines: [{ index: 0, text: 'Quần dài đen size L', code: null, quantity: 10, unit: null }],
      },
      [
        {
          id: 'q1',
          platform: 'lazada',
          shopId: 's',
          sellerSku: 'SKU-NOI-BO-01',
          productName: 'Quần dài đen size L',
          binLocationId: 'b1',
          binLabel: 'KA-1',
          quantityOnHand: 0,
          capacity: 40,
        },
      ],
    )
    expect(seeded.lines).toMatchObject([{ sellerSku: 'SKU-NOI-BO-01', quantity: 10, slipIndex: 0 }])
    expect(seeded.unmatched).toEqual([])
  })

  it('mã in không có trong kho nhưng tên hàng khớp thì vẫn điền', () => {
    const seeded = seedLinesFromScan(
      {
        scanId: 'sc',
        model: '',
        supplier: null,
        documentDate: null,
        documentNo: 'PX-1',
        lines: [{ index: 0, text: 'Quần dài đen size L', code: 'KHONG-CO', quantity: 10, unit: null }],
      },
      [
        {
          id: '1',
          platform: 'lazada',
          shopId: 's',
          sellerSku: 'QUANDAI-006-DEN-L',
          binLocationId: 'b1',
          binLabel: 'KA-1',
          quantityOnHand: 0,
          capacity: 40,
        },
      ],
    )
    expect(seeded.lines).toMatchObject([{ sellerSku: 'QUANDAI-006-DEN-L', quantity: 10 }])
    expect(seeded.unmatched).toEqual([])
  })

  it('không có mã SKU cũng không khớp tên thì cảnh báo', () => {
    const bin = (id: string, sellerSku: string) => ({
      id,
      platform: 'lazada',
      shopId: 's',
      sellerSku,
      binLocationId: `b-${id}`,
      binLabel: `KA-${id}`,
      quantityOnHand: 0,
      capacity: 40,
    })
    const vague = seedLinesFromScan(
      {
        scanId: 'sc',
        model: '',
        supplier: null,
        documentDate: null,
        documentNo: 'PX-1',
        lines: [{ index: 0, text: 'Quần dài đen', code: null, quantity: 10, unit: null }],
      },
      [bin('1', 'QUANDAI-006-DEN-L'), bin('2', 'QUANDAI-006-DEN-M')],
    )
    expect(vague.lines).toEqual([])
    expect(vague.unmatched).toHaveLength(1)
    const blank = seedLinesFromScan(
      {
        scanId: 'sc',
        model: '',
        supplier: null,
        documentDate: null,
        documentNo: 'PX-1',
        lines: [{ index: 0, text: '', code: null, quantity: 10, unit: null }],
      },
      [bin('1', 'QUANDAI-006-DEN-L')],
    )
    expect(blank.lines).toEqual([])
    expect(blank.unmatched).toHaveLength(1)
    expect(unmatchedWarehouseNotice(1, true)).toContain('không có mã SKU cũng không khớp tên')
  })

  it('lỗi khu lưu trữ: nêu trần 500 và chỗ còn lại', () => {
    const message = describeBinPlacementBlock(
      new ApiError(409, ['limit'], 'WH_RESERVE_LIMIT', {
        binCode: 'LUU-TRU',
        remaining: 500,
        limit: 500,
        sku: 'QUANDAI-006-TRANG-M',
      }),
      true,
    )
    expect(message).toBe(
      'Khu dự trữ mỗi mã giữ tối đa 500, ô LUU-TRU chỉ còn chỗ cho 500. Giảm số nhập rồi lưu lại.',
    )
  })

  it('ô lấy hàng vượt sức chứa: nói số dư, không hứa lưu nếu vượt trần khu lưu trữ', () => {
    const over = line({ onHand: 15, capacity: 20, quantity: 600, inReserve: false })
    expect(pickOverflowNote(over, true)).toBe(
      'Ô còn chỗ 5. Dư 595 cái — khu lưu trữ tối đa 500/mã, giảm số đếm.',
    )
    expect(pickOverflowNote(line({ onHand: 10, capacity: 20, quantity: 50, inReserve: false }), true)).toBe(
      'Ô còn chỗ 10. Dư 40 cái sang khu lưu trữ khi lưu.',
    )
    expect(pickOverflowNote(line({ onHand: 0, capacity: 20, quantity: 10, inReserve: false }), true)).toBeNull()
  })

  it('tích giữ phần dư +30%: số trong ô và số sang khu lưu trữ đổi theo', () => {
    const base = { onHand: 10, capacity: 20, quantity: 20, inReserve: false }
    expect(projectBinFill(line(base))).toEqual({ limit: 20, inBin: 20, toReserve: 10 })
    expect(projectBinFill(line({ ...base, keepExtra: true }))).toEqual({ limit: 26, inBin: 26, toReserve: 4 })
    expect(pickOverflowNote(line({ ...base, keepExtra: true }), true)).toBe(
      'Ô giữ 26/20 (tối đa 26). Dư 4 cái sang khu lưu trữ khi lưu.',
    )
    expect(pickOverflowNote(line({ ...base, quantity: 15, keepExtra: true }), true)).toBe('Ô giữ 25/20 (tối đa 26).')
  })

  it('hàng cứng bỏ qua cờ giữ dư — số vẫn theo sức chứa gốc', () => {
    const hard = { onHand: 0, capacity: 10, quantity: 13, inReserve: false, keepExtra: true, hard: true }
    expect(projectBinFill(hard)).toEqual({ limit: 10, inBin: 10, toReserve: 3 })
    expect(pickOverflowNote(hard, true)).toBe('Ô còn chỗ 10. Dư 3 cái sang khu lưu trữ khi lưu.')
  })

  it('ảnh nhiều tờ thì lấy số phiếu đầu, các số còn lại không đưa vào ô', () => {
    expect(primaryDocumentNo('PX-9101, PX-9201, PX-9202')).toBe('PX-9101')
    expect(extraDocumentCount('PX-9101, PX-9201, PX-9202')).toBe(3)
    expect(primaryDocumentNo('PX-9201')).toBe('PX-9201')
    expect(extraDocumentCount('PX-9201')).toBe(1)
  })

  it('cùng NCC + cùng số phiếu thì gom một phiếu; hai NCC luôn tách, kể cả trùng số', () => {
    expect(receiptDraftKey('Xưởng may Bình Tân', 'PX-9201')).toBe(receiptDraftKey('Xuong may Binh Tan', 'px-9201'))
    expect(receiptDraftKey('Xưởng A', 'PX-9201')).not.toBe(receiptDraftKey('Xưởng B', 'PX-9201'))
    expect(receiptDraftKey('Xưởng A', 'PX-9201')).not.toBe(receiptDraftKey('Xưởng A', 'PX-3308'))
    expect(receiptDraftKey('', 'PX-9201', 'https://a.jpg')).not.toBe(receiptDraftKey('', 'PX-9201', 'https://b.jpg'))
    expect(receiptDraftKey('', '', 'https://a.jpg')).toBe('photo:https://a.jpg')
  })

  it('tắt một phiếu thì chuyển sang phiếu còn lại, không mất hàng đợi', () => {
    const a = { id: 'a' }
    const b = { id: 'b' }
    const c = { id: 'c' }
    expect(nextDraftAfterClose([a, b, c], 'b', 'b')?.activeId).toBe('c')
    expect(nextDraftAfterClose([a, b, c], 'a', 'a')?.activeId).toBe('b')
    expect(nextDraftAfterClose([a, b, c], 'c', 'c')?.activeId).toBe('b')
    expect(nextDraftAfterClose([a, b, c], 'b', 'a')?.activeId).toBe('a')
    expect(nextDraftAfterClose([a, b], 'a', 'a')?.drafts.map((d) => d.id)).toEqual(['b'])
    expect(nextDraftAfterClose([a], 'a', 'a')).toBeNull()
  })

  it('nhãn tab ghi nhà cung cấp trước số phiếu', () => {
    expect(
      receiptDraftLabel(
        {
          header: { supplier: 'Xưởng may Bình Tân', documentNo: 'PX-01' },
          evidence: EMPTY_RECEIPT_EVIDENCE,
        },
        true,
      ),
    ).toBe('Xưởng may Bình Tân · PX-01')
  })

  it('ảnh đã dùng cho phiếu khác thì chưa lưu được', () => {
    expect(
      receiptProblems(
        { ...EMPTY_RECEIPT_EVIDENCE, photoUrls: ['https://a.jpg'], ocrError: 'trùng', ocrErrorCode: 'WH_RECEIPT_PHOTO_REUSED' },
        header,
        [line({})],
        staff,
      ),
    ).toContain('ảnh phiếu chưa dùng cho lần nhập khác')
  })

  it('đếm phần BE chuyển sang ô dự trữ', () => {
    const lines = [line({ binLocationId: 'pick', quantity: 100 })]
    expect(movedToReserve(lines, [{ binLocationId: 'pick', quantity: 15 }, { binLocationId: 'reserve', quantity: 85 }])).toBe(85)
    expect(movedToReserve(lines, [{ binLocationId: 'pick', quantity: 100 }])).toBe(0)
  })

  it('dùng SKU backend đã dò: đúng ô nó báo, và đánh dấu khi khớp theo tên', () => {
    const scan = {
      scanId: 'sc',
      model: '',
      supplier: null,
      documentDate: null,
      documentNo: 'PX-1',
      lines: [
        {
          index: 0,
          text: 'Váy đen S',
          code: null,
          quantity: 5,
          unit: null,
          match: {
            masterSku: 'DAM-004-DEN-S',
            sellerSku: null,
            platform: null,
            shopId: null,
            name: 'Váy đen S',
            matchedBy: 'name' as const,
            score: 0.8,
            bins: [{ assignmentId: 'a2', binLocationId: 'b2', binCode: 'KA-2', quantityOnHand: 3 }],
          },
        },
      ],
    }
    const row = (id: string, bin: string) => ({
      id,
      platform: 'lazada',
      shopId: 's',
      sellerSku: 'VAY-S',
      masterSku: 'DAM-004-DEN-S',
      binLocationId: `b${id.slice(1)}`,
      binLabel: bin,
      quantityOnHand: 3,
      capacity: 20,
    })
    const seeded = seedLinesFromScan(scan, [row('a1', 'KA-1'), row('a2', 'KA-2')])
    expect(seeded.unmatched).toHaveLength(0)
    expect(seeded.lines[0]).toMatchObject({ assignmentId: 'a2', binCode: 'KA-2', matchedBy: 'name', quantity: 5 })
  })
})

describe('giá nhập theo dòng', () => {
  it('thiếu giá, giá 0 hoặc quá trần thì chưa lưu được', () => {
    for (const unitCost of [undefined, 0, 50_000_001]) {
      expect(receiptProblems(scanned, header, [line({ unitCost })], staff)).toEqual(['giá nhập của mọi mã'])
    }
  })

  it('gửi unit_cost_vnd cho từng dòng', () => {
    expect(buildReceiptInput(scanned, header, [line({ unitCost: 85000 })], 'e').lines[0]?.unit_cost_vnd).toBe(85000)
  })

  it('một mã nằm nhiều ô dùng chung một giá, mã khác giữ nguyên', () => {
    const lines = [line({}), line({ key: 'b', binLocationId: 'b2' }), line({ key: 'c', sellerSku: 'QUAN' })]
    expect(withUnitCost(lines, lineSku(lines[0]!), 70000).map((l) => l.unitCost)).toEqual([70000, 70000, 90000])
  })

  it('nhận ra phiếu đã lưu với giá cũ; không được xem giá thì bỏ qua', () => {
    const saved = { platform: 'lazada', shopId: 's', sellerSku: 'AO', masterSku: null }
    expect(savedCostDiffers([line({})], [{ ...saved, unitCostVnd: 80000 }])).toBe(true)
    expect(savedCostDiffers([line({})], [{ ...saved, unitCostVnd: 90000 }])).toBe(false)
    expect(savedCostDiffers([line({})], [saved])).toBe(false)
  })
})
