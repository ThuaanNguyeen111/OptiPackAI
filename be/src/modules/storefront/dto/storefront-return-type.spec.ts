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
  it.each(['return_refund', 'exchange'])('nhận %s', async (type) => {
    expect(await errorsOf(type)).toEqual([]);
  });

  it('không nhận refund_only', async () => {
    expect(await errorsOf('refund_only')).toEqual(['type']);
  });
});
