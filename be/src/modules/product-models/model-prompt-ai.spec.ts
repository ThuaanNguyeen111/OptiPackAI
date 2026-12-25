import { Types } from 'mongoose';
import { ModelPromptAiService, parseModelPromptDraft, softGoodsFallback } from './model-prompt-ai.service';

describe('parseModelPromptDraft', () => {
  it('số thứ tự 1-based → chỉ số 0-based; 0 = không khung nào hợp', () => {
    expect(parseModelPromptDraft({ library_index: 2, reason: ' Dáng váy ' }, 3)).toEqual({ index: 1, reason: 'Dáng váy' });
    expect(parseModelPromptDraft({ library_index: 0, reason: 'Không có khung chai' }, 3)).toEqual({ index: null, reason: 'Không có khung chai' });
  });

  it('ngoài thư viện, thiếu trường hoặc sai kiểu → null', () => {
    for (const raw of [{ library_index: 4, reason: 'x' }, { library_index: -1, reason: 'x' }, { library_index: 1.5, reason: 'x' }, { library_index: 1 }, { library_index: null, reason: 'x' }, null]) {
      expect(parseModelPromptDraft(raw, 3)).toBeNull();
    }
  });
});

describe('softGoodsFallback', () => {
  const lib = [
    { name: 'Áo thun (theo loại)', kind: 'garment' as const, category_key: 't_shirt' },
    { name: 'Phụ kiện trong hộp (theo loại)', kind: 'rigid' as const, category_key: 'accessory' },
  ];

  it('hàng mềm (mũ lưỡi trai, dép, khăn) → khung phụ kiện', () => {
    expect(softGoodsFallback('mũ lưỡi trai', lib)).toBe(1);
    expect(softGoodsFallback('Dép quai ngang đen', lib)).toBe(1);
    expect(softGoodsFallback('khăn lụa', lib)).toBe(1);
    expect(softGoodsFallback('mũ bucket', lib)).toBe(1);
    expect(softGoodsFallback('ví da nam', lib)).toBe(1);
  });

  it('chai, lọ, hũ không ép về khung phụ kiện; thư viện thiếu khung phụ kiện thì không đổi', () => {
    expect(softGoodsFallback('lọ serum thuỷ tinh', lib)).toBeNull();
    expect(softGoodsFallback('hũ kem dưỡng', lib)).toBeNull();
    expect(softGoodsFallback('mũ lưỡi trai', lib.slice(0, 1))).toBeNull();
  });
});

describe('softGoodsFallback — khung phụ kiện cụ thể', () => {
  const lib = [
    { name: 'Áo thun (theo loại)', kind: 'garment' as const, category_key: 't_shirt' },
    { name: 'Phụ kiện trong hộp (theo loại)', kind: 'rigid' as const, category_key: 'accessory' },
    { name: 'Mũ lưỡi trai', kind: 'rigid' as const, category_key: null },
    { name: 'Mũ vành / bucket', kind: 'rigid' as const, category_key: null },
    { name: 'Dép / sandal', kind: 'rigid' as const, category_key: null },
  ];

  it('AI không chọn gì hoặc chọn khung chung → khung cụ thể', () => {
    expect(softGoodsFallback('mũ lưỡi trai đẹp', lib, null)).toBe(2);
    expect(softGoodsFallback('mũ lưỡi trai đẹp', lib, 1)).toBe(2);
    expect(softGoodsFallback('mũ bucket kaki', lib, 1)).toBe(3);
    expect(softGoodsFallback('nón cói đi biển', lib, null)).toBe(3);
    expect(softGoodsFallback('Dép quai ngang', lib, 1)).toBe(4);
  });

  it('AI chọn khung khác hợp lý thì giữ; khung chưa có trong thư viện thì về khung chung', () => {
    expect(softGoodsFallback('áo thun in hình mũ', lib, 0)).toBeNull();
    expect(softGoodsFallback('ví da nam', lib, null)).toBe(1);
    expect(softGoodsFallback('ví da nam', lib, 1)).toBeNull();
  });
});

describe('ModelPromptAiService.draft', () => {
  const doc = (name: string, category_key: string | null) => ({ _id: new Types.ObjectId(), name, kind: 'rigid', source: category_key ? 'category' : 'upload', category_key, version: 1, status: 'active', file: { url: `/${name}.glb` }, primitive: null });
  const docs = [doc('Phụ kiện trong hộp', 'accessory'), doc('Mũ lưỡi trai', null)];

  function make(answer: unknown): { svc: ModelPromptAiService; find: jest.Mock } {
    const find = jest.fn(() => ({ sort: () => ({ limit: () => ({ lean: () => ({ exec: () => Promise.resolve([...docs]) }) }) }) }));
    const svc = new ModelPromptAiService({ getTaskParams: () => Promise.resolve({ temperature: 0, maxTokens: null }), getProvider: () => Promise.resolve({ name: 'ai', model: 'm' }) } as never, { find } as never);
    jest.spyOn(svc as unknown as { callProvider: () => Promise<unknown> }, 'callProvider').mockResolvedValue(answer);
    return { svc, find };
  }

  it('mũ → khung mũ dù AI không chọn khung nào; hình đại diện không nằm trong danh sách chọn', async () => {
    const { svc, find } = make({ library_index: 0, reason: 'không có' });
    const r = await svc.draft('mũ lưỡi trai đen');
    expect(r).toMatchObject({ type: 'library', model: { name: 'Mũ lưỡi trai' } });
    expect(find).toHaveBeenCalledWith(expect.objectContaining({ source: { $ne: 'primitive' } }));
  });

  it('chai → báo chưa có khung, không dựng hình', async () => {
    await expect(make({ library_index: 0, reason: 'không có' }).svc.draft('chai serum')).rejects.toMatchObject({ status: 422 });
  });
});
