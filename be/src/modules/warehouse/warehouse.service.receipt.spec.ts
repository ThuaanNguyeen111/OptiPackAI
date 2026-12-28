import { Types } from 'mongoose';
import { WarehouseService, earliestReceivedAt } from './warehouse.service';
import { WAREHOUSE_ERROR_CODES } from './warehouse.errors';
import { ReceiptOcrService } from '../receipt-ocr/receipt-ocr.service';
import { RECEIPT_OCR_ERROR_CODES } from '../receipt-ocr/receipt-ocr.errors';
import { UserRole } from '../../common/enums/user-role.enum';
import { NotificationType } from '../notifications/enums/notification-type.enum';

//!=============================================
// 15/10/2026 — phiếu nhập theo lô (nhiều SKU, cùng mã lô + ngày nhập).
//!=============================================
describe('WarehouseService — phiếu nhập theo lô', () => {
  const warehouseId = new Types.ObjectId();
  const binId = new Types.ObjectId();
  const binId2 = new Types.ObjectId(); // AOFP-368 — 1 ô 1 mã: QUAN-2 nằm ô riêng
  const actor = new Types.ObjectId().toString();
  // 11/11/2026 — phiếu nhập NCC bắt buộc ảnh phiếu.
  const photo = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/receipts/pn.jpg';
  const document_photo_urls = [photo];

  function makeAssignment(sku: string, qty: number, bin = binId): Record<string, unknown> {
    return {
      _id: new Types.ObjectId(),
      warehouse_id: warehouseId,
      bin_location_id: bin,
      platform: 'lazada',
      shop_id: 'shop-1',
      seller_sku: sku,
      master_sku: null,
      quantity_on_hand: qty,
    };
  }

  let rows: Record<string, unknown>[];
  let assignmentModel: { aggregate: jest.Mock; findOne: jest.Mock; findOneAndUpdate: jest.Mock; find: jest.Mock };
  let movementModel: { create: jest.Mock; countDocuments: jest.Mock };
  let lotModel: { create: jest.Mock; aggregate: jest.Mock; findOne: jest.Mock };
  let receiptModel: { create: jest.Mock; findOne: jest.Mock; find: jest.Mock };
  let lastCosts: { sku: string; vnd: number }[]; // giá lần nhập trước của từng mã
  let binModel: { find: jest.Mock };
  let service: WarehouseService;
  let notify: jest.Mock;
  let ocrRequired: jest.Mock; // 10.4 — công tắc bắt buộc thử đọc AI
  let attempts: { _id: Types.ObjectId; photo_urls: string[]; created_by: string; created_at: Date }[];
  // 09/12/2026 — phiếu nhập lô LUÔN bắt đọc AI. Các test không nói về đọc AI: tự gắn 1 lần thử thất bại hợp lệ
  // (giống nhân viên bấm "Đọc phiếu" bị lỗi rồi nhập tay). Nhóm 10.4 b tắt cái này để kiểm luật thật.
  let autoAttempt: boolean;
  let receiptOcr: ReceiptOcrService;
  // Phiếu NCC AI đọc: dòng 0 "Áo thun AO-1" 30 cái, dòng 1 "Quần QUAN-2" 10 cái.
  const scanId = new Types.ObjectId();
  const scan = {
    _id: scanId,
    photo_urls: [photo],
    ai_model: 'groq/vision',
    supplier: 'Xưởng A',
    document_date: '2026-10-10',
    created_at: new Date('2026-10-10T01:00:00Z'),
    lines: [
      { text: 'Áo thun', code: 'AO-1', quantity: 30, unit: 'cái' },
      { text: 'Quần', code: 'QUAN-2', quantity: 10, unit: 'cái' },
    ],
  };

  beforeEach(() => {
    notify = jest.fn().mockResolvedValue({});
    ocrRequired = jest.fn().mockResolvedValue(false);
    attempts = [];
    receiptOcr = new ReceiptOcrService(
      { getProvider: jest.fn(), isReceiptOcrRequired: ocrRequired } as never,
      { findById: jest.fn((id: Types.ObjectId) => ({ lean: () => Promise.resolve(String(id) === String(scanId) ? scan : null) })) } as never,
      { notify } as never,
      undefined,
      undefined,
      { findById: jest.fn((id: string) => ({ lean: () => Promise.resolve(attempts.find((x) => String(x._id) === id) ?? null) })) } as never, // 10.4
    );
    rows = [makeAssignment('AO-1', 0), makeAssignment('QUAN-2', 4, binId2)];
    assignmentModel = {
      aggregate: jest.fn().mockResolvedValue([]), // 10.15 — ô có sức chứa: đếm hàng đang trong ô (trống)
      findOne: jest.fn((f: { _id: Types.ObjectId }) => Promise.resolve(rows.find((r) => String(r._id) === String(f._id)) ?? null)),
      findOneAndUpdate: jest.fn((f: { _id: Types.ObjectId }, u: { $inc: { quantity_on_hand: number } }) => {
        const row = rows.find((r) => String(r._id) === String(f._id));
        if (!row) return Promise.resolve(null);
        row.quantity_on_hand = (row.quantity_on_hand as number) + u.$inc.quantity_on_hand;
        return Promise.resolve({ ...row });
      }),
      // AOFP-368 — dòng tồn > 0 trong 1 ô (kiểm "1 ô 1 mã").
      find: jest.fn((f: { bin_location_id: Types.ObjectId }) => {
        const inBin = rows.filter((r) => String(r.bin_location_id) === String(f.bin_location_id) && (r.quantity_on_hand as number) > 0);
        return { select: () => ({ session: () => ({ lean: () => Promise.resolve(inBin) }) }) };
      }),
    };
    movementModel = { create: jest.fn().mockResolvedValue([{}]), countDocuments: jest.fn().mockResolvedValue(0) };
    lastCosts = [];
    const aggregateResult = Object.assign(Promise.resolve([{ total: 4 }]), { session: () => Promise.resolve([{ total: 4 }]) });
    // Hai truy vấn gộp: tìm giá lần trước (có $sort) và cộng số còn trong lô.
    const lastCostRows = (): unknown => Promise.resolve(lastCosts.map((c) => ({ _id: { master_sku: null, platform: 'lazada', shop_id: 'shop-1', seller_sku: c.sku }, vnd: c.vnd })));
    lotModel = {
      create: jest.fn((docs: Record<string, unknown>[]) => Promise.resolve(docs.map((d) => ({ _id: new Types.ObjectId(), ...d })))),
      aggregate: jest.fn((pipeline: object[]) => (pipeline.some((s) => '$sort' in s) ? lastCostRows() : aggregateResult)),
      // giá lô mới nhất cùng mã, cho lô tồn đầu kỳ (mặc định chưa có lô nào có giá)
      findOne: jest.fn(() => ({ sort: () => ({ session: () => ({ lean: () => Promise.resolve(null) }) }) })),
    };
    receiptModel = {
      create: jest.fn((docs: Record<string, unknown>[]) => Promise.resolve(docs)),
      // 11/12/2026 — tìm phiếu "Từ chối nhận" cùng mã lô (mặc định không có).
      findOne: jest.fn(() => ({ sort: () => ({ select: () => ({ lean: () => Promise.resolve(null) }) }) })),
      find: jest.fn(() => ({ distinct: () => Promise.resolve([]) })), // phiếu đã hủy
    };
    binModel = {
      find: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([
          { _id: binId, bin_code: 'KA-D1-P01-T01-1', capacity: 1000 /* 10.15: ô phải có sức chứa */ },
          { _id: binId2, bin_code: 'KA-D1-P01-T01-2', capacity: 1000 /* 10.15: ô phải có sức chứa */ },
        ]),
      }),
    };
    const session = { withTransaction: jest.fn(async (fn: () => Promise<unknown>) => fn()), endSession: jest.fn() };
    service = new WarehouseService(
      { findById: jest.fn().mockResolvedValue({ _id: warehouseId, is_active: true }) } as never,
      { find: () => ({ select: () => ({ lean: () => Promise.resolve([]) }) }) } as never /* 06/12/2026 — chưa có khu dự trữ */,
      binModel as never,
      assignmentModel as never,
      {} as never,
      {} as never,
      { startSession: jest.fn().mockResolvedValue(session) } as never,
      {} as never,
      movementModel as never,
      { find: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) }) }) } as never,
      lotModel as never,
      receiptModel as never,
      undefined,
      receiptOcr,
    );
    autoAttempt = true;
    const realCreate = service.createReceipt.bind(service);
    jest.spyOn(service, 'createReceipt').mockImplementation((wid, dto, who, opts) => {
      if (!autoAttempt || dto.ocr_scan_id || dto.ocr_attempt_id) return realCreate(wid, dto, who, opts);
      const a = { _id: new Types.ObjectId(), photo_urls: dto.document_photo_urls ?? [], created_by: who, created_at: new Date() };
      attempts.push(a);
      dto.ocr_attempt_id = a._id.toString(); // dto là object tạo riêng trong từng test
      return realCreate(wid, dto, who, opts);
    });
  });

  it('nhiều SKU → mỗi dòng cộng tồn + 1 lô cùng mã lô và ngày nhập; phiếu lưu tổng số lượng', async () => {
    const [a1, a2] = rows;
    // 07/12/2026 (10.3) — ngày nhập phải trong 30 ngày: dùng 3 ngày trước thay vì ngày cố định.
    const receivedAt = new Date(Date.now() - 3 * 24 * 3600 * 1000);
    receivedAt.setUTCSeconds(0, 0);
    await service.createReceipt(
      warehouseId.toString(),
      {
        document_photo_urls,
        received_at: receivedAt.toISOString(),
        lot_code: 'lo-thang-10',
        supplier: 'Xưởng A',
        lines: [
          { assignment_id: String(a1?._id), quantity: 30 },
          { assignment_id: String(a2?._id), quantity: 10 },
          { assignment_id: String(a1?._id), quantity: 5 },
        ],
      },
      actor,
    );

    expect(rows.map((r) => r.quantity_on_hand)).toEqual([35, 14]);
    const lots = lotModel.create.mock.calls.flatMap((c: Record<string, unknown>[][]) => c[0] ?? []).filter((l) => l.source === 'receipt');
    expect(lots.map((l) => [l.seller_sku, l.quantity_received, l.lot_code])).toEqual([
      ['AO-1', 35, 'LO-THANG-10'],
      ['QUAN-2', 10, 'LO-THANG-10'],
    ]);
    expect((lots[0]?.received_at as Date).toISOString()).toBe(receivedAt.toISOString());
    const [receipt] = (receiptModel.create.mock.calls[0] as Record<string, unknown>[][])[0] ?? [];
    expect(receipt).toMatchObject({ lot_code: 'LO-THANG-10', total_quantity: 45, supplier: 'Xưởng A', created_by: actor });
    const types = movementModel.create.mock.calls.map((c: { type: string; ref_type: string }[][]) => [c[0]?.[0]?.type, c[0]?.[0]?.ref_type]);
    expect(types).toEqual([
      ['receive', 'stock_receipt'],
      ['receive', 'stock_receipt'],
    ]);
  });

  it('giá nhập trên từng dòng → lưu vào lô, vào sổ kho và vào phiếu', async () => {
    const [a1, a2] = rows;
    await service.createReceipt(
      warehouseId.toString(),
      { document_photo_urls, lines: [{ assignment_id: String(a1?._id), quantity: 30, unit_cost_vnd: 90_000 }, { assignment_id: String(a2?._id), quantity: 10, unit_cost_vnd: 200_000 }] },
      actor,
    );
    const lots = lotModel.create.mock.calls.flatMap((c: Record<string, unknown>[][]) => c[0] ?? []).filter((l) => l.source === 'receipt');
    expect(lots.map((l) => [l.seller_sku, l.unit_cost_vnd, l.unit_cost_source])).toEqual([['AO-1', 90_000, 'entered'], ['QUAN-2', 200_000, 'entered']]);
    const [receipt] = (receiptModel.create.mock.calls[0] as { lines: { unit_cost_vnd: number }[] }[][])[0] ?? [];
    expect(receipt?.lines.map((l) => l.unit_cost_vnd)).toEqual([90_000, 200_000]);
    const movement = (movementModel.create.mock.calls[0] as { lot_allocations: { unit_cost_vnd: number }[] }[][])[0]?.[0];
    expect(movement?.lot_allocations[0]?.unit_cost_vnd).toBe(90_000);
  });

  it('1 mã có 2 giá trên cùng phiếu → 400 WH_RECEIPT_PRICE_CONFLICT, không cộng tồn', async () => {
    const id = String(rows[0]?._id);
    await expect(
      service.createReceipt(
        warehouseId.toString(),
        { document_photo_urls, lines: [{ assignment_id: id, quantity: 3, unit_cost_vnd: 90_000 }, { assignment_id: id, quantity: 2, unit_cost_vnd: 95_000 }] },
        actor,
      ),
    ).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.RECEIPT_PRICE_CONFLICT });
    expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  describe('giá khác lần nhập trước', () => {
    const save = (costs: [number, number], extra: { confirm_cost_change?: boolean; client_event_id?: string } = {}, showCost = false): Promise<unknown> =>
      service.createReceipt(
        warehouseId.toString(),
        { document_photo_urls, ...extra, lines: rows.map((r, i) => ({ assignment_id: String(r._id), quantity: 10, unit_cost_vnd: costs[i] })) },
        actor,
        { showCost },
      );
    const savedLines = (): unknown[] => ((receiptModel.create.mock.calls[0] as { lines: { previous_unit_cost_vnd: number | null }[] }[][])[0]?.[0]?.lines ?? []).map((l) => l.previous_unit_cost_vnd);

    beforeEach(() => {
      lastCosts = [{ sku: 'AO-1', vnd: 40_000 }, { sku: 'QUAN-2', vnd: 200_000 }];
    });

    it('giống lần trước, hoặc mã chưa có giá để so → lưu thẳng, không ghi giá trước', async () => {
      await save([40_000, 200_000]);
      expect(savedLines()).toEqual([null, null]);
      lastCosts = [];
      await save([99_000, 1_000]);
      expect(receiptModel.create).toHaveBeenCalledTimes(2);
    });

    it('2 mã đổi giá → hỏi một lần đủ 2 mã, chưa cộng tồn; người không được xem tiền chỉ nhận mã và vị trí dòng', async () => {
      const error = await save([45_000, 190_000]).catch((e: unknown) => e as { errorCode: string; details: unknown; message: string });
      expect(error).toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.UNIT_COST_CHANGED });
      expect((error as { details: unknown }).details).toEqual({ changes: [{ sku: 'AO-1', lineIndexes: [0] }, { sku: 'QUAN-2', lineIndexes: [1] }] });
      expect((error as { message: string }).message).not.toMatch(/40[.,]?000|200[.,]?000|tăng|giảm/);
      expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(receiptModel.create).not.toHaveBeenCalled();
    });

    it('Admin, Chủ cửa hàng nhận thêm giá cũ và giá vừa gõ', async () => {
      await expect(save([45_000, 200_000], {}, true)).rejects.toMatchObject({
        details: { changes: [{ sku: 'AO-1', lineIndexes: [0], previousUnitCostVnd: 40_000, unitCostVnd: 45_000 }] },
      });
    });

    it('đã xác nhận → lưu một lần, chỉ dòng đổi giá ghi giá trước', async () => {
      await save([45_000, 200_000], { confirm_cost_change: true });
      expect(rows.map((r) => r.quantity_on_hand)).toEqual([10, 14]);
      expect(savedLines()).toEqual([40_000, null]);
    });

    it('lưu xong mới báo, mỗi phiếu một thông báo gộp đủ mã, chỉ gửi Admin và Chủ cửa hàng; gửi lỗi không làm hỏng phiếu', async () => {
      const send = jest.fn().mockRejectedValue(new Error('mất mạng'));
      (service as unknown as { notificationsService: unknown }).notificationsService = { notify: send };
      await save([45_000, 190_000]).catch(() => undefined);
      expect(send).not.toHaveBeenCalled();
      await save([45_000, 190_000], { confirm_cost_change: true });
      const costNotices = () => (send.mock.calls as [{ recipientRole: UserRole; type: string; title: string; message: string; relatedEntityType: string }][]).map(([n]) => n).filter((n) => n.type === (NotificationType.UNIT_COST_CHANGED as string));
      const sent = costNotices();
      expect(sent.map((n) => n.recipientRole)).toEqual([UserRole.ADMIN, UserRole.STORE_OWNER]);
      expect(sent[0]).toMatchObject({
        relatedEntityType: 'stock_receipt',
        message: 'AO-1: 40.000 → 45.000 đ (tăng 12,5%). QUAN-2: 200.000 → 190.000 đ (giảm 5%).',
      });
      expect(sent[0]?.title).toMatch(/^Phiếu PN-.*: 2 mã đổi giá nhập$/);
      send.mockClear();
      await save([40_000, 200_000], { confirm_cost_change: true });
      expect(costNotices()).toEqual([]);
    });

    it('phiếu đã lưu được gửi lại cùng mã → trả phiếu cũ, không hỏi giá', async () => {
      const saved = { _id: new Types.ObjectId() };
      receiptModel.findOne.mockResolvedValue(saved);
      expect(await save([45_000, 200_000], { client_event_id: 'evt-1' })).toBe(saved);
      expect(receiptModel.create).not.toHaveBeenCalled();
    });
  });

  it('ngày nhập ở tương lai → WH_RECEIPT_DATE_IN_FUTURE, không ghi gì', async () => {
    const future = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    await expect(
      service.createReceipt(warehouseId.toString(), { document_photo_urls, received_at: future, lines: [{ assignment_id: String(rows[0]?._id), quantity: 1 }] }, actor),
    ).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.RECEIPT_DATE_IN_FUTURE });
    expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  describe('07/12/2026 (10.4 b) — công tắc "bắt buộc thử đọc AI"', () => {
    beforeEach(() => {
      autoAttempt = false;
    });
    const line = (): { assignment_id: string; quantity: number }[] => [{ assignment_id: String(rows[0]?._id), quantity: 20 }];
    const failed = (overrides: Partial<{ photo_urls: string[]; created_by: string; created_at: Date }> = {}): string => {
      const a = { _id: new Types.ObjectId(), photo_urls: [photo], created_by: actor, created_at: new Date(), ...overrides };
      attempts.push(a);
      return a._id.toString();
    };

    it('09/12/2026 — công tắc TẮT vẫn bắt đọc AI: không đọc, không có lần thử → 400 WH_RECEIPT_OCR_REQUIRED, không cộng tồn', async () => {
      ocrRequired.mockResolvedValue(false);
      await expect(service.createReceipt(warehouseId.toString(), { document_photo_urls, lines: line() }, actor)).rejects.toMatchObject({
        errorCode: RECEIPT_OCR_ERROR_CODES.OCR_REQUIRED,
      });
      expect(receiptModel.create).not.toHaveBeenCalled();
    });

    it('công tắc BẬT: không đọc, không có lần thử → 400 WH_RECEIPT_OCR_REQUIRED, không cộng tồn', async () => {
      ocrRequired.mockResolvedValue(true);
      await expect(service.createReceipt(warehouseId.toString(), { document_photo_urls, lines: line() }, actor)).rejects.toMatchObject({
        errorCode: RECEIPT_OCR_ERROR_CODES.OCR_REQUIRED,
      });
      expect(rows[0]?.quantity_on_hand).toBe(0);
    });

    it('công tắc BẬT: Lan đọc ảnh X lỗi → Lan lưu với ảnh X trong 30 phút → được, cờ "Chưa đối chiếu AI"', async () => {
      ocrRequired.mockResolvedValue(true);
      const sent = jest.spyOn(service as unknown as { safeNotify: (input: unknown) => Promise<void> }, 'safeNotify');
      await service.createReceipt(warehouseId.toString(), { document_photo_urls, ocr_attempt_id: failed(), lines: line() }, actor);
      const [receipt] = (receiptModel.create.mock.calls[0] as Record<string, unknown>[][])[0] ?? [];
      expect(receipt).toMatchObject({ ai_unverified: true, ocr_status: 'not_checked' });
      expect(rows[0]?.quantity_on_hand).toBe(20);
      // 09/12/2026 — báo Admin + Store Owner NGAY (không đợi tổng hợp cuối ngày).
      expect(sent.mock.calls.map((c) => (c[0] as { recipientRole: UserRole; type: NotificationType }).recipientRole)).toEqual([UserRole.ADMIN, UserRole.STORE_OWNER]);
      expect(sent).toHaveBeenCalledWith(expect.objectContaining({ type: NotificationType.RECEIPT_AI_UNVERIFIED, relatedEntityType: 'stock_receipt' }));
    });

    it.each([
      ['Minh dùng mã lần thử của Lan', { created_by: 'minh' }],
      ['quá 30 phút', { created_at: new Date(Date.now() - 31 * 60 * 1000) }],
      ['đổi sang ảnh khác', { photo_urls: ['https://res.cloudinary.com/demo/image/upload/v1/optipack/receipts/khac.jpg'] }],
    ])('công tắc BẬT: %s → 400 WH_RECEIPT_OCR_ATTEMPT_INVALID', async (_label, overrides) => {
      ocrRequired.mockResolvedValue(true);
      await expect(
        service.createReceipt(warehouseId.toString(), { document_photo_urls, ocr_attempt_id: failed(overrides), lines: line() }, actor),
      ).rejects.toMatchObject({ errorCode: RECEIPT_OCR_ERROR_CODES.OCR_ATTEMPT_INVALID });
      expect(rows[0]?.quantity_on_hand).toBe(0);
    });
  });

  describe('07/12/2026 (10.3) — ngày nhập lùi quá 30 ngày', () => {
    const line = (): { assignment_id: string; quantity: number }[] => [{ assignment_id: String(rows[0]?._id), quantity: 20 }];

    it('mốc sớm nhất = 00:00 giờ VN của hôm nay − 30 ngày (07/12 12:00 VN → 07/11 00:00 VN)', () => {
      expect(earliestReceivedAt(new Date('2026-12-07T05:00:00Z')).toISOString()).toBe('2026-11-06T17:00:00.000Z');
      expect(earliestReceivedAt(new Date('2026-12-06T18:30:00Z')).toISOString()).toBe('2026-11-06T17:00:00.000Z'); // 01:30 sáng 07/12 VN
    });

    it('nhân viên chọn 01/01/1990 → 400 WH_RECEIPT_DATE_TOO_OLD kèm ngày sớm nhất, không cộng tồn', async () => {
      await expect(
        service.createReceipt(warehouseId.toString(), { document_photo_urls, received_at: '1990-01-01T08:00:00+07:00', lines: line() }, actor),
      ).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.RECEIPT_DATE_TOO_OLD, details: { earliest: expect.any(String) as string } });
      expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('nhân viên chọn 20 ngày trước (hàng về tuần trước) → lưu bình thường, không có lý do', async () => {
      await service.createReceipt(warehouseId.toString(), { document_photo_urls, received_at: new Date(Date.now() - 20 * 24 * 3600 * 1000).toISOString(), lines: line() }, actor);
      const [receipt] = (receiptModel.create.mock.calls[0] as Record<string, unknown>[][])[0] ?? [];
      expect(receipt).toMatchObject({ backdate_reason: null });
    });

    it('Admin chọn ngày cũ mà không chọn lý do → 400 WH_BACKDATE_REASON_REQUIRED; có lý do → lưu, lý do ghi vào phiếu', async () => {
      const dto = { document_photo_urls, received_at: '2026-01-01T08:00:00+07:00', lines: line() };
      await expect(service.createReceipt(warehouseId.toString(), dto, actor, { isAdmin: true })).rejects.toMatchObject({
        errorCode: WAREHOUSE_ERROR_CODES.BACKDATE_REASON_REQUIRED,
      });
      await service.createReceipt(warehouseId.toString(), { ...dto, backdate_reason_code: 'opening_stock' }, actor, { isAdmin: true });
      const [receipt] = (receiptModel.create.mock.calls[0] as Record<string, unknown>[][])[0] ?? [];
      expect(receipt).toMatchObject({ backdate_reason: 'Nhập tồn đầu kỳ' });
      expect(rows[0]?.quantity_on_hand).toBe(20);
    });
  });

  it('AOFP-368 — phiếu đưa 2 mã khác nhau vào cùng 1 ô (cả 2 đang 0) → 409 WH_BIN_HAS_OTHER_SKU, không cộng', async () => {
    rows.push(makeAssignment('AO-9', 0));
    await expect(
      service.createReceipt(
        warehouseId.toString(),
        { document_photo_urls, lines: [{ assignment_id: String(rows[0]?._id), quantity: 1 }, { assignment_id: String(rows[2]?._id), quantity: 1 }] },
        actor,
      ),
    ).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.BIN_HAS_OTHER_SKU, details: { binCode: 'KA-D1-P01-T01-1' } });
    expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('AOFP-368 — nhập vào ô đang có hàng của mã khác → 409 WH_BIN_HAS_OTHER_SKU', async () => {
    rows.push(makeAssignment('AO-9', 5));
    await expect(
      service.createReceipt(warehouseId.toString(), { document_photo_urls, lines: [{ assignment_id: String(rows[0]?._id), quantity: 1 }] }, actor),
    ).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.BIN_HAS_OTHER_SKU, details: { currentSkus: ['AO-9'] } });
  });

  it('dòng không có assignment_id lẫn đủ ô + sàn + shop + SKU → WH_RECEIPT_LINE_INVALID', async () => {
    await expect(
      service.createReceipt(warehouseId.toString(), { document_photo_urls, lines: [{ seller_sku: 'AO-1', quantity: 1 }] }, actor),
    ).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.RECEIPT_LINE_INVALID });
  });

  it('SKU chưa gán vào ô → WH_RECEIPT_LINE_NOT_ASSIGNED', async () => {
    assignmentModel.findOne.mockResolvedValue(null);
    await expect(
      service.createReceipt(
        warehouseId.toString(),
        { document_photo_urls, lines: [{ bin_location_id: binId.toString(), platform: 'lazada' as never, shop_id: 'shop-1', seller_sku: 'MOI', quantity: 1 }] },
        actor,
      ),
    ).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.RECEIPT_LINE_NOT_ASSIGNED });
  });

  it('dòng tồn đang có hàng chưa có lô → bù lô tồn đầu kỳ trước khi tạo lô mới', async () => {
    lotModel.aggregate.mockReturnValue(Object.assign(Promise.resolve([]), { session: () => Promise.resolve([]) }));
    await service.createReceipt(warehouseId.toString(), { document_photo_urls, lines: [{ assignment_id: String(rows[1]?._id), quantity: 2 }] }, actor);
    const sources = lotModel.create.mock.calls.flatMap((c: Record<string, unknown>[][]) => (c[0] ?? []).map((l) => [l.source, l.quantity_received]));
    expect(sources).toEqual([
      ['opening', 4],
      ['receipt', 2],
    ]);
  });

  //!=============================================
  // 11/11/2026 — ảnh phiếu NCC + OCR đối chiếu số lượng
  //!=============================================
  it('không kèm ảnh phiếu → WH_RECEIPT_PHOTO_REQUIRED, không ghi gì', async () => {
    await expect(
      service.createReceipt(warehouseId.toString(), { lines: [{ assignment_id: String(rows[0]?._id), quantity: 1 }] }, actor),
    ).rejects.toMatchObject({ errorCode: RECEIPT_OCR_ERROR_CODES.PHOTO_REQUIRED });
    expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  // 11/12/2026 (Thuận chốt) — số đếm phải khớp phiếu; lệch kể cả có lý do → 409, không cộng tồn.
  it('phiếu ghi 30, đếm được 28 (kể cả có lý do) → 409 WH_RECEIPT_COUNT_MISMATCH, không cộng tồn', async () => {
    const [a1, a2] = rows;
    await expect(
      service.createReceipt(
        warehouseId.toString(),
        {
          document_photo_urls,
          ocr_scan_id: scanId.toString(),
          lines: [
            { assignment_id: String(a1?._id), quantity: 28, ocr_line_index: 0, mismatch_reason_code: 'supplier_short' },
            { assignment_id: String(a2?._id), quantity: 10, ocr_line_index: 1 },
          ],
        },
        actor,
      ),
    ).rejects.toMatchObject({ errorCode: RECEIPT_OCR_ERROR_CODES.COUNT_MISMATCH, details: { index: 0, ocrQuantity: 30, quantity: 28 } });
    expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
    expect(receiptModel.create).not.toHaveBeenCalled();
  });

  it('đếm dư (phiếu 10, đếm 12) → 409 WH_RECEIPT_COUNT_MISMATCH', async () => {
    await expect(
      service.createReceipt(
        warehouseId.toString(),
        {
          document_photo_urls,
          ocr_scan_id: scanId.toString(),
          lines: [
            { assignment_id: String(rows[0]?._id), quantity: 30, ocr_line_index: 0 },
            { assignment_id: String(rows[1]?._id), quantity: 12, ocr_line_index: 1 },
          ],
        },
        actor,
      ),
    ).rejects.toMatchObject({ errorCode: RECEIPT_OCR_ERROR_CODES.COUNT_MISMATCH, details: { ocrQuantity: 10, quantity: 12 } });
  });

  it('"AI đọc sai": phiếu ghi 30, đếm 28 → cộng 28, phiếu gắn cờ aiMisread, báo Admin (không báo Store Owner)', async () => {
    const notifyWh = jest.fn().mockResolvedValue({});
    Object.assign(service, { notificationsService: { notify: notifyWh } });
    const [a1, a2] = rows;
    await service.createReceipt(
      warehouseId.toString(),
      {
        document_photo_urls,
        ocr_scan_id: scanId.toString(),
        ai_misread: true,
        ai_misread_note: 'Phiếu ghi 28, AI đọc 30',
        lines: [
          { assignment_id: String(a1?._id), quantity: 28, ocr_line_index: 0 },
          { assignment_id: String(a2?._id), quantity: 10, ocr_line_index: 1 },
        ],
      },
      actor,
    );
    expect(rows.map((r) => r.quantity_on_hand)).toEqual([28, 14]);
    const [receipt] = (receiptModel.create.mock.calls[0] as Record<string, unknown>[][])[0] ?? [];
    expect(receipt).toMatchObject({
      ocr_status: 'mismatch',
      supplier: 'Xưởng A', // lấy từ phiếu khi form bỏ trống
      ai_misread: true,
      ai_misread_note: 'Phiếu ghi 28, AI đọc 30',
      ocr_checks: [
        { line_index: 0, label: 'AO-1', ocr_quantity: 30, quantity: 28, mismatch_reason: 'AI đọc sai — nhận theo số đếm' },
        { line_index: 1, label: 'QUAN-2', ocr_quantity: 10, quantity: 10, mismatch_reason: null },
      ],
    });
    expect(notify).not.toHaveBeenCalled();
    expect(notifyWh).toHaveBeenCalledTimes(1);
    expect(notifyWh).toHaveBeenCalledWith(expect.objectContaining({ recipientRole: UserRole.ADMIN, type: NotificationType.RECEIPT_AI_MISREAD, relatedEntityType: 'stock_receipt' }));
  });

  it('"AI đọc sai" mà số đếm khớp phiếu → không gắn cờ, không báo', async () => {
    await service.createReceipt(
      warehouseId.toString(),
      {
        document_photo_urls,
        ocr_scan_id: scanId.toString(),
        ai_misread: true,
        lines: [
          { assignment_id: String(rows[0]?._id), quantity: 30, ocr_line_index: 0 },
          { assignment_id: String(rows[1]?._id), quantity: 10, ocr_line_index: 1 },
        ],
      },
      actor,
    );
    const [receipt] = (receiptModel.create.mock.calls[0] as Record<string, unknown>[][])[0] ?? [];
    expect(receipt).toMatchObject({ ocr_status: 'matched', ai_misread: false });
    expect(notify).not.toHaveBeenCalled();
  });

  it('mã lô trùng phiếu đã "Từ chối nhận" → vẫn lưu, ghi mã phiếu đó để cảnh báo', async () => {
    receiptModel.findOne.mockReturnValue({ sort: () => ({ select: () => ({ lean: () => Promise.resolve({ receipt_code: 'PN-REJ-1' }) }) }) });
    await service.createReceipt(warehouseId.toString(), { document_photo_urls, lot_code: 'lo-9', lines: [{ assignment_id: String(rows[0]?._id), quantity: 3 }] }, actor);
    expect(receiptModel.findOne).toHaveBeenCalledWith({ lot_code: 'LO-9', status: 'rejected' });
    const [receipt] = (receiptModel.create.mock.calls[0] as Record<string, unknown>[][])[0] ?? [];
    expect(receipt).toMatchObject({ lot_code: 'LO-9', rejected_lot_receipt_code: 'PN-REJ-1' });
  });

  it('khớp phiếu → "matched", không báo; không đọc phiếu → "not_checked"', async () => {
    await service.createReceipt(
      warehouseId.toString(),
      {
        document_photo_urls,
        ocr_scan_id: scanId.toString(),
        lines: [
          { assignment_id: String(rows[0]?._id), quantity: 30, ocr_line_index: 0 },
          { assignment_id: String(rows[1]?._id), quantity: 10, ocr_line_index: 1 },
        ],
      },
      actor,
    );
    await service.createReceipt(warehouseId.toString(), { document_photo_urls, lines: [{ assignment_id: String(rows[0]?._id), quantity: 3 }] }, actor);
    const statuses = receiptModel.create.mock.calls.map((c: Record<string, unknown>[][]) => c[0]?.[0]?.ocr_status);
    expect(statuses).toEqual(['matched', 'not_checked']);
    expect(notify).not.toHaveBeenCalled();
  });

  // 11/12/2026 — phiếu NCC 2 dòng, chỉ đếm 1 (thiếu cả dòng) → 409 kể cả có lý do; "AI đọc sai" → lưu "partial".
  it('thiếu dòng → 409 WH_RECEIPT_COUNT_MISMATCH (lý do khớp một phần không còn tác dụng); "AI đọc sai" → "partial" + dòng thừa', async () => {
    const dto = { document_photo_urls, ocr_scan_id: scanId.toString(), lines: [{ assignment_id: String(rows[0]?._id), quantity: 30, ocr_line_index: 0 }] };
    await expect(
      service.createReceipt(warehouseId.toString(), { ...dto, partial_reason_code: 'other', partial_reason_note: 'Quần giao bù tuần sau' }, actor),
    ).rejects.toMatchObject({ errorCode: RECEIPT_OCR_ERROR_CODES.COUNT_MISMATCH, details: { extraOcrLines: [1], unlinkedLines: [] } });
    expect(rows[0]?.quantity_on_hand).toBe(0);
    await service.createReceipt(warehouseId.toString(), { ...dto, ai_misread: true }, actor);
    const [receipt] = (receiptModel.create.mock.calls[0] as Record<string, unknown>[][])[0] ?? [];
    expect(receipt).toMatchObject({ ocr_status: 'partial', ocr_extra_line_indexes: [1], ocr_partial_reason: 'AI đọc sai — nhận theo số đếm', ai_misread: true });
  });

  //!=============================================
  // 11/12/2026 — "Từ chối lô / Sai lô"
  //!=============================================
  describe('Từ chối lô', () => {
    const rejectDto = {
      document_photo_urls,
      ocr_scan_id: scanId.toString(),
      supplier: 'Xưởng A',
      supplier_document_no: 'PX-9001',
      reason_code: 'count_short' as const,
      lines: [{ label: 'AO-1', quantity: 28, ocr_line_index: 0 }],
    };

    it('lưu phiếu "rejected" (tổng 0, không lô, không đổi tồn), giữ số đếm + số phiếu, báo Admin + Store Owner', async () => {
      const notifyWh = jest.fn().mockResolvedValue({});
      Object.assign(service, { notificationsService: { notify: notifyWh } });
      receiptModel.findOne.mockReturnValue({ select: () => ({ session: () => ({ lean: () => Promise.resolve(null) }) }) });
      const receipt = await service.rejectReceipt(warehouseId.toString(), rejectDto, actor);
      expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(lotModel.create).not.toHaveBeenCalled();
      expect(receipt).toMatchObject({
        status: 'rejected',
        total_quantity: 0,
        lines: [],
        reject_reason: 'Giao thiếu so với phiếu',
        rejected_by: actor,
        supplier_document_no: 'PX-9001',
        rejected_lines: [{ label: 'AO-1', quantity: 28, ocr_line_index: 0, ocr_quantity: 30 }],
      });
      expect((receipt as unknown as { supplier_document_key: string }).supplier_document_key).toContain('PX9001');
      const types = notifyWh.mock.calls.map((c: { recipientRole: number; type: string }[]) => [c[0]?.recipientRole, c[0]?.type]);
      expect(types).toEqual([
        [UserRole.ADMIN, NotificationType.RECEIPT_REJECTED],
        [UserRole.STORE_OWNER, NotificationType.RECEIPT_REJECTED],
      ]);
    });

    it('số phiếu NCC đã dùng (đã nhập hoặc đã từ chối) → 409 WH_RECEIPT_DOCUMENT_REUSED', async () => {
      receiptModel.findOne.mockReturnValue({ select: () => ({ session: () => ({ lean: () => Promise.resolve({ receipt_code: 'PN-1', received_at: new Date() }) }) }) });
      await expect(service.rejectReceipt(warehouseId.toString(), rejectDto, actor)).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.RECEIPT_DOCUMENT_REUSED });
      expect(receiptModel.create).not.toHaveBeenCalled();
    });
  });

  // AOFP-328 AC2 — mất phản hồi rồi gửi lại cùng client_event_id → trả phiếu cũ, tồn không cộng lần 2.
  it('gửi lại cùng client_event_id → trả phiếu cũ, không cộng tồn', async () => {
    const saved: Record<string, unknown>[] = [];
    receiptModel.create = jest.fn((docs: Record<string, unknown>[]) => {
      saved.push(...docs);
      return Promise.resolve(docs);
    });
    Object.assign(receiptModel, { findOne: jest.fn((f: { client_event_id: string }) => Promise.resolve(saved.find((r) => r.client_event_id === f.client_event_id) ?? null)) });
    const dto = { document_photo_urls, client_event_id: 'evt-pn-1', lines: [{ assignment_id: String(rows[0]?._id), quantity: 3 }] };
    const first = await service.createReceipt(warehouseId.toString(), dto, actor);
    const again = await service.createReceipt(warehouseId.toString(), dto, actor);
    expect(again).toBe(first);
    expect(rows[0]?.quantity_on_hand).toBe(3);
    expect(receiptModel.create).toHaveBeenCalledTimes(1);
  });

  // AOFP-328 AC4 — ô đã tắt không nhận hàng.
  it('ô đã tắt → 409 WH_BIN_INACTIVE, không cộng tồn', async () => {
    binModel.find.mockReturnValue({ lean: jest.fn().mockResolvedValue([{ _id: binId, bin_code: 'KA-D1-P01-T01-1', capacity: 1000 /* 10.15: ô phải có sức chứa */, is_active: false }]) });
    await expect(
      service.createReceipt(warehouseId.toString(), { document_photo_urls, lines: [{ assignment_id: String(rows[0]?._id), quantity: 3 }] }, actor),
    ).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.BIN_INACTIVE });
    expect(rows[0]?.quantity_on_hand).toBe(0);
  });

  it('kết quả đọc của ảnh khác (không nằm trong ảnh phiếu) → WH_RECEIPT_OCR_SCAN_INVALID', async () => {
    const other = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/receipts/khac.jpg';
    await expect(
      service.createReceipt(
        warehouseId.toString(),
        { document_photo_urls: [other], ocr_scan_id: scanId.toString(), lines: [{ assignment_id: String(rows[0]?._id), quantity: 30, ocr_line_index: 0 }] },
        actor,
      ),
    ).rejects.toMatchObject({ errorCode: RECEIPT_OCR_ERROR_CODES.OCR_SCAN_INVALID });
  });

  // AOFP-311 — ảnh phiếu đã dùng cho phiếu khác bị chặn trước khi cộng tồn; ảnh nghi trùng chỉ gắn cờ.
  describe('ảnh phiếu dùng lại (AOFP-311)', () => {
    let proofPhotos: { checkReceiptPhotos: jest.Mock; markReceiptPhotosUsed: jest.Mock };
    beforeEach(() => {
      proofPhotos = { checkReceiptPhotos: jest.fn().mockResolvedValue({ suspect: false, similarTo: [] }), markReceiptPhotosUsed: jest.fn().mockResolvedValue(undefined) };
      Object.assign(receiptOcr, { proofPhotos });
    });
    const savedReceipt = (): { _id: Types.ObjectId; photo_suspect: boolean } =>
      (receiptModel.create.mock.calls[0] as { _id: Types.ObjectId; photo_suspect: boolean }[][])[0]?.[0] ?? { _id: new Types.ObjectId(), photo_suspect: false };
    const save = (): Promise<unknown> =>
      service.createReceipt(warehouseId.toString(), { document_photo_urls, lines: [{ assignment_id: String(rows[0]?._id), quantity: 3 }] }, actor);

    it('ảnh đã dùng → 409 WH_RECEIPT_PHOTO_REUSED, không cộng tồn, không tạo phiếu', async () => {
      proofPhotos.checkReceiptPhotos.mockRejectedValue(Object.assign(new Error('reused'), { errorCode: RECEIPT_OCR_ERROR_CODES.PHOTO_REUSED }));
      await expect(save()).rejects.toMatchObject({ errorCode: RECEIPT_OCR_ERROR_CODES.PHOTO_REUSED });
      expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(receiptModel.create).not.toHaveBeenCalled();
    });

    it('lưu được → gắn ảnh vào phiếu trong cùng transaction', async () => {
      await save();
      const receipt = savedReceipt();
      expect(proofPhotos.markReceiptPhotosUsed).toHaveBeenCalledWith(document_photo_urls, { kind: 'stock_receipt', ref: receipt._id.toString() }, expect.anything());
      expect(receipt.photo_suspect).toBe(false);
      expect(notify).not.toHaveBeenCalled();
    });

    it('ảnh nghi chụp lại phiếu cũ → vẫn lưu, photo_suspect = true, báo Store Owner + Admin', async () => {
      proofPhotos.checkReceiptPhotos.mockResolvedValue({ suspect: true, similarTo: [{ url: photo, distance: 3 }] });
      await save();
      expect(savedReceipt().photo_suspect).toBe(true);
      expect(notify).toHaveBeenCalledTimes(2);
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringContaining('nghi dùng lại') as unknown }));
    });
  });
  // 06/12/2026 — số phiếu NCC chống nhập khống + trần vượt sức chứa 30% + báo vượt sức chứa.
  describe('số phiếu NCC + sức chứa (06/12/2026)', () => {
    let findOne: jest.Mock;
    let notifyWh: jest.Mock;
    beforeEach(() => {
      findOne = jest.fn().mockReturnValue({ select: () => ({ session: () => ({ lean: () => Promise.resolve(null) }) }) });
      Object.assign(receiptModel, { findOne });
      notifyWh = jest.fn().mockResolvedValue({});
      Object.assign(service, { notificationsService: { notify: notifyWh } });
    });
    const saved = (): Record<string, unknown> => (receiptModel.create.mock.calls[0] as Record<string, unknown>[][])[0]?.[0] ?? {};
    const one = (extra: Record<string, unknown> = {}, quantity = 3): Promise<unknown> =>
      service.createReceipt(
        warehouseId.toString(),
        { document_photo_urls, supplier: 'Xưởng A', lines: [{ assignment_id: String(rows[0]?._id), quantity }], ...extra },
        actor,
      );

    it('số phiếu (cùng NCC) đã nhập → 409 WH_RECEIPT_DOCUMENT_REUSED, không cộng tồn', async () => {
      findOne.mockReturnValue({ select: () => ({ session: () => ({ lean: () => Promise.resolve({ receipt_code: 'PN-OLD', received_at: new Date() }) }) }) });
      await expect(one({ supplier_document_no: ' px-000 123' })).rejects.toMatchObject({
        errorCode: WAREHOUSE_ERROR_CODES.RECEIPT_DOCUMENT_REUSED,
        details: { existingReceiptCode: 'PN-OLD' },
      });
      expect(findOne).toHaveBeenCalledWith({ supplier_document_key: 'XUONGA|PX000123' });
      expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(receiptModel.create).not.toHaveBeenCalled();
    });

    it('số phiếu mới → lưu số + khoá chống trùng, không cờ', async () => {
      await one({ supplier_document_no: 'PX-000123' });
      expect(saved()).toMatchObject({ supplier_document_no: 'PX-000123', supplier_document_key: 'XUONGA|PX000123', document_no_missing: false, document_no_mismatch: false });
    });

    it('không có số phiếu → vẫn lưu, gắn cờ document_no_missing (cảnh báo, không chặn)', async () => {
      await one();
      expect(findOne).not.toHaveBeenCalled();
      expect(saved()).toMatchObject({ supplier_document_no: null, supplier_document_key: null, document_no_missing: true });
      expect(rows[0]?.quantity_on_hand).toBe(3);
    });

    it('bỏ trống → lấy số AI đọc; nhập số khác số AI đọc → gắn cờ document_no_mismatch', async () => {
      Object.assign(scan, { document_no: 'PX-9' });
      try {
        const lines = [
          { assignment_id: String(rows[0]?._id), quantity: 30, ocr_line_index: 0 },
          { assignment_id: String(rows[1]?._id), quantity: 10, ocr_line_index: 1 },
        ];
        await service.createReceipt(warehouseId.toString(), { document_photo_urls, ocr_scan_id: String(scanId), lines }, actor);
        expect(saved()).toMatchObject({ supplier: 'Xưởng A', supplier_document_no: 'PX-9', supplier_document_key: 'XUONGA|PX9', document_no_mismatch: false });
        receiptModel.create.mockClear();
        // 07/12/2026 (10.4 a) — số gõ khác số AI đọc, cả 2 chưa nhập → bắt chọn lý do; có lý do → lưu + cờ.
        const differ = { document_photo_urls, ocr_scan_id: String(scanId), supplier_document_no: 'PX-10', lines };
        await expect(service.createReceipt(warehouseId.toString(), differ, actor)).rejects.toMatchObject({
          errorCode: WAREHOUSE_ERROR_CODES.DOCUMENT_NO_MISMATCH_REASON_REQUIRED,
          details: { typedDocumentNo: 'PX-10', photoDocumentNo: 'PX-9' },
        });
        await service.createReceipt(warehouseId.toString(), { ...differ, document_no_mismatch_reason_code: 'ai_misread_document_no' }, actor);
        expect(saved()).toMatchObject({ supplier_document_no: 'PX-10', document_no_mismatch: true, document_no_mismatch_reason: 'AI đọc sai số phiếu' });
        // Cách D: AI đọc ra PX-9 (đã nhập), gõ PX-10 (bịa) → chặn vì số trên ảnh đã dùng
        findOne.mockImplementation((f: { supplier_document_key: string }) => ({
          select: () => ({ session: () => ({ lean: () => Promise.resolve(f.supplier_document_key === 'XUONGA|PX9' ? { receipt_code: 'PN-OLD', received_at: new Date('2026-12-01T03:00:00Z') } : null) }) }),
        }));
        await expect(service.createReceipt(warehouseId.toString(), { ...differ, document_no_mismatch_reason_code: 'slip_wrong' }, actor)).rejects.toMatchObject({
          errorCode: WAREHOUSE_ERROR_CODES.RECEIPT_DOCUMENT_REUSED,
          details: { existingReceiptCode: 'PN-OLD', fromPhoto: true },
        });
      } finally {
        delete (scan as { document_no?: string }).document_no;
      }
    });

    it('10.4 (c) — số phiếu dưới 3 ký tự ("12") coi như không có số → lưu, cờ thiếu số phiếu', async () => {
      await one({ supplier_document_no: '12' });
      expect(findOne).not.toHaveBeenCalled();
      expect(saved()).toMatchObject({ supplier_document_no: null, document_no_missing: true });
    });

    it('10.4 — "Đã kiểm": đánh dấu nhiều phiếu một lần; tổng hợp cuối ngày chỉ 1 thông báo', async () => {
      const updateMany = jest.fn().mockResolvedValue({ modifiedCount: 2 });
      const countDocuments = jest.fn((f: Record<string, unknown>) => Promise.resolve('ai_unverified' in f ? 300 : 0));
      Object.assign(receiptModel, { updateMany, countDocuments });
      const ids = [new Types.ObjectId().toString(), new Types.ObjectId().toString()];
      await expect(service.reviewReceipts(warehouseId.toString(), ids, 'owner-1')).resolves.toBe(2);
      expect(updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ warehouse_id: warehouseId, reviewed_at: null }),
        { $set: { reviewed_at: expect.any(Date) as Date, reviewed_by: 'owner-1' } },
      );
      await expect(service.notifyDailyReceiptReview(new Date('2026-12-07T11:00:00Z'))).resolves.toBe(300);
      expect(notifyWh).toHaveBeenCalledTimes(1);
      expect(notifyWh).toHaveBeenCalledWith(expect.objectContaining({ title: 'Tổng hợp kho hôm nay: 300 việc nên xem lại' }));
      // từ 00:00 giờ VN hôm nay
      expect((countDocuments.mock.calls[0] as [{ created_at: { $gte: Date } }])[0].created_at.$gte.toISOString()).toBe('2026-12-06T17:00:00.000Z');
    });

    it('10.4 — tổng hợp cuối ngày: không có phiếu nào → không báo', async () => {
      Object.assign(receiptModel, { countDocuments: jest.fn().mockResolvedValue(0) });
      await expect(service.notifyDailyReceiptReview()).resolves.toBe(0);
      expect(notifyWh).not.toHaveBeenCalled();
    });

    describe('sức chứa ô 10, đang có 9 (hàng mềm)', () => {
      beforeEach(() => {
        binModel.find.mockReturnValue({ lean: jest.fn().mockResolvedValue([{ _id: binId, bin_code: 'KA-1', capacity: 10 }]) });
        Object.assign(assignmentModel, { aggregate: jest.fn().mockResolvedValue([{ total: 9 }]) });
      });

      it('10/12/2026 — vượt mà chưa xác nhận → ô lấy hàng nhận tới đầy (1), phần dư 2 vào Khu lưu trữ (dòng mới)', async () => {
        const storageId = new Types.ObjectId();
        const storage = { _id: storageId, warehouse_id: warehouseId, bin_code: 'LUU-TRU', capacity: null, is_system: true };
        jest.spyOn(service as unknown as { ensureStorageBin: () => Promise<unknown> }, 'ensureStorageBin').mockResolvedValue(storage);
        binModel.find.mockReturnValue({ lean: jest.fn().mockResolvedValue([{ _id: binId, bin_code: 'KA-1', capacity: 10 }, storage]) });
        const create = jest.fn((docs: Record<string, unknown>[]) => Promise.resolve(docs.map((d) => ({ ...d }))));
        Object.assign(assignmentModel, { create });
        await one({}, 3);
        expect(create).toHaveBeenCalledWith([expect.objectContaining({ bin_location_id: storageId, quantity_on_hand: 2 })], expect.anything());
        expect(saved()).not.toMatchObject({ over_capacity_bins: ['KA-1'] });
      });

      it('xác nhận, trong +30% → lưu, ghi ô vượt, báo Store Owner + Admin', async () => {
        await one({ force: true }, 3);
        expect(saved()).toMatchObject({ over_capacity_bins: ['KA-1'] });
        // 09/12/2026 — thêm 2 thông báo "chưa xác minh ảnh" (test tự gắn lần thử AI lỗi) → chỉ đếm loại vượt sức chứa.
        expect((notifyWh.mock.calls as [{ type: NotificationType }][]).filter(([input]) => input.type === NotificationType.BIN_OVER_CAPACITY)).toHaveLength(2);
        expect(notifyWh).toHaveBeenCalledWith(expect.objectContaining({ type: NotificationType.BIN_OVER_CAPACITY, relatedEntityType: 'stock_receipt' }));
      });

      it('quá +30% → 409 WH_BIN_OVER_CAPACITY_LIMIT dù đã xác nhận, không cộng tồn', async () => {
        await expect(one({ force: true }, 5)).rejects.toMatchObject({
          errorCode: WAREHOUSE_ERROR_CODES.BIN_OVER_CAPACITY_LIMIT,
          details: { maxWithForce: 13, remainingWithForce: 4 },
        });
        expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
        expect(notifyWh).not.toHaveBeenCalled();
      });
    });
  });
  // 06/12/2026 — lô lớn chia nhiều ô: dòng phiếu vào ô trống chưa gán → tự gán trong cùng lần lưu.
  describe('nhập vào ô trống chưa gán (assign_if_missing)', () => {
    const emptyBin = new Types.ObjectId();
    let create: jest.Mock;
    beforeEach(() => {
      create = jest.fn((docs: Record<string, unknown>[]) => Promise.resolve(docs.map((d) => ({ ...d }))));
      Object.assign(assignmentModel, { create });
      binModel.find.mockReturnValue({
        lean: jest.fn().mockResolvedValue([{ _id: emptyBin, warehouse_id: warehouseId, bin_code: 'KA-9', capacity: 1000 /* 10.15: ô phải có sức chứa */ }]),
      });
    });
    const line = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
      bin_location_id: String(emptyBin),
      platform: 'lazada',
      shop_id: 'shop-1',
      seller_sku: 'QUAN-NEW',
      quantity: 300,
      ...extra,
    });

    it('không gửi assign_if_missing → 422 WH_RECEIPT_LINE_NOT_ASSIGNED như cũ', async () => {
      await expect(service.createReceipt(warehouseId.toString(), { document_photo_urls, lines: [line()] } as never, actor)).rejects.toMatchObject({
        errorCode: WAREHOUSE_ERROR_CODES.RECEIPT_LINE_NOT_ASSIGNED,
      });
      expect(create).not.toHaveBeenCalled();
    });

    it('assign_if_missing → tạo dòng tồn mới với số đã nhập trong transaction, tạo lô + phiếu', async () => {
      await service.createReceipt(
        warehouseId.toString(),
        { document_photo_urls, lines: [line({ assign_if_missing: true }), line({ assign_if_missing: true, quantity: 200 })] } as never,
        actor,
      );
      expect(create).toHaveBeenCalledTimes(1);
      const [docs, opts] = create.mock.calls[0] as [Record<string, unknown>[], { session: unknown }];
      expect(docs[0]).toMatchObject({ warehouse_id: warehouseId, bin_location_id: emptyBin, seller_sku: 'QUAN-NEW', master_sku: null, quantity_on_hand: 500 });
      expect(opts.session).toBeDefined();
      const lots = lotModel.create.mock.calls.flatMap((c: Record<string, unknown>[][]) => c[0] ?? []).filter((l) => l.source === 'receipt');
      expect(lots.map((l) => l.quantity_received)).toEqual([500]);
      expect((receiptModel.create.mock.calls[0] as Record<string, unknown>[][])[0]?.[0]).toMatchObject({ total_quantity: 500 });
    });

    it('ô không thuộc kho này → 400 WH_BIN_NOT_IN_WAREHOUSE, không tạo', async () => {
      binModel.find.mockReturnValue({ lean: jest.fn().mockResolvedValue([{ _id: emptyBin, warehouse_id: new Types.ObjectId(), bin_code: 'X', capacity: 1000 /* 10.15: ô phải có sức chứa */ }]) });
      await expect(
        service.createReceipt(warehouseId.toString(), { document_photo_urls, lines: [line({ assign_if_missing: true })] } as never, actor),
      ).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.BIN_NOT_IN_WAREHOUSE });
      expect(create).not.toHaveBeenCalled();
    });

    it('mã đã có ở ô khác mà chưa xác nhận → 409 WH_SKU_IN_OTHER_BIN; confirm_other_bin → cho', async () => {
      const otherBin = new Types.ObjectId();
      assignmentModel.find.mockImplementation((f: { bin_location_id: unknown }) => {
        const isOtherBinQuery = typeof f.bin_location_id === 'object' && f.bin_location_id !== null && '$ne' in f.bin_location_id;
        const result = isOtherBinQuery ? [{ bin_location_id: otherBin }] : [];
        return { select: () => ({ session: () => ({ lean: () => Promise.resolve(result) }) }) };
      });
      Object.assign(binModel, {
        find: jest.fn((f: { _id?: unknown }) => {
          const otherBins = [{ _id: otherBin, bin_code: 'KA-1' }];
          const receiptBins = [{ _id: emptyBin, warehouse_id: warehouseId, bin_code: 'KA-9', capacity: 1000 /* 10.15: ô phải có sức chứa */ }];
          const isCodeLookup = typeof f._id === 'object' && f._id !== null && '$in' in f._id && (f._id as { $in: Types.ObjectId[] }).$in.some((id) => String(id) === String(otherBin));
          return isCodeLookup
            ? { select: () => ({ session: () => ({ lean: () => Promise.resolve(otherBins) }) }) }
            : { lean: () => Promise.resolve(receiptBins) };
        }),
      });
      await expect(
        service.createReceipt(warehouseId.toString(), { document_photo_urls, lines: [line({ assign_if_missing: true })] } as never, actor),
      ).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.SKU_IN_OTHER_BIN, details: { binCodes: ['KA-1'] } });
      await service.createReceipt(warehouseId.toString(), { document_photo_urls, lines: [line({ assign_if_missing: true, confirm_other_bin: true })] } as never, actor);
      expect(create).toHaveBeenCalledTimes(1);
    });
  });
});
