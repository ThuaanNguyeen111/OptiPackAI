import axios, { AxiosError, AxiosHeaders } from 'axios';
import { Types } from 'mongoose';
import { describeAiError, GROQ_VISION_MAX_TOKENS, ReceiptOcrService } from './receipt-ocr.service';
import { RECEIPT_OCR_ERROR_CODES as E } from './receipt-ocr.errors';

let post: jest.SpyInstance;

describe('ReceiptOcrService.scan', () => {
  const provider = { name: 'groq', apiKey: 'k', baseUrl: 'https://ai.test/v1', model: 'text-model', timeoutMs: 1000 };
  const photo = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/receipts/pn.jpg';
  let create: jest.Mock;

  function make(withProvider = true): ReceiptOcrService {
    const config = {
      getTaskParams: () => Promise.resolve({ temperature: 0, maxTokens: null }), getProvider: jest.fn(() => Promise.resolve(withProvider ? provider : null)),
      getVisionModel: jest.fn(() => Promise.resolve('vision-model')),
    };
    create = jest.fn((doc: Record<string, unknown>) => Promise.resolve({ _id: new Types.ObjectId(), ...doc }));
    return new ReceiptOcrService(config as never, { create } as never);
  }
  const reply = (content: unknown): { data: unknown } => ({ data: { choices: [{ message: { content: JSON.stringify(content) } }] } });

  beforeEach(() => {
    post = jest.spyOn(axios, 'post');
  });
  afterEach(() => {
    post.mockRestore();
  });

  it('gửi ảnh cho model vision, lưu scan, trả dòng có index', async () => {
    post.mockResolvedValue(reply({ supplier: 'Xưởng A', document_date: '2026-11-10', lines: [{ text: 'Áo thun đỏ M', code: 'AT-1', quantity: 50, unit_price: '90.000' }] }));
    const view = await make().scan([photo], 'u1');
    const body = (post.mock.calls[0] as unknown[])[1] as { model: string; messages: { content: unknown }[] };
    expect(body.model).toBe('vision-model');
    expect(JSON.stringify(body.messages[1]?.content)).toContain(photo);
    expect(view).toMatchObject({ model: 'groq/vision-model', supplier: 'Xưởng A', lines: [{ index: 0, text: 'Áo thun đỏ M', code: 'AT-1', quantity: 50, unitPriceVnd: 90_000 }] });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ photo_urls: [photo], created_by: 'u1', ai_model: 'groq/vision-model' }));
  });

  it('chưa có key → 503 WH_RECEIPT_OCR_UNAVAILABLE; AI lỗi hoặc trả sai khuôn → 503 WH_RECEIPT_OCR_FAILED, không lưu scan', async () => {
    await expect(make(false).scan([photo], 'u1')).rejects.toMatchObject({ errorCode: E.OCR_UNAVAILABLE });
    post.mockRejectedValue(new Error('timeout'));
    await expect(make().scan([photo], 'u1')).rejects.toMatchObject({ errorCode: E.OCR_FAILED, status: 503 });
    post.mockResolvedValue(reply({ nonsense: true }));
    await expect(make().scan([photo], 'u1')).rejects.toMatchObject({ errorCode: E.OCR_FAILED });
    expect(create).not.toHaveBeenCalled();
  });

  // R1 (AOFP-311): 0 dòng, hoặc không đọc được cả NCC lẫn ngày → 422, không lưu scan.
  it('10.4 — nhà cung cấp AI lỗi (503 FAILED) → ghi lần thử thất bại, lỗi trả kèm details.ocrAttemptId', async () => {
    const attemptCreate = jest.fn((doc: Record<string, unknown>) => Promise.resolve({ _id: new Types.ObjectId(), ...doc }));
    const config = { getTaskParams: () => Promise.resolve({ temperature: 0, maxTokens: null }), getProvider: jest.fn(() => Promise.resolve(provider)), getVisionModel: jest.fn(() => Promise.resolve('vision-model')) };
    const service = new ReceiptOcrService(config as never, { create: jest.fn() } as never, undefined, undefined, undefined, { create: attemptCreate } as never);
    post.mockRejectedValue(new Error('timeout'));
    await expect(service.scan([photo], 'lan')).rejects.toMatchObject({
      errorCode: E.OCR_FAILED,
      details: { ocrAttemptId: expect.any(String) as string },
    });
    expect(attemptCreate).toHaveBeenCalledWith(expect.objectContaining({ photo_urls: [photo], created_by: 'lan', error_code: E.OCR_FAILED }));
  });

  it('10/12/2026 — chưa cấu hình AI (503) → KHÔNG ghi lần thử, không lưu phiếu được tới khi có API key', async () => {
    const attemptCreate = jest.fn();
    const config = { getTaskParams: () => Promise.resolve({ temperature: 0, maxTokens: null }), getProvider: jest.fn(() => Promise.resolve(null)), getVisionModel: jest.fn() };
    const service = new ReceiptOcrService(config as never, { create: jest.fn() } as never, undefined, undefined, undefined, { create: attemptCreate } as never);
    const err: unknown = await service.scan([photo], 'lan').catch((e: unknown) => e);
    expect(err).toMatchObject({ errorCode: E.OCR_UNAVAILABLE, status: 503 });
    expect((err as { details?: { ocrAttemptId?: string } | null }).details?.ocrAttemptId).toBeUndefined();
    expect(attemptCreate).not.toHaveBeenCalled();
  });

  it('09/12/2026 — AI phân loại ảnh: is_delivery_slip=false (VD ảnh selfie) → 422 NOT_A_SLIP, KHÔNG ghi lần thử (không lưu phiếu bằng ảnh đó được)', async () => {
    const attemptCreate = jest.fn();
    const config = { getTaskParams: () => Promise.resolve({ temperature: 0, maxTokens: null }), getProvider: jest.fn(() => Promise.resolve(provider)), getVisionModel: jest.fn(() => Promise.resolve('vision-model')) };
    const service = new ReceiptOcrService(config as never, { create: jest.fn() } as never, undefined, undefined, undefined, { create: attemptCreate } as never);
    post.mockResolvedValue(reply({ is_delivery_slip: false, supplier: '', document_date: '', document_no: '', lines: [] }));
    await expect(service.scan([photo], 'lan')).rejects.toMatchObject({ errorCode: E.NOT_A_SLIP, status: 422 });
    expect(attemptCreate).not.toHaveBeenCalled();
  });

  it('09/12/2026 — is_delivery_slip=true nhưng đọc được 0 dòng / không có NCC → vẫn là phiếu, trả scan rỗng để nhân viên nhập tay', async () => {
    post.mockResolvedValue(reply({ is_delivery_slip: true, supplier: '', document_date: '', document_no: '', lines: [] }));
    await expect(make().scan([photo], 'u1')).resolves.toMatchObject({ supplier: null, lines: [] });
  });

  it('ảnh không phải phiếu → 422 WH_RECEIPT_OCR_NOT_A_SLIP', async () => {
    const line = { text: 'Áo thun', code: '', quantity: 5, unit: '' };
    post.mockResolvedValue(reply({ supplier: 'Xưởng A', document_date: '2026-11-10', lines: [] }));
    await expect(make().scan([photo], 'u1')).rejects.toMatchObject({ errorCode: E.NOT_A_SLIP, status: 422 });
    post.mockResolvedValue(reply({ supplier: '', document_date: '', lines: [line] }));
    await expect(make().scan([photo], 'u1')).rejects.toMatchObject({ errorCode: E.NOT_A_SLIP });
    expect(create).not.toHaveBeenCalled();
    // Chỉ thiếu ngày (còn NCC + dòng) vẫn là phiếu.
    post.mockResolvedValue(reply({ supplier: 'Xưởng A', document_date: '', lines: [line] }));
    await expect(make().scan([photo], 'u1')).resolves.toMatchObject({ supplier: 'Xưởng A' });
  });

  it('11/12/2026 — ảnh đã dùng cho phiếu khác → 409 PHOTO_REUSED ngay lúc đọc, không gọi AI', async () => {
    const reused = Object.assign(new Error('reused'), { errorCode: E.PHOTO_REUSED });
    const proofPhotos = { checkReceiptPhotos: jest.fn().mockRejectedValue(reused) };
    const config = { getTaskParams: () => Promise.resolve({ temperature: 0, maxTokens: null }), getProvider: jest.fn(), getVisionModel: jest.fn() };
    const service = new ReceiptOcrService(config as never, { create: jest.fn() } as never, undefined, proofPhotos as never);
    await expect(service.scan([photo], 'u1')).rejects.toMatchObject({ errorCode: E.PHOTO_REUSED });
    expect(config.getProvider).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it('11/12/2026 — số phiếu + NCC trên ảnh đã nhập → 409 DOCUMENT_REUSED, không lưu scan', async () => {
    const proofPhotos = { checkReceiptPhotos: jest.fn().mockResolvedValue({ suspect: false, similarTo: [] }) };
    const findOne = jest.fn(() => ({
      select: () => ({ lean: () => Promise.resolve({ receipt_code: 'PN-001', received_at: new Date('2026-12-01T03:00:00Z') }) }),
    }));
    const create = jest.fn();
    const config = { getTaskParams: () => Promise.resolve({ temperature: 0, maxTokens: null }), getProvider: jest.fn(() => Promise.resolve(provider)), getVisionModel: jest.fn(() => Promise.resolve('vision-model')) };
    const service = new ReceiptOcrService(
      config as never,
      { create } as never,
      undefined,
      proofPhotos as never,
      undefined,
      undefined,
      undefined, // dò SKU (không dùng trong test này)
      { findOne } as never,
    );
    post.mockResolvedValue(
      reply({ is_delivery_slip: true, supplier: 'Xưởng A', document_date: '2026-12-01', document_no: 'PX-9201', lines: [{ text: 'Áo', code: 'A', quantity: 1, unit: '' }] }),
    );
    await expect(service.scan([photo], 'u1')).rejects.toMatchObject({
      errorCode: 'WH_RECEIPT_DOCUMENT_REUSED',
      status: 409,
    });
    expect(create).not.toHaveBeenCalled();
  });
});

describe('ReceiptOcrService.scan — 11/12/2026 điền sẵn SKU + mã lô', () => {
  const provider = { name: 'groq', apiKey: 'k', baseUrl: 'https://ai.test/v1', model: 'text-model', timeoutMs: 1000 };
  const photo = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/receipts/pn.jpg';
  const reply = (content: unknown): { data: unknown } => ({ data: { choices: [{ message: { content: JSON.stringify(content) } }] } });
  let spy: jest.SpyInstance;
  beforeEach(() => {
    spy = jest.spyOn(axios, 'post');
  });
  afterEach(() => {
    spy.mockRestore();
  });

  it('trả mã lô + SKU dò được từng dòng, gửi kèm kho; lưu mã lô vào scan', async () => {
    spy.mockResolvedValue(
      reply({
        is_delivery_slip: true,
        supplier: 'Xưởng A',
        document_date: '2026-12-10',
        document_no: 'PX-9001',
        lot_code: 'lo-2612-a',
        lines: [
          { text: 'Áo thun trắng M', code: '', quantity: 37, unit: 'cái' },
          { text: 'Nón', code: '', quantity: 5, unit: 'cái' },
        ],
      }),
    );
    const create = jest.fn((doc: Record<string, unknown>) => Promise.resolve({ _id: new Types.ObjectId(), ...doc }));
    const match = { kind: 'master', masterSku: 'ATHUN-021-TRANG-M', sellerSku: null, platform: null, shopId: null, name: 'Áo thun', matchedBy: 'name', score: 0.8, bins: [] };
    const matchLines = jest.fn(() => Promise.resolve([match, null]));
    const config = { getTaskParams: () => Promise.resolve({ temperature: 0, maxTokens: null }), getProvider: jest.fn(() => Promise.resolve(provider)), getVisionModel: jest.fn(() => Promise.resolve('v')) };
    const service = new ReceiptOcrService(config as never, { create } as never, undefined, undefined, undefined, undefined, { matchLines } as never);
    const view = await service.scan([photo], 'u1', 'wh1');
    expect(matchLines).toHaveBeenCalledWith([expect.objectContaining({ text: 'Áo thun trắng M' }), expect.objectContaining({ text: 'Nón' })], 'wh1');
    expect(view.lotCode).toBe('LO-2612-A');
    expect(view.lines.map((l) => l.match)).toEqual([match, null]);
    expect(view.lines[0]?.quantity).toBe(37);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ lot_code: 'LO-2612-A' }));
  });

  it('không có dịch vụ dò SKU (spec cũ) → mọi dòng match null', async () => {
    spy.mockResolvedValue(reply({ is_delivery_slip: true, supplier: 'A', document_date: '', document_no: '', lot_code: '', lines: [{ text: 'Áo', code: '', quantity: 1, unit: '' }] }));
    const config = { getTaskParams: () => Promise.resolve({ temperature: 0, maxTokens: null }), getProvider: jest.fn(() => Promise.resolve(provider)), getVisionModel: jest.fn(() => Promise.resolve('v')) };
    const create = jest.fn((doc: Record<string, unknown>) => Promise.resolve({ _id: new Types.ObjectId(), ...doc }));
    const view = await new ReceiptOcrService(config as never, { create } as never).scan([photo], 'u1');
    expect(view.lotCode).toBeNull();
    expect(view.lines[0]?.match).toBeNull();
  });
});

// 11/12/2026 — mỗi ảnh 1 lần gọi AI; các ảnh là nhiều tờ phiếu khác nhau → 422 MIXED_SLIPS.
describe('ReceiptOcrService.scan — nhiều ảnh', () => {
  const provider = { name: 'groq', apiKey: 'k', baseUrl: 'https://ai.test/v1', model: 'text-model', timeoutMs: 1000 };
  const p1 = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/receipts/a.jpg';
  const p2 = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/receipts/b.jpg';
  const reply = (content: unknown): { data: unknown } => ({ data: { choices: [{ message: { content: JSON.stringify(content) } }] } });
  let create: jest.Mock;
  const make = (): ReceiptOcrService => {
    create = jest.fn((doc: Record<string, unknown>) => Promise.resolve({ _id: new Types.ObjectId(), ...doc }));
    return new ReceiptOcrService({ getTaskParams: () => Promise.resolve({ temperature: 0, maxTokens: null }), getProvider: jest.fn(() => Promise.resolve(provider)), getVisionModel: jest.fn(() => Promise.resolve('v')) } as never, { create } as never);
  };
  afterEach(() => {
    post.mockRestore();
  });

  it('2 ảnh cùng phiếu (ảnh 2 là trang tiếp) → 2 lần gọi, mỗi lần 1 ảnh, ghép dòng', async () => {
    post = jest.spyOn(axios, 'post')
      .mockResolvedValueOnce(reply({ is_delivery_slip: true, supplier: 'Xưởng A', document_date: '2026-12-01', document_no: 'PX-01', lot_code: '', lines: [{ text: 'Áo', code: 'A', quantity: 5, unit: '' }] }))
      .mockResolvedValueOnce(reply({ is_delivery_slip: true, supplier: '', document_date: '', document_no: '', lot_code: '', lines: [{ text: 'Quần', code: 'B', quantity: 3, unit: '' }] }));
    const view = await make().scan([p1, p2], 'u1');
    expect(post).toHaveBeenCalledTimes(2);
    const imgs = post.mock.calls.map((c: unknown[]) => JSON.stringify((c[1] as { messages: { content: unknown }[] }).messages[1]?.content));
    expect(imgs[0]).toContain(p1);
    expect(imgs[0]).not.toContain(p2);
    expect(imgs[1]).toContain(p2);
    expect(view).toMatchObject({ supplier: 'Xưởng A', documentNo: 'PX-01', lines: [{ index: 0, text: 'Áo' }, { index: 1, text: 'Quần' }] });
  });

  it('2 ảnh là 2 phiếu khác NCC → 422 WH_RECEIPT_OCR_MIXED_SLIPS, không lưu scan', async () => {
    post = jest.spyOn(axios, 'post')
      .mockResolvedValueOnce(reply({ is_delivery_slip: true, supplier: 'Xưởng A', document_date: '2026-12-01', document_no: 'PX-01', lot_code: '', lines: [{ text: 'Áo', code: 'A', quantity: 5, unit: '' }] }))
      .mockResolvedValueOnce(reply({ is_delivery_slip: true, supplier: 'Xưởng B', document_date: '2026-12-01', document_no: 'PX-77', lot_code: '', lines: [{ text: 'Quần', code: 'B', quantity: 3, unit: '' }] }));
    await expect(make().scan([p1, p2], 'u1')).rejects.toMatchObject({ errorCode: E.MIXED_SLIPS, status: 422 });
    expect(create).not.toHaveBeenCalled();
  });
});

describe('ReceiptOcrService — Groq OTPM max_tokens, 429 retry & describeAiError', () => {
  const photo = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/receipts/pn.jpg';
  const okSlip = {
    is_delivery_slip: true,
    supplier: 'Xưởng Phú Xuân',
    document_date: '2026-12-19',
    document_no: 'NK-1542',
    lot_code: 'LO-1912-A8',
    lines: [{ text: 'Áo sơ mi', code: 'SOMI-002', quantity: 500, unit: 'Cái' }],
  };
  const reply = (content: unknown): { data: unknown } => ({ data: { choices: [{ message: { content: JSON.stringify(content) } }] } });

  function makeAxios429(headers: Record<string, string>, data: unknown): AxiosError {
    const reqConfig = {
      url: 'https://api.groq.com/openai/v1/chat/completions',
      method: 'post',
      headers: new AxiosHeaders({ Authorization: 'Bearer SUPER_SECRET_KEY' }),
    };
    return new AxiosError('Request failed with status code 429', 'ERR_BAD_REQUEST', reqConfig as never, undefined, {
      status: 429,
      statusText: 'Too Many Requests',
      headers,
      config: reqConfig as never,
      data,
    });
  }

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('Groq gửi kèm max_tokens dưới trần OTPM 1000; Gemini không bị ép max_tokens (trừ khi gặp lỗi OTPM)', async () => {
    const spy = jest.spyOn(axios, 'post').mockResolvedValue(reply(okSlip));
    const create = jest.fn((doc: Record<string, unknown>) => Promise.resolve({ _id: new Types.ObjectId(), ...doc }));

    const groqCfg = {
      getTaskParams: () => Promise.resolve({ temperature: 0, maxTokens: null }), getProvider: jest.fn(() => Promise.resolve({ name: 'groq', apiKey: 'k', baseUrl: 'https://api.groq.com/openai/v1', model: 'm', timeoutMs: 1000 })),
      getVisionModel: jest.fn(() => Promise.resolve('qwen/qwen3.8-27b')),
    };
    await new ReceiptOcrService(groqCfg as never, { create } as never).scan([photo], 'u1');
    const groqBody = (spy.mock.calls[0] as unknown[])[1] as { max_tokens?: number };
    expect(groqBody.max_tokens).toBe(GROQ_VISION_MAX_TOKENS);
    expect(GROQ_VISION_MAX_TOKENS).toBeLessThan(1000);

    const geminiCfg = {
      getTaskParams: () => Promise.resolve({ temperature: 0, maxTokens: null }), getProvider: jest.fn(() => Promise.resolve({ name: 'gemini', apiKey: 'k', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash', timeoutMs: 1000 })),
      getVisionModel: jest.fn(() => Promise.resolve('gemini-2.5-flash')),
    };
    await new ReceiptOcrService(geminiCfg as never, { create } as never).scan([photo], 'u1');
    const geminiBody = (spy.mock.calls[1] as unknown[])[1] as { max_tokens?: number };
    expect(geminiBody.max_tokens).toBeUndefined();
  });

  it('provider custom báo 429 OTPM "Limit 1000 ... reduce max_tokens" → tự hạ max_tokens và thử lại thành công', async () => {
    const otpmErr = makeAxios429(
      { 'x-should-retry': 'false' },
      { error: { code: 'rate_limit_exceeded', type: 'tokens', message: 'Request too large on output tokens per minute (OTPM): Limit 1000, Requested 2048. Please reduce max_tokens.' } },
    );
    const spy = jest.spyOn(axios, 'post').mockRejectedValueOnce(otpmErr).mockResolvedValueOnce(reply(okSlip));
    const create = jest.fn((doc: Record<string, unknown>) => Promise.resolve({ _id: new Types.ObjectId(), ...doc }));
    const customCfg = {
      getTaskParams: () => Promise.resolve({ temperature: 0, maxTokens: null }), getProvider: jest.fn(() => Promise.resolve({ name: 'custom', apiKey: 'k', baseUrl: 'https://proxy.example.com/v1', model: 'qwen', timeoutMs: 1000 })),
      getVisionModel: jest.fn(() => Promise.resolve('qwen')),
    };

    await expect(new ReceiptOcrService(customCfg as never, { create } as never).scan([photo], 'u1')).resolves.toMatchObject({ documentNo: 'NK-1542' });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(((spy.mock.calls[1] as unknown[])[1] as { max_tokens?: number }).max_tokens).toBe(950);
  });

  it('429 chạm trần theo phút có retry-after ngắn (≤ 10s) → chờ rồi thử lại 1 lần; hết quota ngày hoặc x-should-retry=false → báo 503 ngay', async () => {
    const create = jest.fn((doc: Record<string, unknown>) => Promise.resolve({ _id: new Types.ObjectId(), ...doc }));
    const cfg = {
      getTaskParams: () => Promise.resolve({ temperature: 0, maxTokens: null }), getProvider: jest.fn(() => Promise.resolve({ name: 'groq', apiKey: 'k', baseUrl: 'https://api.groq.com/openai/v1', model: 'm', timeoutMs: 1000 })),
      getVisionModel: jest.fn(() => Promise.resolve('qwen/qwen3.8-27b')),
    };
    const service = new ReceiptOcrService(cfg as never, { create } as never);
    const sleepSpy = jest.spyOn(service as unknown as { sleep: (ms: number) => Promise<void> }, 'sleep').mockResolvedValue();

    const transient429 = makeAxios429({ 'retry-after': '3' }, { error: { code: 'rate_limit_exceeded', type: 'tokens', message: 'Rate limit reached, try again in 3s' } });
    const spy = jest.spyOn(axios, 'post').mockRejectedValueOnce(transient429).mockResolvedValueOnce(reply(okSlip));
    await expect(service.scan([photo], 'u1')).resolves.toMatchObject({ documentNo: 'NK-1542' });
    expect(sleepSpy).toHaveBeenCalledWith(3150);
    expect(spy).toHaveBeenCalledTimes(2);

    sleepSpy.mockClear();
    const dailyQuota429 = makeAxios429({ 'retry-after': '1800' }, { error: { code: 'rate_limit_exceeded', type: 'requests', message: 'Daily limit reached' } });
    spy.mockRejectedValueOnce(dailyQuota429);
    await expect(service.scan([photo], 'u1')).rejects.toMatchObject({ errorCode: E.OCR_FAILED, status: 503 });
    expect(sleepSpy).not.toHaveBeenCalled();
  });

  it('describeAiError ghi đủ code, type, retry và message của provider nhưng không lộ API key', () => {
    const err = makeAxios429(
      { 'x-ratelimit-reset-tokens': '4.5s' },
      { error: { code: 'rate_limit_exceeded', type: 'tokens', message: 'Request too large on OTPM: Limit 1000, Requested 2048.' } },
    );
    const text = describeAiError(err);
    expect(text).toBe('HTTP 429 (code=rate_limit_exceeded, type=tokens, retry=4.5s) — Request too large on OTPM: Limit 1000, Requested 2048.');
    expect(text).not.toContain('SUPER_SECRET_KEY');
  });
});
