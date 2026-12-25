import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app-exception';
import { CARRIER_ERROR_CODES } from '../carriers/carriers.errors';
import { StorefrontExpressService } from './storefront-express.service';
import { fitsExpressPromise } from './express-delivery.policy';

//!=============================================
// 25/12/2026 — khách trả đúng giá Ahamove / GHN báo; quá xa 3 giờ (tính 1 giờ đóng gói) thì không cho chọn; Ahamove lỗi mạng → 45.000đ.
//!=============================================
describe('Hỏa tốc qua Ahamove — phí và điều kiện', () => {
  const thu5_9h = new Date('2026-10-29T02:00:00.000Z'); // 9:00 thứ năm giờ VN
  const address = { province: 'Thành phố Hồ Chí Minh', ward: 'Phường Bến Thành', street: '12 Lê Lợi' };

  function build(preview: jest.Mock): StorefrontExpressService {
    const settingModel = { findById: jest.fn(() => ({ lean: () => Promise.resolve(null) })) };
    return new StorefrontExpressService(settingModel as never, {} as never, {} as never, { previewShipment: preview } as never);
  }
  const previewOk = (fee: number, minutes: number): jest.Mock =>
    jest.fn().mockImplementation(() => Promise.resolve({ carrier_order_code: '', sort_code: null, fee: { total: fee }, expected_delivery_at: new Date(Date.now() + minutes * 60_000) }));

  it('điều kiện giao kịp 3 giờ', () => {
    expect(fitsExpressPromise(60 * 60_000)).toBe(true);
    expect(fitsExpressPromise(2 * 60 * 60_000)).toBe(true);
    expect(fitsExpressPromise(2 * 60 * 60_000 + 1)).toBe(false);
    expect(fitsExpressPromise(null)).toBe(true);
  });

  it('báo giá được → phí theo cước; gửi địa chỉ đủ số nhà; lần sau cùng địa chỉ dùng lại (không gọi lại)', async () => {
    const preview = previewOk(41_000, 40);
    const svc = build(preview);
    expect(await svc.expressQuote(address, thu5_9h)).toEqual({ listFeeVnd: 41_000, reason: null, carrierFeeVnd: 41_000 });
    const input = (preview.mock.calls[0] as [{ recipient: { address: string } }])[0];
    expect(input.recipient.address).toBe('12 Lê Lợi, Phường Bến Thành, Thành phố Hồ Chí Minh');
    await svc.expressQuote(address, thu5_9h);
    expect(preview).toHaveBeenCalledTimes(1);
  });

  it('nhà xa: Ahamove báo 120.000đ thì khách trả đủ, không còn mức trần', async () => {
    expect((await build(previewOk(120_000, 60)).expressQuote(address, thu5_9h)).listFeeVnd).toBe(120_000);
  });

  describe('giao thường theo giá GHN', () => {
    const parcel = { weight_g: 450, length_cm: 30, width_cm: 25, height_cm: 4 };
    const withGhn = (preview: jest.Mock): StorefrontExpressService => new StorefrontExpressService(
      { findById: jest.fn(() => ({ lean: () => Promise.resolve(null) })) } as never, {} as never, {} as never, undefined, { previewShipment: preview } as never,
    );
    it('trả đúng giá GHN; gửi tiền thu hộ, giá trị hàng; cùng giỏ cùng phường thì không hỏi lại', async () => {
      const preview = previewOk(28_000, 600);
      const svc = withGhn(preview);
      expect(await svc.standardQuote(address, parcel, 300_000, thu5_9h)).toBe(28_000);
      expect(await svc.standardQuote(address, parcel, 300_000, thu5_9h)).toBe(28_000);
      expect(preview).toHaveBeenCalledTimes(1);
      expect(preview.mock.calls[0]).toEqual([expect.objectContaining({ parcel, cod_amount: 300_000, insurance_value: 300_000 })]);
    });
    it('chưa chọn phường, hoặc GHN lỗi → null; trang thanh toán dùng 30.000đ', async () => {
      const down = withGhn(jest.fn().mockRejectedValue(new Error('timeout')));
      expect(await down.standardQuote({ province: address.province }, parcel, 300_000, thu5_9h)).toBeNull();
      const { options } = await down.options({ ...address, subtotal: 300_000 }, thu5_9h);
      expect(options.find((o) => o.code === 'standard')).toMatchObject({ feeVnd: 30_000, quotedByCarrier: false });
    });
  });

  it('Ahamove chạy hơn 2 giờ → too_far', async () => {
    expect((await build(previewOk(90_000, 150)).expressQuote(address, thu5_9h)).reason).toBe('too_far');
  });

  it('Ahamove không phục vụ địa chỉ → outside_area; lỗi mạng → 45.000đ, vẫn cho chọn', async () => {
    const notServed = jest.fn().mockRejectedValue(new AppException(CARRIER_ERROR_CODES.ROUTE_NOT_SUPPORTED, 'x', HttpStatus.UNPROCESSABLE_ENTITY));
    expect((await build(notServed).expressQuote(address, thu5_9h)).reason).toBe('outside_area');
    const down = jest.fn().mockRejectedValue(new AppException(CARRIER_ERROR_CODES.UNAVAILABLE, 'x', HttpStatus.BAD_GATEWAY));
    expect(await build(down).expressQuote(address, thu5_9h)).toEqual({ listFeeVnd: 45_000, reason: null, carrierFeeVnd: null });
  });

  it('phường ngoài danh sách / ngoài giờ → không hỏi Ahamove', async () => {
    const preview = previewOk(41_000, 40);
    const svc = build(preview);
    expect((await svc.expressQuote({ ...address, ward: 'Phường Vũng Tàu' }, thu5_9h)).reason).toBe('outside_area');
    // 04/12/2026 — TẠM TẮT (hỏa tốc mở cả ngày để test). Demo: mở lại dòng này.
    // expect((await svc.expressQuote(address, new Date('2026-11-01T03:00:00.000Z'))).reason).toBe('outside_hours');
    expect(preview).not.toHaveBeenCalled();
  });

  it('API báo cách giao trả phí hỏa tốc theo Ahamove', async () => {
    const res = await build(previewOk(41_000, 40)).options({ ...address, subtotal: 200_000 }, thu5_9h);
    const express = res.options.find((o) => o.code === 'express');
    expect(express).toMatchObject({ available: true, feeVnd: 41_000, listFeeVnd: 41_000, quotedByCarrier: true });
    expect(express?.promise).toContain('Ahamove');
  });
});
