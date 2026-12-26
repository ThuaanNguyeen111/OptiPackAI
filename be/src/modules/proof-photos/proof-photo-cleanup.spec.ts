import axios from 'axios';
import { readdirSync, readFileSync } from 'fs';
import { join, resolve } from 'path';
import { ProofPhotosService } from './proof-photos.service';

jest.mock('axios');
const mockedAxios = jest.mocked(axios);

interface Row {
  _id: string;
  url: string;
  public_id: string;
  created_at: Date;
}

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-06T20:00:00.000Z');
const base = 'https://res.cloudinary.com/demo/image/upload/v1733/optipack/proof/';

/** Model giả `proof_photo_uploads` + `db.collection(...).distinct` cho các bảng đang giữ URL ảnh minh chứng. */
function build(rows: Row[], referenced: Record<string, string[]> = {}): { service: ProofPhotosService; fields: string[] } {
  const fields: string[] = [];
  const matches = (r: Row, f: Record<string, unknown>): boolean =>
    Object.entries(f).every(([k, v]) => {
      const val = (r as unknown as Record<string, unknown>)[k];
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
    deleteOne: (f: Record<string, unknown>) => {
      const i = rows.findIndex((r) => matches(r, f));
      if (i >= 0) rows.splice(i, 1);
      return Promise.resolve({});
    },
    updateOne: (_f: unknown, u: { $setOnInsert: Row }) => {
      rows.push(u.$setOnInsert);
      return { catch: () => Promise.resolve({}) };
    },
    db: {
      collection: (name: string) => ({
        distinct: (field: string, f: Record<string, { $in: string[] }>) => {
          fields.push(`${name}.${field}`);
          const inList = Object.values(f)[0]?.$in ?? [];
          return Promise.resolve((referenced[`${name}.${field}`] ?? []).filter((u) => inList.includes(u)));
        },
      }),
    },
  };
  return { service: new ProofPhotosService(undefined, model as never), fields };
}

const row = (name: string, ageDays: number): Row => ({
  _id: name,
  url: `${base}${name}.jpg`,
  public_id: `optipack/proof/${name}`,
  created_at: new Date(NOW.getTime() - ageDays * DAY),
});

describe('Dọn ảnh minh chứng rác (optipack/proof) — 06/12/2026', () => {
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

  it('xoá ảnh quá 7 ngày không gắn thao tác nào; ảnh mới hơn giữ nguyên', async () => {
    const rows = [row('old', 8), row('fresh', 2)];
    const { service } = build(rows);
    const r = await service.cleanupUnusedProofPhotos(NOW);
    expect(r).toEqual({ checked: 1, deleted: 1, skippedReferenced: 0, failed: 0 });
    expect(mockedAxios.post.mock.calls).toHaveLength(1);
    const body = String(mockedAxios.post.mock.calls[0]?.[1]);
    expect(body).toContain('public_id=optipack%2Fproof%2Fold');
    expect(rows.map((x) => x.url)).toEqual([`${base}fresh.jpg`]);
  });

  it('ảnh đang dùng (ảnh niêm phong kiện) → giữ ảnh, chỉ thôi theo dõi', async () => {
    const used = row('seal', 9);
    const rows = [used];
    const { service, fields } = build(rows, { 'packing_plans.parcels.seal_photo_urls': [used.url] });
    const r = await service.cleanupUnusedProofPhotos(NOW);
    expect(r).toEqual({ checked: 1, deleted: 0, skippedReferenced: 1, failed: 0 });
    expect(mockedAxios.post.mock.calls).toHaveLength(0);
    expect(rows).toHaveLength(0);
    expect(fields).toEqual(
      expect.arrayContaining([
        'packing_plans.parcels.seal_photo_urls',
        'packing_plans.issues.photo_urls',
        'packing_plans.activity.photo_urls',
        'shipment_events.photo_urls',
        'return_requests.inspection_photo_urls',
        'activity_logs.photo_urls',
      ]),
    );
  });

  it('26/12/2026 — ảnh báo hàng hỏng (sổ hoạt động) quá 7 ngày → giữ ảnh', async () => {
    const damaged = row('damaged', 9);
    const { service } = build([damaged], { 'activity_logs.photo_urls': [damaged.url] });
    const r = await service.cleanupUnusedProofPhotos(NOW);
    expect(r).toEqual({ checked: 1, deleted: 0, skippedReferenced: 1, failed: 0 });
    expect(mockedAxios.post.mock.calls).toHaveLength(0);
  });

  /**
   * Test hỏng ở đây nghĩa là vừa có nơi MỚI lưu ảnh. Phải thêm nơi đó vào `referencedProofPhotoUrls`
   * (hoặc `referencedReceiptPhotoUrls` nếu là ảnh phiếu NCC) rồi mới thêm vào danh sách dưới,
   * nếu không ảnh sẽ bị xoá sau 7 ngày.
   */
  it('danh sách trường *photo_urls trong schema không đổi mà chưa xét việc dọn ảnh', () => {
    const root = resolve(__dirname, '..');
    const found = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.schema.ts'))
      .flatMap((f) =>
        [...readFileSync(join(root, f), 'utf8').matchAll(/^\s*(?:@Prop\(.*\)\s*)?(\w*photo_urls)[?!]?:/gm)].map(
          (m) => `${f.split(/[\\/]/).pop() ?? f}:${m[1] ?? ''}`,
        ),
      );
    expect([...new Set(found)].sort()).toEqual([
      'activity-log.schema.ts:photo_urls',
      'packaging-movement.schema.ts:document_photo_urls',
      'packing-plan.schema.ts:photo_urls',
      'packing-plan.schema.ts:seal_photo_urls',
      'receipt-ocr-attempt.schema.ts:photo_urls',
      'receipt-ocr-scan.schema.ts:photo_urls',
      'return-request.schema.ts:inspection_photo_urls',
      'shipment-event.schema.ts:photo_urls',
      'stock-receipt.schema.ts:document_photo_urls',
      'stock-receipt.schema.ts:previous_photo_urls',
    ]);
  });

  it('Cloudinary lỗi → trả bản ghi lại để lượt sau thử tiếp', async () => {
    mockedAxios.post.mockRejectedValue(new Error('timeout'));
    const rows = [row('x', 10)];
    const { service } = build(rows);
    const r = await service.cleanupUnusedProofPhotos(NOW);
    expect(r.failed).toBe(1);
    expect(rows.map((x) => x.url)).toEqual([`${base}x.jpg`]);
  });

  it('chưa cấu hình Cloudinary → không làm gì', async () => {
    process.env = { ...env, CLOUDINARY_CLOUD_NAME: '', CLOUDINARY_API_KEY: '', CLOUDINARY_API_SECRET: '' };
    const { service } = build([row('x', 10)]);
    await expect(service.cleanupUnusedProofPhotos(NOW)).resolves.toEqual({ checked: 0, deleted: 0, skippedReferenced: 0, failed: 0 });
  });
});
