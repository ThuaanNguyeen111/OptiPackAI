import { checkAgainstScan, mergeSlipPages, parseOcrResult, parseUnitPrice, type ParsedOcrResult } from './receipt-ocr.util';

describe('receipt-ocr.util', () => {
  it.each([
    ['90.000', 90_000], ['90,000 đ', 90_000], ['1.250.000 VNĐ', 1_250_000], ['90.000,00', 90_000], ['90,000.50', 90_000], ['90k', 90_000], [90_000, 90_000],
    ['', null], ['90', null], [90, null], ['liên hệ', null], ['-90.000', null], ['90.000 x 5', null], ['99.000.000', null], [null, null],
  ])('parseUnitPrice: %p → %p', (raw, want) => {
    expect(parseUnitPrice(raw)).toBe(want);
  });

  it('parseOcrResult: có đơn giá thì giữ, phiếu không in giá thì dòng vẫn nhận', () => {
    const parsed = parseOcrResult({ lines: [{ text: 'A', code: '', quantity: 1, unit_price: '90.000' }, { text: 'B', code: '', quantity: 2, unit_price: '' }] });
    expect(parsed?.lines.map((l) => l.unit_price_vnd)).toEqual([90_000, undefined]);
  });

  it('parseOcrResult: giữ dòng hợp lệ, đổi "1.000" thành 1000, bỏ dòng thiếu tên / số âm / số lẻ; "" → null', () => {
    const parsed = parseOcrResult({
      supplier: ' Xưởng A ',
      document_date: '',
      lines: [
        { text: 'Áo thun đỏ M', code: 'AT-001-RED-M', quantity: 50, unit: 'cái' },
        { text: 'Thùng M', code: '', quantity: '1.000', unit: '' },
        { text: '', code: 'X', quantity: 3, unit: '' },
        { text: 'Âm', code: '', quantity: -1, unit: '' },
        { text: 'Lẻ', code: '', quantity: 1.5, unit: '' },
        'rác',
      ],
    });
    expect(parsed).toEqual({
      supplier: 'Xưởng A',
      document_date: null,
      document_no: null,
      lot_code: null,
      lines: [
        { text: 'Áo thun đỏ M', code: 'AT-001-RED-M', quantity: 50, unit: 'cái' },
        { text: 'Thùng M', code: null, quantity: 1000, unit: null },
      ],
      is_delivery_slip: null, // 09/12/2026 — AI không trả trường phân loại
    });
    expect(parseOcrResult({ supplier: 'x' })).toBeNull();
    expect(parseOcrResult(null)).toBeNull();
  });

  const lines = [
    { text: 'Áo thun đỏ M', code: 'AT-001-RED-M', quantity: 50, unit: 'cái' },
    { text: 'Quần', code: null, quantity: 10, unit: null },
  ];

  it('khớp → matched; lệch có lý do → mismatch; không gắn dòng nào → not_checked', () => {
    expect(checkAgainstScan(lines, [{ lineIndex: 0, label: 'A', quantity: 50, ocrLineIndex: 0 }])).toMatchObject({ ok: true, status: 'matched' });
    const r = checkAgainstScan(lines, [
      { lineIndex: 0, label: 'A', quantity: 48, ocrLineIndex: 0, mismatchReason: ' NCC giao thiếu ' },
      { lineIndex: 1, label: 'B', quantity: 10, ocrLineIndex: 1, mismatchReason: 'không lệch nên bỏ' },
    ]);
    expect(r).toEqual({
      ok: true,
      status: 'mismatch',
      checks: [
        { line_index: 0, line_indexes: [0], label: 'A', ocr_line_index: 0, ocr_text: 'Áo thun đỏ M', ocr_quantity: 50, quantity: 48, mismatch_reason: 'NCC giao thiếu', code_mismatch: true },
        { line_index: 1, line_indexes: [1], label: 'B', ocr_line_index: 1, ocr_text: 'Quần', ocr_quantity: 10, quantity: 10, mismatch_reason: null, code_mismatch: false },
      ],
      extraOcrLines: [],
      unlinkedLines: [],
    });
    expect(checkAgainstScan(lines, [{ lineIndex: 0, label: 'A', quantity: 3 }])).toEqual({ ok: true, checks: [], status: 'not_checked', extraOcrLines: [], unlinkedLines: [] });
    expect(checkAgainstScan(null, [{ lineIndex: 0, label: 'A', quantity: 3 }])).toMatchObject({ ok: true, status: 'not_checked' });
  });

  // AOFP-328 — phiếu nhập kho: dòng phiếu thừa / dòng nhập không gắn → partial, bắt lý do; mã khác SKU → cờ cảnh báo.
  it('fullCoverage: khớp một phần → bắt lý do, có lý do → partial; mã phiếu so không phân biệt ký tự ngăn cách', () => {
    const one = [{ lineIndex: 0, label: 'at-001 red m', quantity: 50, ocrLineIndex: 0 }];
    expect(checkAgainstScan(lines, one, { fullCoverage: true })).toEqual({
      ok: false,
      problem: { kind: 'partial_reason_required', extraOcrLines: [1], unlinkedLines: [] },
    });
    const r = checkAgainstScan(lines, [...one, { lineIndex: 1, label: 'X', quantity: 2 }], { fullCoverage: true, partialReason: 'Quần giao sau' });
    expect(r).toMatchObject({ ok: true, status: 'partial', extraOcrLines: [1], unlinkedLines: [1], checks: [{ code_mismatch: false }] });
    expect(checkAgainstScan(lines, one)).toMatchObject({ ok: true, status: 'matched' }); // vật tư: không bật fullCoverage
  });

  // 07/12/2026 — 1 dòng phiếu chia ra nhiều ô: các dòng CÙNG mã gắn chung 1 dòng phiếu, so theo TỔNG.
  it('1 dòng phiếu 50 cất 3 ô 20/20/10 → khớp; 20/20/5 = 45 → bắt 1 lý do cho cả nhóm, ghi ở dòng nào cũng được', () => {
    const split = (q3: number, reason?: string): Parameters<typeof checkAgainstScan>[1] => [
      { lineIndex: 0, label: 'A', quantity: 20, ocrLineIndex: 0 },
      { lineIndex: 1, label: 'A', quantity: 20, ocrLineIndex: 0 },
      { lineIndex: 2, label: 'a', quantity: q3, ocrLineIndex: 0, mismatchReason: reason },
    ];
    expect(checkAgainstScan(lines, split(10), { fullCoverage: true, partialReason: 'x' })).toMatchObject({
      ok: true, status: 'partial', unlinkedLines: [], checks: [{ line_index: 0, line_indexes: [0, 1, 2], quantity: 50, ocr_quantity: 50, mismatch_reason: null }],
    });
    expect(checkAgainstScan(lines, split(10))).toMatchObject({ ok: true, status: 'matched' });
    expect(checkAgainstScan(lines, split(5))).toEqual({
      ok: false, problem: { kind: 'reason_required', lineIndex: 0, label: 'A', ocrQuantity: 50, quantity: 45 },
    });
    expect(checkAgainstScan(lines, split(5, 'NCC giao thiếu'))).toMatchObject({
      ok: true, status: 'mismatch', checks: [{ quantity: 45, mismatch_reason: 'NCC giao thiếu' }],
    });
  });

  it('lệch không lý do / dòng phiếu ngoài phạm vi / 2 dòng KHÁC MÃ cùng 1 dòng phiếu / thiếu scan → lỗi', () => {
    expect(checkAgainstScan(lines, [{ lineIndex: 2, label: 'A', quantity: 48, ocrLineIndex: 0, mismatchReason: '  ' }])).toEqual({
      ok: false,
      problem: { kind: 'reason_required', lineIndex: 2, label: 'A', ocrQuantity: 50, quantity: 48 },
    });
    expect(checkAgainstScan(lines, [{ lineIndex: 0, label: 'A', quantity: 1, ocrLineIndex: 5 }])).toMatchObject({ ok: false, problem: { kind: 'out_of_range' } });
    expect(
      checkAgainstScan(lines, [
        { lineIndex: 0, label: 'A', quantity: 50, ocrLineIndex: 0 },
        { lineIndex: 1, label: 'B', quantity: 50, ocrLineIndex: 0 },
      ]),
    ).toMatchObject({ ok: false, problem: { kind: 'duplicate', lineIndex: 1 } });
    expect(checkAgainstScan(null, [{ lineIndex: 0, label: 'A', quantity: 1, ocrLineIndex: 0 }])).toMatchObject({ ok: false, problem: { kind: 'no_scan' } });
  });
});

// 11/12/2026 — phiếu nhập kho: số đếm phải khớp phiếu; "AI đọc sai" bỏ luật.
describe('checkAgainstScan — strictCount / aiMisread', () => {
  const scan = [
    { text: 'Áo', code: 'A', quantity: 30, unit: null },
    { text: 'Quần', code: 'B', quantity: 10, unit: null },
  ];
  const both = (a: number, b: number) => [
    { lineIndex: 0, label: 'A', quantity: a, ocrLineIndex: 0, mismatchReason: 'NCC giao thiếu' },
    { lineIndex: 1, label: 'B', quantity: b, ocrLineIndex: 1 },
  ];
  it('lệch số (thiếu hoặc dư) → count_mismatch dù có lý do', () => {
    expect(checkAgainstScan(scan, both(28, 10), { fullCoverage: true, strictCount: true })).toMatchObject({ ok: false, problem: { kind: 'count_mismatch', lineIndex: 0, ocrQuantity: 30, quantity: 28 } });
    expect(checkAgainstScan(scan, both(30, 12), { fullCoverage: true, strictCount: true })).toMatchObject({ ok: false, problem: { kind: 'count_mismatch', lineIndex: 1 } });
  });
  it('thiếu dòng / dòng ngoài phiếu → count_mismatch_lines dù có lý do khớp một phần', () => {
    const one = [{ lineIndex: 0, label: 'A', quantity: 30, ocrLineIndex: 0 }];
    expect(checkAgainstScan(scan, one, { fullCoverage: true, strictCount: true, partialReason: 'x' })).toMatchObject({ ok: false, problem: { kind: 'count_mismatch_lines', extraOcrLines: [1] } });
  });
  it('khớp đủ → matched', () => {
    expect(checkAgainstScan(scan, both(30, 10), { fullCoverage: true, strictCount: true })).toMatchObject({ ok: true, status: 'matched' });
  });
  it('aiMisread → cho qua, ghi lý do "AI đọc sai"', () => {
    const r = checkAgainstScan(scan, both(28, 10), { fullCoverage: true, strictCount: true, aiMisread: true });
    expect(r).toMatchObject({ ok: true, status: 'mismatch', checks: [{ mismatch_reason: 'AI đọc sai — nhận theo số đếm' }, { mismatch_reason: null }] });
  });
});

// 11/12/2026 — AI đọc riêng từng ảnh rồi ghép.
describe('mergeSlipPages', () => {
  const page = (p: Partial<ParsedOcrResult>): ParsedOcrResult => ({ supplier: null, document_date: null, document_no: null, lot_code: null, lines: [], is_delivery_slip: true, ...p });
  const line = (text: string) => ({ text, code: null, quantity: 1, unit: null });
  it('ảnh 2 không có đầu phiếu = trang tiếp theo → ghép dòng, lấy đầu phiếu của ảnh 1', () => {
    const r = mergeSlipPages([page({ supplier: 'Xưởng A', document_no: 'PX-01', document_date: '2026-12-01', lines: [line('Áo')] }), page({ lines: [line('Quần')] })]);
    expect(r).toMatchObject({ ok: true, merged: { supplier: 'Xưởng A', document_no: 'PX-01', lines: [{ text: 'Áo' }, { text: 'Quần' }] } });
  });
  it('cùng phiếu, cách viết khác ("px 01" = "PX-01") → không coi là khác', () => {
    expect(mergeSlipPages([page({ document_no: 'PX-01' }), page({ document_no: 'px 01' })])).toMatchObject({ ok: true });
  });
  it('khác NCC / số phiếu / ngày / mã lô → conflict', () => {
    const r = mergeSlipPages([
      page({ supplier: 'Xưởng A', document_no: 'PX-01', document_date: '2026-12-01' }),
      page({ supplier: 'Xưởng B', document_no: 'PX-77', document_date: '2026-12-01', lot_code: 'LO-1' }),
      page({ document_date: '2026-12-03', lot_code: 'LO-2' }),
    ]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.conflict.map((c) => c.field)).toEqual(['supplier', 'document_no', 'document_date', 'lot_code']);
  });
  it('1 ảnh không phải phiếu → is_delivery_slip false', () => {
    expect(mergeSlipPages([page({}), page({ is_delivery_slip: false })])).toMatchObject({ ok: true, merged: { is_delivery_slip: false } });
  });
});
