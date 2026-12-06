import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateZoneDto } from './create-zone.dto';
import { UserRole } from '../../../common/enums/user-role.enum';
import { ReportMissingDto } from '../../order-groups/dto/report-missing.dto';
import { CreateUserDto } from '../../users/dto/create-user.dto';
import { AdminUpdateUserDto } from '../../users/dto/admin-update-user.dto';
import { CreatePackagingBoxDto, StockInPackagingBoxDto } from '../../packaging/dto/packaging-box.dto';
import { StockInBagDto } from '../../packaging/dto/packaging-bag.dto';
import { StockInPackagingMaterialDto } from '../../packaging/dto/packaging-material.dto';

/** 07/12/2026 (rà nhập bậy 10.13) — ô chữ tự do có độ dài tối đa. */
describe('Giới hạn độ dài ô chữ', () => {
  const messages = async (cls: new () => object, body: Record<string, unknown>): Promise<string[]> =>
    (await validate(plainToInstance(cls, body))).flatMap((e) => Object.values(e.constraints ?? {}));
  const long = (n: number): string => 'x'.repeat(n);

  it('tên user: 100 ký tự được, 101 → lỗi (tạo + Admin sửa)', async () => {
    const base = { email: 'a@b.com', role: UserRole.WAREHOUSE_STAFF };
    expect(await messages(CreateUserDto, { ...base, name: long(100) })).toEqual([]);
    expect(await messages(CreateUserDto, { ...base, name: long(101) })).toEqual(['Tên tối đa 100 ký tự']);
    expect(await messages(AdminUpdateUserDto, { name: long(101) })).toEqual(['Tên tối đa 100 ký tự']);
  });

  it('mô tả khu khi tạo: 501 ký tự → lỗi', async () => {
    expect(await messages(CreateZoneDto, { zone_code: 'KA', zone_name: 'Áo', description: long(501) })).toHaveLength(1);
    expect(await messages(CreateZoneDto, { zone_code: 'KA', zone_name: 'Áo', description: long(500) })).toEqual([]);
  });

  it('ghi chú báo thiếu: 501 ký tự → lỗi', async () => {
    const base = { sku: 'ATHUN-021-TRANG-M', missing_quantity: 2, warehouse_id: '66f0aa0aa0aa0aa0aa0aa0aa', expected_version: 1 };
    expect(await messages(ReportMissingDto, { ...base, note: long(501) })).toEqual(['Ghi chú tối đa 500 ký tự']);
    expect(await messages(ReportMissingDto, { ...base, note: 'Ô trống' })).toEqual([]);
  });

  it('ghi chú nhập thùng / túi / vật tư 501 ký tự, vị trí cất 101 ký tự → lỗi', async () => {
    expect(await messages(StockInPackagingBoxDto, { quantity: 1, note: long(501) })).toEqual(['note tối đa 500 ký tự']);
    expect(await messages(StockInBagDto, { quantity: 1, note: long(501) })).toEqual(['note tối đa 500 ký tự']);
    expect(await messages(StockInPackagingMaterialDto, { quantity: 1, note: long(501) })).toEqual(['note tối đa 500 ký tự']);
    const dims = { length_mm: 300, width_mm: 200, height_mm: 150 };
    const box = { code: 'CTN-M', name: 'Thùng M', inner: dims, outer: dims, tare_g: 300, max_load_g: 10000, storage_location: long(101) };
    expect(await messages(CreatePackagingBoxDto, box)).toEqual(['storage_location tối đa 100 ký tự']);
  });
});
