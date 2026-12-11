import { PhotoHandoffService, HANDOFF_MAX_PHOTOS } from './photo-handoff.service';
import type { RedisCacheService } from '../../common/redis/redis-cache.service';
import type { ProofPhotosService } from './proof-photos.service';

function setup(): { service: PhotoHandoffService; store: Map<string, string> } {
  const store = new Map<string, string>();
  const redis = {
    setTemp: jest.fn((k: string, v: string) => Promise.resolve(void store.set(k, v))),
    getTemp: jest.fn((k: string) => Promise.resolve(store.get(k) ?? null)),
  } as unknown as RedisCacheService;
  let n = 0;
  const photos = {
    upload: jest.fn((files: unknown[]) => Promise.resolve(files.map(() => ({ url: `https://img/${String(++n)}.jpg` })))),
  } as unknown as ProofPhotosService;
  return { service: new PhotoHandoffService(redis, photos), store };
}

const file = { buffer: Buffer.from('x'), size: 1 };

describe('PhotoHandoffService (AOFP-525)', () => {
  it('điện thoại gửi ảnh theo mã, web của người tạo đọc lại được', async () => {
    const { service } = setup();
    const { token, link, qr } = await service.create('u1', 'Kiện 1', 'https://optipack.io.vn/');
    expect(link).toBe(`https://optipack.io.vn/chup-anh/${token}`);
    expect(qr.startsWith('data:image/png;base64,')).toBe(true);

    expect(await service.add(token, [file, file])).toEqual({ count: 2, max: HANDOFF_MAX_PHOTOS });
    expect((await service.photosFor('u1', token)).urls).toEqual(['https://img/1.jpg', 'https://img/2.jpg']);
    expect(await service.info(token)).toMatchObject({ label: 'Kiện 1', count: 2 });
  });

  it('người khác và mã sai/hết hạn đều nhận 404', async () => {
    const { service } = setup();
    const { token } = await service.create('u1', '', 'http://localhost:5173');
    await expect(service.photosFor('u2', token)).rejects.toMatchObject({ status: 404 });
    await expect(service.info('khong-co-ma-nay-1234567890')).rejects.toMatchObject({ status: 404 });
    await expect(service.info('../bad')).rejects.toMatchObject({ status: 404 });
  });

  it('vượt số ảnh tối đa thì chặn trước khi tải lên', async () => {
    const { service } = setup();
    const { token } = await service.create('u1', '', 'http://x');
    for (let i = 0; i < HANDOFF_MAX_PHOTOS; i++) await service.add(token, [file]);
    await expect(service.add(token, [file])).rejects.toMatchObject({ status: 400 });
  });

  it('AOFP-526 — mã nối quét nhận mã vạch theo thứ tự, kể cả mã lặp; không nhận ảnh', async () => {
    const { service } = setup();
    const { token, link } = await service.create('u1', 'Đóng NG-1', 'https://optipack.io.vn', 'scan');
    expect(link).toBe(`https://optipack.io.vn/quet-ma/${token}`);
    await service.addCode(token, ' SKU-A ');
    await service.addCode(token, 'SKU-A');
    expect((await service.photosFor('u1', token)).codes).toEqual(['SKU-A', 'SKU-A']);
    expect(await service.info(token)).toMatchObject({ kind: 'scan', count: 2 });
    await expect(service.add(token, [file])).rejects.toMatchObject({ status: 404 });
    await expect(service.addCode(token, '   ')).rejects.toMatchObject({ status: 400 });
  });

  it('mã chụp ảnh không nhận mã vạch', async () => {
    const { service } = setup();
    const { token } = await service.create('u1', '', 'http://x');
    await expect(service.addCode(token, 'SKU-A')).rejects.toMatchObject({ status: 404 });
  });
});
