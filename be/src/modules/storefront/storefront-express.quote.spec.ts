import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app-exception';
import { CARRIER_ERROR_CODES } from '../carriers/carriers.errors';
import { StorefrontExpressService } from './storefront-express.service';
import { EXPRESS_FEE_CAP, expressFeeFromCarrier, fitsExpressPromise } from './express-delivery.policy';

//!=============================================
// 01/12/2026 — hỏa tốc giao qua Ahamove: phí = cước Ahamove + 10.000đ, làm tròn 5.000đ, tối đa
// 100.000đ; quá xa 3 giờ (tính 1 giờ đóng gói) thì không cho chọn; Ahamove lỗi mạng → 45.000đ.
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

  it('công thức phí', () => {
    expect(expressFeeFromCarrier(23_000)).toBe(35_000);
    expect(expressFeeFromCarrier(41_000)).toBe(55_000);
    expect(expressFeeFromCarrier(45_000)).toBe(55_000);
    expect(expressFeeFromCarrier(500_000)).toBe(EXPRESS_FEE_CAP);
    expect(fitsExpressPromise(60 * 60_000)).toBe(true);
    expect(fitsExpressPromise(2 * 60 * 60_000)).toBe(true);
    expect(fitsExpressPromise(2 * 60 * 60_000 + 1)).toBe(false);
    expect(fitsExpressPromise(null)).toBe(true);
  });

  it('báo giá được → phí theo cước; gửi địa chỉ đủ số nhà; lần sau cùng địa chỉ dùng lại (không gọi lại)', async () => {
    const preview = previewOk(41_000, 40);
    const svc = build(preview);
    expect(await svc.expressQuote('aurelle', address, thu5_9h)).toEqual({ listFeeVnd: 55_000, reason: null, carrierFeeVnd: 41_000 });
    const input = (preview.mock.calls[0] as [{ recipient: { address: string } }])[0];
    expect(input.recipient.address).toBe('12 Lê Lợi, Phường Bến Thành, Thành phố Hồ Chí Minh');
    await svc.expressQuote('aurelle', address, thu5_9h);
    expect(preview).toHaveBeenCalledTimes(1);
  });

  it('Ahamove chạy hơn 2 giờ → too_far', async () => {
    expect((await build(previewOk(90_000, 150)).expressQuote('aurelle', address, thu5_9h)).reason).toBe('too_far');
  });

  it('Ahamove không phục vụ địa chỉ → outside_area; lỗi mạng → 45.000đ, vẫn cho chọn', async () => {
    const notServed = jest.fn().mockRejectedValue(new AppException(CARRIER_ERROR_CODES.ROUTE_NOT_SUPPORTED, 'x', HttpStatus.UNPROCESSABLE_ENTITY));
    expect((await build(notServed).expressQuote('aurelle', address, thu5_9h)).reason).toBe('outside_area');
    const down = jest.fn().mockRejectedValue(new AppException(CARRIER_ERROR_CODES.UNAVAILABLE, 'x', HttpStatus.BAD_GATEWAY));
    expect(await build(down).expressQuote('aurelle', address, thu5_9h)).toEqual({ listFeeVnd: 45_000, reason: null, carrierFeeVnd: null });
  });

  it('phường ngoài danh sách / ngoài giờ → không hỏi Ahamove', async () => {
    const preview = previewOk(41_000, 40);
    const svc = build(preview);
    expect((await svc.expressQuote('aurelle', { ...address, ward: 'Phường Vũng Tàu' }, thu5_9h)).reason).toBe('outside_area');
    expect((await svc.expressQuote('aurelle', address, new Date('2026-11-01T03:00:00.000Z'))).reason).toBe('outside_hours');
    expect(preview).not.toHaveBeenCalled();
  });

  it('API báo cách giao trả phí hỏa tốc theo Ahamove', async () => {
    const res = await build(previewOk(41_000, 40)).options('aurelle', { ...address, subtotal: 200_000 }, thu5_9h);
    const express = res.options.find((o) => o.code === 'express');
    expect(express).toMatchObject({ available: true, feeVnd: 55_000, listFeeVnd: 55_000 });
    expect(express?.promise).toContain('Ahamove');
  });
});
