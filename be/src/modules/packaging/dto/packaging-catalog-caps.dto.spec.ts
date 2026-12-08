import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreatePackagingBoxDto, UpdatePackagingBoxDto } from './packaging-box.dto';
import { CreatePackagingBagDto } from './packaging-bag.dto';
import { CreatePackagingMaterialDto } from './packaging-material.dto';

/** 07/12/2026 (rà nhập bậy 10.10) — trần giá / vỏ / tải của danh mục thùng, túi, vật tư chèn. */
describe('Trần danh mục thùng / túi / vật tư chèn', () => {
  const messages = async (cls: new () => object, body: Record<string, unknown>): Promise<string[]> =>
    (await validate(plainToInstance(cls, body))).flatMap((e) => Object.values(e.constraints ?? {}));
  const dims = { length_mm: 300, width_mm: 200, height_mm: 150 };
  const box = { code: 'CTN-M', name: 'Thùng M', inner: dims, outer: { length_mm: 306, width_mm: 206, height_mm: 156 }, tare_g: 300, max_load_g: 10000, price_vnd: 6500 };

  it('thùng số thật (6.500 đ, vỏ 300 g, tải 10 kg) → hợp lệ', async () => {
    expect(await messages(CreatePackagingBoxDto, box)).toEqual([]);
  });

  it('thùng gõ nhầm 6.500.000.000 đ, vỏ 300.000 g, tải 60.000 g → 3 lỗi', async () => {
    const errs = await messages(CreatePackagingBoxDto, { ...box, price_vnd: 6_500_000_000, tare_g: 300_000, max_load_g: 60_000 });
    expect(errs).toEqual(expect.arrayContaining(['price_vnd tối đa 1000000 đ', 'tare_g tối đa 5000 g', 'max_load_g tối đa 50000 g']));
    expect(errs).toHaveLength(3);
  });

  it('sửa thùng cũng chặn giá / vỏ / tải vượt trần', async () => {
    expect(await messages(UpdatePackagingBoxDto, { price_vnd: 1_000_001 })).toEqual(['price_vnd tối đa 1000000 đ']);
    expect(await messages(UpdatePackagingBoxDto, { tare_g: 5_000, max_load_g: 50_000, price_vnd: 1_000_000 })).toEqual([]);
  });

  it('túi: giá quá 1.000.000 đ → lỗi; 800 đ → hợp lệ', async () => {
    const bag = { code: 'ZIP-M', name: 'Túi zip M', width_mm: 350, length_mm: 450 };
    expect(await messages(CreatePackagingBagDto, { ...bag, price_vnd: 80_000_000 })).toEqual(['price_vnd tối đa 1000000 đ']);
    expect(await messages(CreatePackagingBagDto, { ...bag, price_vnd: 800 })).toEqual([]);
  });

  it('vật tư chèn: quá 100.000 đ hoặc 1.000 g mỗi đơn vị → lỗi; số thật → hợp lệ', async () => {
    const m = { code: 'AIR-PILLOW', name: 'Gối hơi', type: 'air_pillow', unit: 'cái', weight_g_per_unit: 3, price_vnd_per_unit: 400 };
    expect(await messages(CreatePackagingMaterialDto, m)).toEqual([]);
    expect(await messages(CreatePackagingMaterialDto, { ...m, weight_g_per_unit: 3_000, price_vnd_per_unit: 400_000 })).toEqual(
      expect.arrayContaining(['weight_g_per_unit tối đa 1000 g', 'price_vnd_per_unit tối đa 100000 đ']),
    );
  });
});
