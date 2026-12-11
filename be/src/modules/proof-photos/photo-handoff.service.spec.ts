import { PhotoHandoffService, HANDOFF_MAX_PHOTOS } from './photo-handoff.service';
import type { RedisCacheService } from '../../common/redis/redis-cache.service';
import type { ProofPhotosService } from './proof-photos.service';

function setup(): { service: PhotoHandoffService; store: Map<string, string> } {
  const store = new Map<string, string>();
  const redis = {
    setTemp: jest.fn((k: string, v: string) => Promise.resolve(void store.set(k, v))),
    getTemp: jest.fn((k: string) => Promise.resolve(store.get(k) ?? null)),
    setTempIfAbsent: jest.fn((k: string, v: string) => Promise.resolve(store.has(k) ? false : (store.set(k, v), true))),
    takeTemp: jest.fn((k: string) => {
      const v = store.get(k) ?? null;
      store.delete(k);
      return Promise.resolve(v);
    }),
  } as unknown as RedisCacheService;
  let n = 0;
  const photos = {
    upload: jest.fn((files: unknown[]) => Promise.resolve(files.map(() => ({ url: `https://img/${String(++n)}.jpg` })))),
  } as unknown as ProofPhotosService;
  return { service: new PhotoHandoffService(redis, photos), store };
}

const file = { buffer: Buffer.from('x'), size: 1 };
const PHONE_A = 'phone-aaaaaaaa';
const PHONE_B = 'phone-bbbbbbbb';

describe('PhotoHandoffService (AOFP-525)', () => {
  it('điện thoại gửi ảnh theo mã, web của người tạo đọc lại được', async () => {
    const { service } = setup();
    const { token, link, qr } = await service.create('u1', 'Kiện 1', 'https://optipack.io.vn/');
    expect(link).toBe(`https://optipack.io.vn/chup-anh/${token}`);
    expect(qr.startsWith('data:image/png;base64,')).toBe(true);

    expect(await service.add(token, PHONE_A, [file, file])).toEqual({ count: 2, max: HANDOFF_MAX_PHOTOS });
    expect((await service.photosFor('u1', token)).urls).toEqual(['https://img/1.jpg', 'https://img/2.jpg']);
    expect(await service.info(token, PHONE_A)).toMatchObject({ label: 'Kiện 1', count: 2 });
  });

  it('người khác và mã sai/hết hạn đều nhận 404', async () => {
    const { service } = setup();
    const { token } = await service.create('u1', '', 'http://localhost:5173');
    await expect(service.photosFor('u2', token)).rejects.toMatchObject({ status: 404 });
    await expect(service.info('khong-co-ma-nay-1234567890', PHONE_A)).rejects.toMatchObject({ status: 404 });
    await expect(service.info('../bad', PHONE_A)).rejects.toMatchObject({ status: 404 });
  });

  it('AOFP-526 — mã nối quét nhận mã vạch theo thứ tự, kể cả mã lặp; không nhận ảnh', async () => {
    const { service } = setup();
    const { token, link } = await service.create('u1', 'Đóng NG-1', 'https://optipack.io.vn', 'scan');
    expect(link).toBe(`https://optipack.io.vn/quet-ma/${token}`);
    await service.addCode(token, PHONE_A, ' SKU-A ');
    await service.addCode(token, PHONE_A, 'SKU-A');
    expect((await service.photosFor('u1', token)).codes).toEqual(['SKU-A', 'SKU-A']);
    expect(await service.info(token, PHONE_A)).toMatchObject({ kind: 'scan', count: 2 });
    await expect(service.add(token, PHONE_A, [file])).rejects.toMatchObject({ status: 404 });
    await expect(service.addCode(token, PHONE_A, '   ')).rejects.toMatchObject({ status: 400 });
  });

  it('mã chụp ảnh không nhận mã vạch', async () => {
    const { service } = setup();
    const { token } = await service.create('u1', '', 'http://x');
    await expect(service.addCode(token, PHONE_A, 'SKU-A')).rejects.toMatchObject({ status: 404 });
  });
});

describe('Ràng buộc điện thoại (AOFP-527)', () => {
  it('1 mã 1 điện thoại: máy mở trước giữ mã, máy thứ 2 nhận 409 cả khi xem lẫn khi gửi', async () => {
    const { service } = setup();
    const { token } = await service.create('u1', 'Kiện 1', 'http://x');
    expect((await service.photosFor('u1', token)).phone_connected).toBe(false);

    await service.info(token, PHONE_A);
    expect((await service.photosFor('u1', token)).phone_connected).toBe(true);
    await expect(service.info(token, PHONE_B)).rejects.toMatchObject({ status: 409 });
    await expect(service.add(token, PHONE_B, [file])).rejects.toMatchObject({ status: 409 });
    // Máy A tải lại trang vẫn dùng tiếp được.
    await expect(service.info(token, PHONE_A)).resolves.toMatchObject({ count: 0 });
    await expect(service.add(token, PHONE_A, [file])).resolves.toMatchObject({ count: 1 });
  });

  it('trang cũ không gửi mã máy → 400 bảo tải lại', async () => {
    const { service } = setup();
    const { token } = await service.create('u1', '', 'http://x');
    await expect(service.info(token, undefined)).rejects.toMatchObject({ status: 400 });
    await expect(service.add(token, 'x', [file])).rejects.toMatchObject({ status: 400 });
  });

  it('giới hạn theo số chỗ ảnh còn trống của kiện; chặn trước khi tải lên', async () => {
    const { service } = setup();
    const { token } = await service.create('u1', 'Kiện 1', 'http://x', 'photo', 2);
    expect(await service.info(token, PHONE_A)).toMatchObject({ max: 2 });
    await service.add(token, PHONE_A, [file, file]);
    await expect(service.add(token, PHONE_A, [file])).rejects.toMatchObject({ status: 400 });
    // max ngoài khoảng bị kẹp về 1..10
    const big = await service.create('u1', '', 'http://x', 'photo', 99);
    expect(await service.info(big.token, PHONE_A)).toMatchObject({ max: HANDOFF_MAX_PHOTOS });
  });

  it('điện thoại biết máy tính đã nhận bao nhiêu ảnh', async () => {
    const { service } = setup();
    const { token } = await service.create('u1', '', 'http://x');
    await service.add(token, PHONE_A, [file, file]);
    expect(await service.info(token, PHONE_A)).toMatchObject({ count: 2, received: 0 });
    await service.photosFor('u1', token);
    expect(await service.info(token, PHONE_A)).toMatchObject({ count: 2, received: 2 });
  });

  it('web đóng mã: điện thoại nhận 404; người khác không đóng được', async () => {
    const { service, store } = setup();
    const { token } = await service.create('u1', '', 'http://x');
    await service.info(token, PHONE_A);
    await service.revoke('u2', token);
    await expect(service.info(token, PHONE_A)).resolves.toBeTruthy();
    await service.revoke('u1', token);
    await expect(service.info(token, PHONE_A)).rejects.toMatchObject({ status: 404 });
    expect([...store.keys()].filter((k) => k.includes(token))).toEqual([]);
  });
});

describe('Bảng cần quét cho điện thoại (AOFP-534)', () => {
  it('web của người tạo gửi bảng, điện thoại đọc qua info; người khác và mã chụp ảnh bị từ chối; đóng mã xoá bảng', async () => {
    const { service, store } = setup();
    const { token } = await service.create('u1', 'Lấy NG-1', 'http://x', 'scan');
    expect(await service.info(token, PHONE_A)).toMatchObject({ board: null });

    const board = { note: { text: 'Đã lấy 1 × A', tone: 'success' as const }, action: { code: 'OPTIPACK:X', label: 'Hoàn tất' }, items: [{ title: 'A', done: 1, total: 1, active: true }] };
    await service.setBoard('u1', token, board);
    expect((await service.info(token, PHONE_A)).board).toEqual(board);

    await expect(service.setBoard('u2', token, board)).rejects.toMatchObject({ status: 404 });
    const photo = await service.create('u1', '', 'http://x');
    await expect(service.setBoard('u1', photo.token, board)).rejects.toMatchObject({ status: 404 });

    await service.revoke('u1', token);
    expect([...store.keys()].filter((k) => k.includes(token))).toEqual([]);
  });
});
