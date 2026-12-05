import axios from 'axios';
import { ProofPhotosService, UNUSED_RECEIPT_PHOTO_DAYS } from './proof-photos.service';
import { publicIdFromUrl } from './proof-photo.util';

jest.mock('axios');
const mockedAxios = jest.mocked(axios);

interface Row {
  _id: string;
  url: string;
  md5: string | null;
  public_id: string | null;
  used_by: { kind: string; ref: string; at: Date } | null;
  created_at: Date;
}

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-05T20:00:00.000Z');
const base = 'https://res.cloudinary.com/demo/image/upload/v1733/optipack/receipts/';

/** Model giả `receipt_photos` + `db.collection(...).distinct` cho các bảng đang giữ URL ảnh. */
function build(rows: Row[], referenced: Record<string, string[]> = {}): ProofPhotosService {
  const matches = (r: Row, f: Record<string, unknown>): boolean =>
    Object.entries(f).every(([k, v]) => {
      const val = (r as unknown as Record<string, unknown>)[k];
      if (v && typeof v === 'object' && '$type' in v) return typeof val === 'string';
      if (v && typeof v === 'object' && '$lt' in v) return val instanceof Date && val < (v as { $lt: Date }).$lt;
      return val === v;
    });
  const chain = (result: () => unknown): Record<string, unknown> => {
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'sort', 'limit']) q[m] = (): unknown => q;
    q.lean = (): Promise<unknown> => Promise.resolve(result());
    return q;
  };
  const model = {
    find: (f: Record<string, unknown>) => chain(() => rows.filter((r) => matches(r, f))),
    findOneAndDelete: (f: Record<string, unknown>) =>
      chain(() => {
        const i = rows.findIndex((r) => matches(r, f));
        return i >= 0 ? rows.splice(i, 1)[0] : null;
      }),
    updateOne: (_f: unknown, u: { $setOnInsert: Row }) => {
      rows.push(u.$setOnInsert);
      return Promise.resolve({});
    },
    db: {
      collection: (name: string) => ({
        distinct: (_field: string, f: Record<string, { $in: string[] }>) => {
          const inList = Object.values(f)[0]?.$in ?? [];
          return Promise.resolve((referenced[name] ?? []).filter((u) => inList.includes(u)));
        },
      }),
    },
  };
  return new ProofPhotosService(model as never);
}

const row = (name: string, ageDays: number, extra: Partial<Row> = {}): Row => ({
  _id: name,
  url: `${base}${name}.jpg`,
  md5: 'abc',
  public_id: null,
  used_by: null,
  created_at: new Date(NOW.getTime() - ageDays * DAY),
  ...extra,
});

describe('Dọn ảnh phiếu rác trên Cloudinary (05/12/2026)', () => {
  const env = process.env;
  beforeEach(() => {
    process.env = { ...env, CLOUDINARY_CLOUD_NAME: 'demo', CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 's' };
    mockedAxios.post.mockReset();
    mockedAxios.post.mockResolvedValue({ data: { result: 'ok' } });
    mockedAxios.isAxiosError.mockReturnValue(false);
  });
  afterAll(() => {
    process.env = env;
  });

  it('suy public_id từ URL: bỏ phiên bản và đuôi file; URL lạ / sai thư mục → null', () => {
    expect(publicIdFromUrl(`${base}abc.jpg`, 'demo', 'optipack/receipts')).toBe('optipack/receipts/abc');
    expect(publicIdFromUrl('https://res.cloudinary.com/demo/image/upload/optipack/proof/x.jpg', 'demo', 'optipack/receipts')).toBeNull();
    expect(publicIdFromUrl('https://evil.example/optipack/receipts/x.jpg', 'demo', 'optipack/receipts')).toBeNull();
  });

  it(`chỉ xoá ảnh chưa gắn phiếu và đã quá ${String(UNUSED_RECEIPT_PHOTO_DAYS)} ngày`, async () => {
    const rows = [
      row('old-unused', 8),
      row('new-unused', 2),
      row('old-used', 30, { used_by: { kind: 'stock_receipt', ref: 'R1', at: new Date() } }),
      row('legacy', 30, { md5: null }), // ảnh tải trước AOFP-311 — không đụng tới
    ];
    const result = await build(rows).cleanupUnusedReceiptPhotos(NOW);
    expect(result).toEqual({ checked: 1, deleted: 1, skippedReferenced: 0, failed: 0 });
    expect(rows.map((r) => r._id)).toEqual(['new-unused', 'old-used', 'legacy']);
    expect(mockedAxios.post.mock.calls).toHaveLength(1);
    const [url, body] = mockedAxios.post.mock.calls[0] as [string, string];
    expect(url).toBe('https://api.cloudinary.com/v1_1/demo/image/destroy');
    expect(new URLSearchParams(body).get('public_id')).toBe('optipack/receipts/old-unused');
  });

  it('ảnh còn nằm trong phiếu nhập / sổ vật tư (gắn sót) thì giữ', async () => {
    const rows = [row('in-receipt', 10), row('in-movement', 10)];
    const service = build(rows, {
      stock_receipts: [`${base}in-receipt.jpg`],
      packaging_movements: [`${base}in-movement.jpg`],
    });
    const result = await service.cleanupUnusedReceiptPhotos(NOW);
    expect(result).toEqual({ checked: 2, deleted: 0, skippedReferenced: 2, failed: 0 });
    expect(rows).toHaveLength(2);
    expect(mockedAxios.post.mock.calls).toHaveLength(0);
  });

  it('Cloudinary lỗi → trả bản ghi lại để lượt sau thử tiếp; "not found" coi như đã xoá', async () => {
    const rows = [row('fail', 9, { public_id: 'optipack/receipts/fail' }), row('gone', 9)];
    mockedAxios.post.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce({ data: { result: 'not found' } });
    const result = await build(rows).cleanupUnusedReceiptPhotos(NOW);
    expect(result).toEqual({ checked: 2, deleted: 1, skippedReferenced: 0, failed: 1 });
    expect(rows.map((r) => r.url)).toEqual([`${base}fail.jpg`]);
  });

  it('chưa cấu hình Cloudinary → không làm gì', async () => {
    process.env = { ...env, CLOUDINARY_CLOUD_NAME: '', CLOUDINARY_API_KEY: '', CLOUDINARY_API_SECRET: '' };
    const rows = [row('old-unused', 8)];
    expect(await build(rows).cleanupUnusedReceiptPhotos(NOW)).toEqual({ checked: 0, deleted: 0, skippedReferenced: 0, failed: 0 });
    expect(rows).toHaveLength(1);
  });
});
