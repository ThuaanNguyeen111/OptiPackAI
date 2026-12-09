import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateZoneDto } from './create-zone.dto';
import { CreateWarehouseDto } from './create-warehouse.dto';
import { CreateRackDto } from './create-rack.dto';
import { CreateStockReceiptDto } from './stock-receipt.dto';
import { CancelReceiptDto } from './receipt-actions.dto';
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

  it('09/12/2026 — tạo kho: tên 2–120, địa chỉ 5–255, toàn dấu cách bị chặn, mã kho chữ in hoa', async () => {
    const base = { warehouse_name: 'Kho Q7', province_code: '79', district_code: '778', address: '123 Nguyễn Thị Thập' };
    expect(await messages(CreateWarehouseDto, base)).toEqual([]);
    expect(await messages(CreateWarehouseDto, { ...base, warehouse_name: '   ' })).toEqual(['Tên kho tối thiểu 2 ký tự']);
    expect(await messages(CreateWarehouseDto, { ...base, warehouse_name: long(121) })).toEqual(['Tên kho tối đa 120 ký tự']);
    expect(await messages(CreateWarehouseDto, { ...base, address: 'abc ' })).toEqual(['Địa chỉ tối thiểu 5 ký tự']);
    expect(await messages(CreateWarehouseDto, { ...base, address: long(256) })).toEqual(['Địa chỉ tối đa 255 ký tự']);
    expect(await messages(CreateWarehouseDto, { ...base, warehouse_code: 'wh-hcm-001' })).toEqual(['Mã kho phải dạng WH-XXX-001 (chữ in hoa)']);
    expect(await messages(CreateWarehouseDto, { ...base, province_code: '' })).toEqual(['Chọn tỉnh/thành phố']);
  });

  it('09/12/2026 — tên khu 2–60, toàn dấu cách bị chặn', async () => {
    expect(await messages(CreateZoneDto, { zone_code: 'KA', zone_name: '  ' })).toEqual(['Tên khu tối thiểu 2 ký tự']);
    expect(await messages(CreateZoneDto, { zone_code: 'KA', zone_name: long(61) })).toEqual(['Tên khu tối đa 60 ký tự']);
    expect(await messages(CreateZoneDto, { zone_code: 'KA', zone_name: long(60) })).toEqual([]);
  });

  it('09/12/2026 — kệ mới: dãy D1..D5, mỗi bên tối đa 5 kệ', async () => {
    const rack = { aisle: 'D5', side: 'T', bay: 5, category_code: 'ATHUN', tiers: [{ tier: 1, size: 'M' }], cells_per_tier: 3, capacity_per_cell: 20 };
    expect(await messages(CreateRackDto, rack)).toEqual([]);
    expect(await messages(CreateRackDto, { ...rack, aisle: 'D6' })).toEqual(['Mỗi khu tối đa 5 dãy: aisle phải là D1..D5']);
    expect(await messages(CreateRackDto, { ...rack, bay: 6 })).toEqual(['Mỗi bên dãy tối đa 5 kệ: bay 1..5']);
  });

  it('09/12/2026 — phiếu nhập: tên NCC + số phiếu NCC bắt buộc, không toàn dấu cách; huỷ phiếu bắt buộc lý do', async () => {
    const line = { assignment_id: '66f0aa0aa0aa0aa0aa0aa0aa', quantity: 5 };
    const base = { lines: [line], supplier: 'Xưởng A', supplier_document_no: 'PX-0045' };
    expect(await messages(CreateStockReceiptDto, base)).toEqual([]);
    expect(await messages(CreateStockReceiptDto, { lines: [line], supplier_document_no: 'PX-0045' })).toContain('Nhập tên nhà cung cấp');
    expect(await messages(CreateStockReceiptDto, { ...base, supplier: '   ' })).toEqual(['Tên nhà cung cấp tối thiểu 2 ký tự']);
    expect(await messages(CreateStockReceiptDto, { lines: [line], supplier: 'Xưởng A' })).toContain('Nhập số phiếu NCC');
    expect(await messages(CreateStockReceiptDto, { ...base, supplier_document_no: '12' })).toEqual(['Số phiếu NCC tối thiểu 3 ký tự']);
    expect(await messages(CancelReceiptDto, {})).toContain('Nhập lý do huỷ phiếu');
    expect(await messages(CancelReceiptDto, { reason: '    ' })).toEqual(['Lý do huỷ tối thiểu 5 ký tự']);
  });
});
