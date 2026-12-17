import axios from 'axios';
import { ProofPhotosService } from './proof-photos.service';
import { PROOF_PHOTO_ERROR_CODES as E } from './proof-photos.errors';
import { MAX_PROOF_PHOTO_BYTES } from './proof-photo.util';

jest.mock('axios');
const mockedAxios = jest.mocked(axios);

describe('ProofPhotosService.upload', () => {
  const env = { ...process.env };
  const jpeg = (): { buffer: Buffer; size: number } => {
    const buffer = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    return { buffer, size: buffer.length };
  };
  let service: ProofPhotosService;

  beforeEach(() => {
    process.env = { ...env, CLOUDINARY_CLOUD_NAME: 'demo', CLOUDINARY_API_KEY: 'key-1', CLOUDINARY_API_SECRET: 'secret-1' };
    service = new ProofPhotosService();
    mockedAxios.post.mockReset();
    mockedAxios.isAxiosError.mockReturnValue(false);
  });

  afterAll(() => {
    process.env = env;
  });

  it('chưa cấu hình Cloudinary → 503 PROOF_PHOTO_NOT_CONFIGURED', async () => {
    delete process.env.CLOUDINARY_API_SECRET;
    await expect(service.upload([jpeg()])).rejects.toMatchObject({ errorCode: E.NOT_CONFIGURED });
  });

  it('kiểm số ảnh, dung lượng, định dạng trước khi gửi', async () => {
    await expect(service.upload([])).rejects.toMatchObject({ errorCode: E.NO_FILE });
    await expect(service.upload([jpeg(), jpeg(), jpeg(), jpeg()])).rejects.toMatchObject({ errorCode: E.TOO_MANY });
    await expect(service.upload([{ buffer: jpeg().buffer, size: MAX_PROOF_PHOTO_BYTES + 1 }])).rejects.toMatchObject({ errorCode: E.TOO_LARGE });
    const pdf = Buffer.from('%PDF-1.7', 'ascii');
    await expect(service.upload([{ buffer: pdf, size: pdf.length }])).rejects.toMatchObject({ errorCode: E.INVALID_TYPE });
    expect(mockedAxios.post.mock.calls).toHaveLength(0);
  });

  it('gửi có chữ ký vào đúng thư mục, không gửi API secret, trả URL', async () => {
    mockedAxios.post.mockResolvedValue({
      data: { secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/a.jpg', public_id: 'optipack/proof/a', width: 800, height: 600, bytes: 1234 },
    });
    const photos = await service.upload([jpeg()]);
    expect(photos).toEqual([{ url: 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/a.jpg', publicId: 'optipack/proof/a', width: 800, height: 600, bytes: 1234 }]);
    const [url, form] = mockedAxios.post.mock.calls[0] as [string, FormData];
    expect(url).toBe('https://api.cloudinary.com/v1_1/demo/image/upload');
    expect(form.get('folder')).toBe('optipack/proof');
    expect(form.get('api_key')).toBe('key-1');
    expect(form.get('signature')).toMatch(/^[0-9a-f]{40}$/);
    // Gửi đúng số byte của ảnh, không phình vì base64.
    const sent = form.get('file') as File;
    expect(sent.type).toBe('image/jpeg');
    expect(Buffer.from(await sent.arrayBuffer())).toEqual(jpeg().buffer);
    expect([...form.values()]).not.toContain('secret-1');
  });

  it('phiếu NCC nhận PDF (gửi application/pdf, lưu JPG); ảnh bằng chứng vẫn chặn PDF', async () => {
    mockedAxios.post.mockResolvedValue({
      data: { secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/optipack/receipts/a.jpg', public_id: 'optipack/receipts/a' },
    });
    const pdf = Buffer.from('%PDF-1.7 ...', 'ascii');
    await service.upload([{ buffer: pdf, size: pdf.length }], 'optipack/receipts');
    const form = (mockedAxios.post.mock.calls[0] as [string, FormData])[1];
    expect((form.get('file') as File).type).toBe('application/pdf');
    expect(form.get('format')).toBe('jpg');
    await expect(service.upload([{ buffer: pdf, size: pdf.length }], 'optipack/proof')).rejects.toMatchObject({ errorCode: E.INVALID_TYPE });
  });

  it('Cloudinary treo một lần → gửi lại cùng public_id, vẫn trả ảnh', async () => {
    mockedAxios.post.mockRejectedValueOnce(new Error('timeout of 12000ms exceeded')).mockResolvedValueOnce({
      data: { secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/a.jpg', public_id: 'optipack/proof/a' },
    });
    await expect(service.upload([jpeg()])).resolves.toHaveLength(1);
    const ids = mockedAxios.post.mock.calls.map((call) => (call[1] as FormData).get('public_id'));
    expect(ids).toEqual([expect.stringMatching(/^[0-9a-f]{20}$/), ids[0]]);
  });

  it('không kết nối được cả 2 lần → 503 PROOF_PHOTO_UPLOAD_FAILED', async () => {
    mockedAxios.post.mockRejectedValue(new Error('network'));
    await expect(service.upload([jpeg()])).rejects.toMatchObject({ errorCode: E.UPLOAD_FAILED, status: 503 });
    expect(mockedAxios.post.mock.calls).toHaveLength(2);
  });

  it('Cloudinary từ chối ảnh → không gửi lại', async () => {
    mockedAxios.isAxiosError.mockReturnValue(true);
    mockedAxios.post.mockRejectedValue(Object.assign(new Error('400'), { response: { status: 400, data: {} } }));
    await expect(service.upload([jpeg()])).rejects.toMatchObject({ errorCode: E.UPLOAD_FAILED });
    expect(mockedAxios.post.mock.calls).toHaveLength(1);
  });
});

describe('ProofPhotosService.listRecent', () => {
  const env = { ...process.env };
  const own = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/receipts/a.jpg';

  beforeEach(() => {
    process.env = { ...env, CLOUDINARY_CLOUD_NAME: 'demo', CLOUDINARY_API_KEY: 'key-1', CLOUDINARY_API_SECRET: 'secret-1' };
    mockedAxios.post.mockReset();
    mockedAxios.isAxiosError.mockReturnValue(false);
  });

  afterAll(() => {
    process.env = env;
  });

  it('tìm đúng thư mục, mới nhất trước, chỉ trả URL của cloud + thư mục mình, kèm nextCursor', async () => {
    mockedAxios.post.mockResolvedValue({
      data: {
        resources: [
          { secure_url: own, created_at: '2026-11-16T03:00:00Z', width: 1240, height: 1000 },
          { secure_url: 'https://res.cloudinary.com/other/image/upload/v1/optipack/receipts/x.jpg' },
          { secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/y.jpg' },
        ],
        next_cursor: 'abc123',
      },
    });
    const res = await new ProofPhotosService().listRecent('optipack/receipts', 'prev9');
    const [url, body, opts] = mockedAxios.post.mock.calls[0] as [string, Record<string, unknown>, { auth: unknown }];
    expect(url).toBe('https://api.cloudinary.com/v1_1/demo/resources/search');
    expect(body).toMatchObject({ expression: 'resource_type:image AND public_id:optipack/receipts/*', sort_by: [{ created_at: 'desc' }], next_cursor: 'prev9' });
    expect(opts.auth).toEqual({ username: 'key-1', password: 'secret-1' });
    expect(res).toEqual({ photos: [{ url: own, createdAt: '2026-11-16T03:00:00Z', width: 1240, height: 1000 }], nextCursor: 'abc123' });
  });

  it('thiếu cấu hình → 503; Cloudinary lỗi → 503 PROOF_PHOTO_LIST_FAILED', async () => {
    delete process.env.CLOUDINARY_API_KEY;
    await expect(new ProofPhotosService().listRecent('optipack/receipts')).rejects.toMatchObject({ errorCode: E.NOT_CONFIGURED });
    process.env.CLOUDINARY_API_KEY = 'key-1';
    mockedAxios.post.mockRejectedValue(new Error('boom'));
    await expect(new ProofPhotosService().listRecent('optipack/receipts')).rejects.toMatchObject({ errorCode: E.LIST_FAILED, status: 503 });
  });
});
