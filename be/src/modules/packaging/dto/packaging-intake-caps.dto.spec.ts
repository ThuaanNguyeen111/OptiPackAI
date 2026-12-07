import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { StockInPackagingBoxDto } from './packaging-box.dto';
import { StockInBagDto } from './packaging-bag.dto';
import { StockInPackagingMaterialDto } from './packaging-material.dto';

//!=============================================
// 07/12/2026 (10.6) — trần mỗi lần nhập vật tư: thùng 2.000, túi 5.000, vật tư chèn 10.000.
//!=============================================
describe('trần số lượng mỗi lần nhập vật tư (10.6)', () => {
  const qtyErr = (cls: new () => object, quantity: number): boolean =>
    validateSync(plainToInstance(cls, { quantity })).some((e) => e.property === 'quantity');

  it.each([
    ['thùng', StockInPackagingBoxDto, 2_000],
    ['túi', StockInBagDto, 5_000],
    ['vật tư chèn', StockInPackagingMaterialDto, 10_000],
  ])('%s: đúng trần → qua, trần + 1 → lỗi', (_label, cls, cap) => {
    expect(qtyErr(cls, cap)).toBe(false);
    expect(qtyErr(cls, cap + 1)).toBe(true);
  });
});
