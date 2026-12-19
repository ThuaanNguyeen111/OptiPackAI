import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateStorefrontReturnDto } from './storefront.dto';

async function errorsOf(type: string): Promise<string[]> {
  const dto = plainToInstance(CreateStorefrontReturnDto, {
    type,
    items: [{ sku: 'A', quantity: 1, reason_code: 'defective' }],
  });
  return (await validate(dto)).map((error) => error.property).filter((property) => property === 'type');
}

describe('CreateStorefrontReturnDto — hình thức yêu cầu của khách', () => {
  it('chỉ nhận return_refund (trả hàng và hoàn tiền)', async () => {
    expect(await errorsOf('return_refund')).toEqual([]);
  });

  it.each(['refund_only', 'exchange'])('không còn nhận %s (đã bỏ 19/12/2026)', async (type) => {
    expect(await errorsOf(type)).toEqual(['type']);
  });
});
