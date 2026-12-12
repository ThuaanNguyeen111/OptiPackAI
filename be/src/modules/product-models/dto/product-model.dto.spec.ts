import { ValidationPipe, type ArgumentMetadata } from '@nestjs/common';
import { UploadModelDto } from './product-model.dto';

// Cùng cấu hình pipe toàn cục ở main.ts.
const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
const meta: ArgumentMetadata = { type: 'body', metatype: UploadModelDto };

describe('UploadModelDto — multipart gửi credit là chuỗi JSON', () => {
  it('nhận credit chuỗi JSON (form tải mô hình)', async () => {
    const dto = (await pipe.transform(
      { name: 'Mũ len', kind: 'rigid', credit: JSON.stringify({ type: 'self_made', url: null, license: null }) },
      meta,
    )) as UploadModelDto;
    expect(dto.credit).toMatchObject({ type: 'self_made' });
  });

  it('vẫn kiểm tra giá trị bên trong credit', async () => {
    await expect(
      pipe.transform({ name: 'Mũ len', kind: 'rigid', credit: JSON.stringify({ type: 'stolen', extra: 1 }) }, meta),
    ).rejects.toThrow();
  });
});
