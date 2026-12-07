import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CheckoutDto, RegisterCustomerDto, ShippingAddressDto, normalizeVnPhone } from './storefront.dto';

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

  it('07/12/2026 — SĐT dạng +84 / 84 / có dấu cách, chấm → tự đổi về 0xxxxxxxxx (đăng ký và địa chỉ giao hàng)', async () => {
    expect(normalizeVnPhone('+84 912 345 678')).toBe('0912345678');
    expect(normalizeVnPhone('84912345678')).toBe('0912345678');
    expect(normalizeVnPhone('0912.345.678')).toBe('0912345678');
    expect(normalizeVnPhone('+1 555 0100')).toBe('+15550100'); // không phải số VN → để luật mẫu báo lỗi
    expect(await messages(RegisterCustomerDto, { ...reg, phone: '+84 912 345 678' })).toEqual([]);
    expect(plainToInstance(RegisterCustomerDto, { ...reg, phone: '+84 912 345 678' }).phone).toBe('0912345678');
    expect(plainToInstance(ShippingAddressDto, { phone: '(+84) 912-345-678' }).phone).toBe('0912345678');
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
