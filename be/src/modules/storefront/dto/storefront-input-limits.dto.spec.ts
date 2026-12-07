import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CheckoutDto, RegisterCustomerDto } from './storefront.dto';

/** 07/12/2026 (rà nhập bậy 10.13) — giới hạn độ dài + SĐT đăng ký khách AURELLE. */
describe('Storefront DTO — giới hạn nhập', () => {
  const messages = async (cls: new () => object, body: Record<string, unknown>): Promise<string[]> => {
    const flat = (errs: Awaited<ReturnType<typeof validate>>): string[] =>
      errs.flatMap((e) => [...Object.values(e.constraints ?? {}), ...flat(e.children ?? [])]);
    return flat(await validate(plainToInstance(cls, body)));
  };
  const reg = { name: 'Nguyễn Thị Lan', email: 'lan@example.com', password: 'matkhau123' };

  it('đăng ký: SĐT bỏ trống, chuỗi rỗng hoặc đúng 10 số → hợp lệ', async () => {
    expect(await messages(RegisterCustomerDto, reg)).toEqual([]);
    expect(await messages(RegisterCustomerDto, { ...reg, phone: '' })).toEqual([]);
    expect(await messages(RegisterCustomerDto, { ...reg, phone: '0912345678' })).toEqual([]);
  });

  it('đăng ký: SĐT "abc123" hoặc 9 số → lỗi; tên 50.000 ký tự → lỗi', async () => {
    const phoneErr = 'Số điện thoại phải gồm 10 số và bắt đầu bằng 0 (VD 0912345678).';
    expect(await messages(RegisterCustomerDto, { ...reg, phone: 'abc123' })).toEqual([phoneErr]);
    expect(await messages(RegisterCustomerDto, { ...reg, phone: '091234567' })).toEqual([phoneErr]);
    expect(await messages(RegisterCustomerDto, { ...reg, name: 'a'.repeat(50_000) })).toEqual(['Họ tên tối đa 100 ký tự.']);
  });

  it('checkout: ghi chú 501 ký tự, tỉnh 101, phường 121 ký tự → 3 lỗi', async () => {
    const body = {
      items: [{ variant_id: 'v1', quantity: 1 }],
      payment_method: 'cod',
      customer_note: 'x'.repeat(501),
      shipping_address: { recipient_name: 'Lan', phone: '0912345678', province: 'p'.repeat(101), ward: 'w'.repeat(121), address_line: '12 Nguyễn Huệ' },
    };
    expect(await messages(CheckoutDto, body)).toEqual(
      expect.arrayContaining(['Ghi chú giao hàng tối đa 500 ký tự.', 'Tỉnh/thành tối đa 100 ký tự.', 'Phường/xã tối đa 120 ký tự.']),
    );
  });
});
