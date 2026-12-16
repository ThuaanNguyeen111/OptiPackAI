import { UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { hashToken } from '../../common/utils/hash.util';
import { CustomerAuthService, CUSTOMER_PASSWORD_RESET_MINUTES } from './customer-auth.service';
import { CustomerJwtStrategy } from './customer-jwt.strategy';

/** 16/12/2026 — quên / đặt lại / đổi mật khẩu khách (như OptiPack). */
function setup(customer: Record<string, unknown> | null) {
  const model = {
    findOne: jest.fn().mockResolvedValue(customer),
    updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
    findOneAndUpdate: jest.fn().mockResolvedValue(customer),
  };
  const jwt = { sign: jest.fn().mockReturnValue('new-token') };
  const config = { get: jest.fn().mockReturnValue('secret') };
  const mail = { sendStorefrontEmail: jest.fn().mockResolvedValue(undefined) };
  const service = new CustomerAuthService(model as never, jwt as never, config as never, 'chophien', mail as never);
  return { service, model, mail, jwt };
}

describe('CustomerAuthService — mật khẩu', () => {
  it('quên mật khẩu: email chưa đăng ký vẫn trả cùng câu, không gửi email', async () => {
    const { service, mail } = setup(null);
    const res = await service.forgotPassword('none@x.vn');
    expect(res.message).toContain('Nếu email đã đăng ký');
    expect(mail.sendStorefrontEmail).not.toHaveBeenCalled();
  });

  it('quên mật khẩu: lưu HASH token + hạn 30 phút, email đúng shop có link chứa token gốc', async () => {
    const { service, model, mail } = setup({ _id: 'c1', name: 'An', email: 'an@x.vn' });
    await service.forgotPassword('AN@x.vn ');
    expect(model.findOne).toHaveBeenCalledWith({ email: 'an@x.vn', is_active: true });
    const set = (model.updateOne.mock.calls[0] as [unknown, { $set: { password_reset_token_hash: string; password_reset_expires_at: Date } }])[1].$set;
    const sent = (mail.sendStorefrontEmail.mock.calls[0] as [{ html: string; storeName: string; subject: string }])[0];
    const token = /token=([a-f0-9]{64})/.exec(sent.html)?.[1] ?? '';
    expect(set.password_reset_token_hash).toBe(hashToken(token));
    expect(set.password_reset_token_hash).not.toBe(token);
    const minutes = (set.password_reset_expires_at.getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(CUSTOMER_PASSWORD_RESET_MINUTES - 1);
    expect(sent.storeName).toBe('Chợ Phiên');
    expect(sent.subject).toBe('Đặt lại mật khẩu Chợ Phiên');
  });

  it('đặt lại: token sai / hết hạn → 401; đúng → xóa token, ghi mốc đổi mật khẩu', async () => {
    const bad = setup(null);
    bad.model.findOneAndUpdate.mockResolvedValue(null);
    await expect(bad.service.resetPassword('x', 'Matkhau123')).rejects.toBeInstanceOf(UnauthorizedException);

    const ok = setup({ _id: 'c1' });
    await ok.service.resetPassword('abc', 'Matkhau123');
    const [filter, update] = ok.model.findOneAndUpdate.mock.calls[0] as [Record<string, unknown>, { $set: Record<string, unknown> }];
    expect(filter.password_reset_token_hash).toBe(hashToken('abc'));
    expect(update.$set.password_reset_token_hash).toBeNull();
    expect(update.$set.password_changed_at).toBeInstanceOf(Date);
    expect(await bcrypt.compare('Matkhau123', update.$set.password_hash as string)).toBe(true);
  });

  it('đổi mật khẩu: sai mật khẩu hiện tại → 401; đúng → mật khẩu mới + token mới', async () => {
    const customer = { id: 'c1', email: 'an@x.vn', password_hash: await bcrypt.hash('Cu123456', 4), save: jest.fn(), password_changed_at: null as Date | null };
    const { service } = setup(customer);
    await expect(service.changePassword('c1', 'sai', 'Moi123456')).rejects.toBeInstanceOf(UnauthorizedException);
    const res = await service.changePassword('c1', 'Cu123456', 'Moi123456');
    expect(res.access_token).toBe('new-token');
    expect(await bcrypt.compare('Moi123456', customer.password_hash)).toBe(true);
    expect(customer.password_changed_at).toBeInstanceOf(Date);
  });
});

describe('CustomerJwtStrategy — phiên cũ sau đổi mật khẩu', () => {
  function strategy(changedAt: Date | null) {
    const auth = { findById: jest.fn().mockResolvedValue({ id: 'c1', email: 'an@x.vn', password_changed_at: changedAt }) };
    const moduleRef = { resolve: jest.fn().mockResolvedValue(auth) };
    return new CustomerJwtStrategy({ get: () => 'secret' } as never, moduleRef as never);
  }
  const request = { headers: {} } as never;
  const at = new Date('2026-12-16T10:00:00Z');
  const sec = at.getTime() / 1000;

  it('token cấp trước mốc đổi mật khẩu bị từ chối, cấp sau thì hợp lệ', async () => {
    await expect(strategy(at).validate(request, { sub: 'c1', email: 'x', type: 'customer', iat: sec - 60 })).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(strategy(at).validate(request, { sub: 'c1', email: 'x', type: 'customer', iat: sec })).resolves.toEqual({ customerId: 'c1', email: 'an@x.vn' });
    await expect(strategy(null).validate(request, { sub: 'c1', email: 'x', type: 'customer', iat: 1 })).resolves.toBeDefined();
  });
});
