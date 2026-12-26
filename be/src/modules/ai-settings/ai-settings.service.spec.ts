import axios from 'axios';
import * as bcrypt from 'bcrypt';
import { Types } from 'mongoose';
import { AiSettingsService, parseModelIds } from './ai-settings.service';


const ENV_PROVIDER = { name: 'groq', apiKey: 'env-key', baseUrl: 'https://env.test/v1', model: 'env-model', timeoutMs: 20000 };

describe('AiSettingsService', () => {
  let stored: Record<string, unknown> | null;
  let service: AiSettingsService;
  let activity: { create: jest.Mock };
  let userPasswordHash: string | undefined;
  const actor = new Types.ObjectId().toHexString();

  beforeAll(() => {
    process.env.TOKEN_ENCRYPTION_KEY = 'a'.repeat(64);
    userPasswordHash = bcrypt.hashSync('dung-mat-khau', 4);
  });

  function make(envProvider: typeof ENV_PROVIDER | null = ENV_PROVIDER): AiSettingsService {
    const config = {
      get: (key: string): unknown => (key === 'ai.provider' ? envProvider : key === 'ai.visionModel' ? 'env-vision' : undefined),
    };
    const model = {
      findOne: () => ({ select: () => ({ lean: () => Promise.resolve(stored) }) }),
      updateOne: jest.fn((_f: unknown, update: { $set: Record<string, unknown> }) => {
        stored = { ...(stored ?? {}), ...update.$set, updatedAt: new Date() };
        return Promise.resolve({});
      }),
    };
    activity = { create: jest.fn().mockResolvedValue({}) };
    const users = {
      findById: () => ({ select: () => ({ lean: () => Promise.resolve({ password: userPasswordHash }) }) }),
    };
    return new AiSettingsService(config as never, model as never, activity as never, users as never);
  }

  beforeEach(() => {
    stored = null;
    service = make();
  });

  it('dùng .env khi chưa lưu gì trên web', async () => {
    expect(await service.getProvider()).toEqual(ENV_PROVIDER);
    expect(await service.getVisionModel()).toBe('env-vision');
    const view = await service.view();
    expect(view.source).toBe('env');
    expect(view.hasApiKey).toBe(true);
    expect(view.apiKeyLast4).toBeNull();
  });

  it('không có gì cả → AI tắt', async () => {
    service = make(null);
    expect(await service.getProvider()).toBeNull();
    expect((await service.view()).source).toBe('none');
  });

  it('lưu key trên web: mã hoá khi lưu, chỉ trả 4 ký tự cuối, và ghi đè .env', async () => {
    const view = await service.update({ provider: 'openai', api_key: 'sk-test-1234' }, actor);
    expect(stored?.api_key_enc).not.toContain('sk-test');
    expect(view).toMatchObject({ source: 'db', provider: 'openai', apiKeyLast4: '1234', hasApiKey: true });
    expect(view.baseUrl).toBe('https://api.openai.com/v1');
    expect(view.model).toBe('gpt-4.1-mini');
    expect(JSON.stringify(view)).not.toContain('sk-test');
    expect(await service.getProvider()).toMatchObject({ name: 'openai', apiKey: 'sk-test-1234', model: 'gpt-4.1-mini' });
    expect(await service.getVisionModel()).toBe('gpt-4.1-mini');
  });

  it('không gửi api_key thì giữ key cũ; đổi model giữ nguyên nhà cung cấp', async () => {
    await service.update({ provider: 'gemini', api_key: 'gem-key-9999' }, actor);
    const view = await service.update({ model: 'gemini-2.5-pro', vision_model: 'gemini-2.5-flash' }, actor);
    expect(view).toMatchObject({ provider: 'gemini', model: 'gemini-2.5-pro', visionModel: 'gemini-2.5-flash', apiKeyLast4: '9999' });
  });

  it('07/12/2026 (10.4) — công tắc "bắt buộc thử đọc AI": mặc định tắt; bật thì giữ khi đổi trường khác', async () => {
    expect(await service.isReceiptOcrRequired()).toBe(false);
    expect((await service.view()).requireReceiptOcr).toBe(false);
    await service.update({ require_receipt_ocr: true }, actor);
    expect(await service.isReceiptOcrRequired()).toBe(true);
    const view = await service.update({ model: 'llama-x' }, actor);
    expect(view.requireReceiptOcr).toBe(true);
    expect(activity.create).toHaveBeenCalledWith(expect.objectContaining({ summary: expect.stringContaining('bật bắt buộc đọc phiếu AI') as string }));
  });

  it('xoá key (null) → quay về .env', async () => {
    await service.update({ provider: 'openai', api_key: 'sk-x-0000' }, actor);
    const view = await service.update({ api_key: null }, actor);
    expect(view.source).toBe('env');
    expect(await service.getProvider()).toEqual(ENV_PROVIDER);
  });

  it('nhà cung cấp tự nhập bắt buộc có URL', async () => {
    await expect(service.update({ provider: 'custom', model: 'm' }, actor)).rejects.toMatchObject({
      response: expect.objectContaining({ error_code: 'AI_BASE_URL_REQUIRED' }) as unknown,
    });
  });

  it('kiểm tra kết nối: dùng key đang nhập, trả danh sách model và báo model có tồn tại', async () => {
    const get = jest.spyOn(axios, 'get').mockResolvedValueOnce({ data: { data: [{ id: 'models/b' }, { id: 'a' }] } });
    const result = await service.test({ provider: 'gemini', api_key: 'typed', model: 'b' });
    expect(get).toHaveBeenCalledWith(
      'https://generativelanguage.googleapis.com/v1beta/openai/models',
      expect.objectContaining({ headers: { Authorization: 'Bearer typed' } }),
    );
    expect(result).toMatchObject({ ok: true, models: ['a', 'b'], modelFound: true, error: null });
  });

  it('kiểm tra kết nối thất bại không ném lỗi, trả lý do dễ hiểu', async () => {
    const err = Object.assign(new Error('401'), { isAxiosError: true, response: { status: 401 } });
    jest.spyOn(axios, 'get').mockRejectedValueOnce(err);
    const result = await service.test({});
    expect(result).toMatchObject({ ok: false, error: 'API key sai hoặc không có quyền.' });
  });
});

describe('AiSettingsService.revealKey', () => {
  const actor = new Types.ObjectId().toHexString();
  const hash = bcrypt.hashSync('dung-mat-khau', 4);

  function make(password: string | undefined, stored: Record<string, unknown> | null): { service: AiSettingsService; logs: jest.Mock } {
    process.env.TOKEN_ENCRYPTION_KEY = 'a'.repeat(64);
    const config = { get: (key: string): unknown => (key === 'ai.provider' ? ENV_PROVIDER : undefined) };
    const model = { findOne: () => ({ select: () => ({ lean: () => Promise.resolve(stored) }) }) };
    const logs = jest.fn().mockResolvedValue({});
    const users = { findById: () => ({ select: () => ({ lean: () => Promise.resolve({ password }) }) }) };
    return { service: new AiSettingsService(config as never, model as never, { create: logs } as never, users as never), logs };
  }

  it('sai mật khẩu → 400 và vẫn ghi log lần thử', async () => {
    const { service, logs } = make(hash, null);
    await expect(service.revealKey({ password: 'sai' }, actor)).rejects.toMatchObject({
      response: expect.objectContaining({ error_code: 'AI_REVEAL_PASSWORD_INVALID' }) as unknown,
    });
    expect(logs).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logs.mock.calls)).toContain('ai_settings.key_reveal_failed');
  });

  it('đúng mật khẩu → trả key .env, log chỉ ghi 4 ký tự cuối', async () => {
    const { service, logs } = make(hash, null);
    await expect(service.revealKey({ password: 'dung-mat-khau' }, actor)).resolves.toEqual({ apiKey: 'env-key', source: 'env' });
    const logged = JSON.stringify(logs.mock.calls);
    expect(logged).toContain('ai_settings.key_revealed');
    expect(logged).toContain('••••-key');
    expect(logged).not.toContain('env-key');
  });

  it('key lưu trên web được ưu tiên hơn .env', async () => {
    const { encryptToken } = jest.requireActual<typeof import('../marketplace-integration/common/utils/token-encryption.util')>(
      '../marketplace-integration/common/utils/token-encryption.util',
    );
    process.env.TOKEN_ENCRYPTION_KEY = 'a'.repeat(64);
    const { service } = make(hash, { api_key_enc: encryptToken('sk-web-7777') });
    await expect(service.revealKey({ password: 'dung-mat-khau' }, actor)).resolves.toEqual({ apiKey: 'sk-web-7777', source: 'db' });
  });

  it('tài khoản Google chưa có mật khẩu → báo đặt mật khẩu trước', async () => {
    const { service } = make(undefined, null);
    await expect(service.revealKey({ password: 'x' }, actor)).rejects.toMatchObject({
      response: expect.objectContaining({ error_code: 'AI_REVEAL_PASSWORD_NOT_SET' }) as unknown,
    });
  });
});

describe('parseModelIds', () => {
  it('bỏ trùng, bỏ tiền tố models/, sắp xếp; body lạ → rỗng', () => {
    expect(parseModelIds({ data: [{ id: 'z' }, { id: 'models/a' }, { id: 'z' }, { foo: 1 }] })).toEqual(['a', 'z']);
    expect(parseModelIds(null)).toEqual([]);
    expect(parseModelIds({ data: 'x' })).toEqual([]);
  });
});

describe('AiSettingsService — tham số theo từng việc (AOFP-765)', () => {
  let stored: Record<string, unknown> | null;
  const actor = new Types.ObjectId().toHexString();

  function make(): AiSettingsService {
    const config = { get: (key: string): unknown => (key === 'ai.provider' ? ENV_PROVIDER : undefined) };
    const model = {
      findOne: () => ({ select: () => ({ lean: () => Promise.resolve(stored) }) }),
      updateOne: jest.fn((_f: unknown, update: { $set: Record<string, unknown> }) => {
        stored = { ...(stored ?? {}), ...update.$set, updatedAt: new Date() };
        return Promise.resolve({});
      }),
    };
    return new AiSettingsService(config as never, model as never, { create: jest.fn() } as never, {} as never);
  }

  beforeEach(() => {
    stored = null;
  });

  it('chưa lưu gì → đúng số viết cứng trước đây', async () => {
    const service = make();
    expect(await service.getTaskParams('packing_guide')).toEqual({ temperature: 0.3, maxTokens: null });
    expect(await service.getTaskParams('choice_explanation')).toEqual({ temperature: 0.2, maxTokens: null });
    expect(await service.getTaskParams('receipt_ocr')).toEqual({ temperature: 0, maxTokens: null });
    const tasks = (await service.view()).tasks;
    expect(tasks.map((t) => t.task)).toEqual(['packing_guide', 'choice_explanation', 'consolidation_rule', 'model_prompt', 'receipt_ocr']);
    expect(tasks.every((t) => !t.customized)).toBe(true);
    expect(tasks.filter((t) => t.machineRead).map((t) => t.task)).toEqual(['consolidation_rule', 'model_prompt', 'receipt_ocr']);
  });

  it('lưu số riêng → lượt gọi sau dùng số mới; gửi lại số mặc định → quay về mặc định', async () => {
    const service = make();
    await service.update({ tasks: [{ task: 'packing_guide', temperature: 0.7, max_tokens: 1000 }] }, actor);
    expect(await service.getTaskParams('packing_guide')).toEqual({ temperature: 0.7, maxTokens: 1000 });
    expect(await service.getTaskParams('choice_explanation')).toEqual({ temperature: 0.2, maxTokens: null });
    expect((await service.view()).tasks[0]).toMatchObject({ temperature: 0.7, maxTokens: 1000, customized: true });

    await service.update({ tasks: [{ task: 'receipt_ocr', temperature: 0, max_tokens: 600 }] }, actor);
    expect(await service.getTaskParams('packing_guide')).toEqual({ temperature: 0.7, maxTokens: 1000 }); // việc không gửi giữ nguyên
    expect(await service.getTaskParams('receipt_ocr')).toEqual({ temperature: 0, maxTokens: 600 });

    await service.update({ tasks: [{ task: 'packing_guide', temperature: 0.3, max_tokens: null }] }, actor);
    expect((stored?.tasks as { task: string }[]).map((t) => t.task)).toEqual(['receipt_ocr']);
  });

  it('AOFP-791 — không còn khoá cứng: việc trả dữ liệu cho máy cũng nhận temperature khác 0, kể cả đọc phiếu', async () => {
    const service = make();
    await service.update({ tasks: [{ task: 'consolidation_rule', temperature: 0.4 }, { task: 'receipt_ocr', temperature: 0.2 }] }, actor);
    expect(await service.getTaskParams('consolidation_rule')).toEqual({ temperature: 0.4, maxTokens: null });
    expect(await service.getTaskParams('receipt_ocr')).toEqual({ temperature: 0.2, maxTokens: null });
    expect((await service.view()).tasks[2]).toMatchObject({ machineRead: true, temperature: 0.4, customized: true });

    await service.update({ tasks: [{ task: 'consolidation_rule', temperature: 0 }, { task: 'receipt_ocr', temperature: 0 }] }, actor);
    expect(stored?.tasks).toEqual([]); // về 0 = về mặc định, bỏ dòng
  });

  it('chạy thử gửi prompt thật của việc đã đăng ký + khung JSON + tham số đang nhập, không lưu gì, đọc được bị cắt + số token', async () => {
    const service = make();
    const messages = [{ role: 'system', content: 'prompt thật' }, { role: 'user', content: 'ca mẫu' }];
    service.registerTry('packing_guide', () => Promise.resolve({ messages, schemaName: 'packing_guide', schema: { type: 'object' } }));
    const post = jest.spyOn(axios, 'post').mockResolvedValueOnce({
      data: { choices: [{ message: { content: 'Bước 1…' }, finish_reason: 'length' }], usage: { prompt_tokens: 40, completion_tokens: 200 } },
    });
    const result = await service.tryTask('packing_guide', { temperature: 0.9, max_tokens: 200 });
    expect(post.mock.calls[0]?.[1]).toMatchObject({
      model: 'env-model',
      temperature: 0.9,
      max_tokens: 200,
      messages,
      response_format: { type: 'json_schema', json_schema: { name: 'packing_guide', strict: true, schema: { type: 'object' } } },
    });
    expect(result).toMatchObject({ ok: true, content: 'Bước 1…', finishReason: 'length', promptTokens: 40, completionTokens: 200, error: null });
    expect(stored).toBeNull();
    await expect(service.tryTask('receipt_ocr', { temperature: 0 })).rejects.toMatchObject({
      response: expect.objectContaining({ error_code: 'AI_TASK_TRY_UNSUPPORTED' }) as unknown,
    });
  });

  it('AOFP-837 — minh hoạ temperature: hỏi cùng một câu 3 lần ở 0 và 3 lần ở 1, trả câu trả lời theo từng mức; một lượt lỗi → ok:false', async () => {
    const service = make();
    const post = jest.spyOn(axios, 'post').mockImplementation((_url, body) => {
      const { temperature } = body as { temperature: number };
      return Promise.resolve({ data: { choices: [{ message: { content: temperature === 0 ? ' Packy ' : `Tên ${String(post.mock.calls.length)}` } }] } });
    });
    post.mockClear(); // spy dùng chung với test trước, bỏ các lượt gọi cũ
    const result = await service.temperatureDemo();
    expect(post.mock.calls.map((c) => (c[1] as { temperature: number }).temperature).sort()).toEqual([0, 0, 0, 1, 1, 1]);
    expect(post.mock.calls[0]?.[1]).toMatchObject({ model: 'env-model', messages: [{ role: 'user', content: result.prompt }] });
    expect(post.mock.calls[0]?.[1]).not.toHaveProperty('response_format');
    expect(result.ok).toBe(true);
    expect(result.runs[0]).toEqual({ temperature: 0, outputs: ['Packy', 'Packy', 'Packy'] });
    expect(new Set(result.runs[1]?.outputs).size).toBe(3);
    expect(stored).toBeNull();

    post.mockRejectedValue(Object.assign(new Error('429'), { isAxiosError: true, response: { status: 429 } }));
    expect(await service.temperatureDemo()).toMatchObject({ ok: false, runs: [], error: 'Nhà cung cấp đang giới hạn số lần gọi, thử lại sau.' });
    post.mockRestore();
  });

  it('chạy thử: model không nhận json_schema (HTTP 400) → gửi lại json_object, như lượt gọi thật', async () => {
    const service = make();
    service.registerTry('choice_explanation', () => Promise.resolve({ messages: [], schemaName: 'choice_explanation', schema: {} }));
    const badRequest = Object.assign(new Error('400'), { isAxiosError: true, response: { status: 400 } });
    const post = jest
      .spyOn(axios, 'post')
      .mockRejectedValueOnce(badRequest)
      .mockResolvedValueOnce({ data: { choices: [{ message: { content: '{}' }, finish_reason: 'stop' }] } });
    const result = await service.tryTask('choice_explanation', { temperature: 0.2 });
    expect(post.mock.calls.at(-1)?.[1]).toMatchObject({ response_format: { type: 'json_object' } }); // spy dùng chung giữa các test
    expect(result).toMatchObject({ ok: true, content: '{}', finishReason: 'stop' });
  });

  it('chạy thử: Groq từ chối JSON dở dang vì max_tokens thấp (400 json_validate_failed) → báo câu bị bỏ kèm phần đã viết, không gửi lại', async () => {
    const service = make();
    service.registerTry('packing_guide', () => Promise.resolve({ messages: [], schemaName: 'packing_guide', schema: {} }));
    const rejected = Object.assign(new Error('400'), {
      isAxiosError: true,
      response: { status: 400, data: { error: { code: 'json_validate_failed', failed_generation: '{"summary":"Dùng thù' } } },
    });
    const post = jest.spyOn(axios, 'post').mockRejectedValueOnce(rejected);
    const before = post.mock.calls.length;
    const result = await service.tryTask('packing_guide', { temperature: 0.3, max_tokens: 200 });
    expect(result).toMatchObject({ ok: true, content: '{"summary":"Dùng thù', finishReason: 'invalid_json', error: null });
    expect(post.mock.calls.length - before).toBe(1);
  });
});
