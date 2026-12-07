import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SetPriorityDto } from './set-priority.dto';

/** 07/12/2026 (rà nhập bậy 10.9) — hạn đóng gói hỏa tốc 1–24 giờ. */
describe('SetPriorityDto — deadline_hours', () => {
  const messages = async (body: Record<string, unknown>): Promise<string[]> =>
    (await validate(plainToInstance(SetPriorityDto, body))).flatMap((e) => Object.values(e.constraints ?? {}));

  it('1, 10, 24 giờ và bỏ trống → hợp lệ', async () => {
    expect(await messages({ order_priority: 'express', deadline_hours: 1 })).toEqual([]);
    expect(await messages({ order_priority: 'express', deadline_hours: 10 })).toEqual([]);
    expect(await messages({ order_priority: 'express', deadline_hours: 24 })).toEqual([]);
    expect(await messages({ order_priority: 'express' })).toEqual([]);
  });

  it('gõ nhầm 100000 hoặc 25 → báo tối đa 24 giờ', async () => {
    expect(await messages({ order_priority: 'express', deadline_hours: 100000 })).toEqual(['Hạn đóng gói hỏa tốc tối đa 24 giờ']);
    expect(await messages({ order_priority: 'express', deadline_hours: 25 })).toEqual(['Hạn đóng gói hỏa tốc tối đa 24 giờ']);
  });

  it('0 giờ → báo tối thiểu 1 giờ', async () => {
    expect(await messages({ order_priority: 'express', deadline_hours: 0 })).toEqual(['deadline_hours tối thiểu 1 giờ']);
  });
});
