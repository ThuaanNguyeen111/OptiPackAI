import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Types } from 'mongoose';
import { ROLES_KEY } from '../../modules/auth/decorators/roles.decorator';
import { UserRole } from '../../common/enums/user-role.enum';
import { AssignSkuBinDto } from './dto/assign-sku-bin.dto';
import { RestockSkuDto } from './dto/restock-sku.dto';
import { UpdateLotCostDto } from './dto/update-lot-cost.dto';
import { StockReceiptLineDto } from './dto/stock-receipt.dto';
import { WarehouseController } from './warehouse.controller';

const errorsOn = async (cls: new () => object, body: object): Promise<string[]> =>
  (await validate(plainToInstance(cls, body))).map((e) => e.property);

//!=============================================
// Không có giá nhập thì không cho nhập kho, ở cả 3 đường cộng hàng từ nhà cung cấp.
//!=============================================
describe('Bắt buộc giá nhập khi nhập kho', () => {
  const line = { assignment_id: new Types.ObjectId().toString(), quantity: 5 };
  const restock = { quantity: 5, document_photo_urls: ['https://res.cloudinary.com/demo/image/upload/v1/optipack/receipts/a.jpg'] };

  it.each([
    ['phiếu nhập', StockReceiptLineDto, line],
    ['nhập thêm 1 mã', RestockSkuDto, restock],
    ['gán ô có tồn ban đầu', AssignSkuBinDto, { initial_quantity: 5 }],
  ])('%s: thiếu giá, giá 0, giá lẻ hoặc quá lớn đều bị chặn; giá nguyên thì qua', async (_label, cls, body) => {
    expect(await errorsOn(cls, body)).toContain('unit_cost_vnd');
    for (const bad of [0, -1, 1000.5, 50_000_001, null]) expect(await errorsOn(cls, { ...body, unit_cost_vnd: bad })).toContain('unit_cost_vnd');
    expect(await errorsOn(cls, { ...body, unit_cost_vnd: 90_000 })).not.toContain('unit_cost_vnd');
  });

  it('gán SKU vào ô trống (không kèm hàng) thì không cần giá', async () => {
    expect(await errorsOn(AssignSkuBinDto, { initial_quantity: 0 })).not.toContain('unit_cost_vnd');
    expect(await errorsOn(AssignSkuBinDto, {})).not.toContain('unit_cost_vnd');
  });
});

//!=============================================
// Giá nhập chỉ Admin và Chủ cửa hàng xem được. Vai trò khác không nhận field này.
//!=============================================
describe('Ai xem được giá nhập', () => {
  it('chỉ Admin sửa được giá lô, bắt buộc có lý do và giá nguyên lớn hơn 0', async () => {
    const handler = Object.getOwnPropertyDescriptor(WarehouseController.prototype, 'updateLotCost')?.value as object;
    expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([UserRole.ADMIN]);
    expect(await errorsOn(UpdateLotCostDto, { unit_cost_vnd: 90_000, reason: '   gõ  ' })).toEqual(['reason']);
    expect(await errorsOn(UpdateLotCostDto, { unit_cost_vnd: 0, reason: 'Gõ nhầm giá' })).toEqual(['unit_cost_vnd']);
    expect(await errorsOn(UpdateLotCostDto, { unit_cost_vnd: 90_000, reason: 'Gõ nhầm giá' })).toEqual([]);
  });

  it('giá gộp theo ô: chỉ Admin và Chủ cửa hàng gọi được', () => {
    const handler = Object.getOwnPropertyDescriptor(WarehouseController.prototype, 'listBinCosts')?.value as object;
    expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([UserRole.ADMIN, UserRole.STORE_OWNER]);
  });

  const id = (): Types.ObjectId => new Types.ObjectId();
  const wh = id().toString();
  const lot = { _id: id(), warehouse_id: id(), assignment_id: id(), bin_location_id: id(), receipt_id: null, unit_cost_vnd: 90_000, unit_cost_source: 'entered' };
  const receiptLine = { assignment_id: id(), bin_location_id: id(), lot_id: id(), quantity: 1, unit_cost_vnd: 90_000, previous_unit_cost_vnd: 81_000 };
  const receipt = { _id: id(), warehouse_id: id(), lines: [receiptLine], ocr_checks: [], document_photo_urls: [], previous_photo_urls: [], over_capacity_bins: [], ocr_extra_lines: [], rejected_lines: [] };
  const movement = {
    _id: id(), warehouse_id: id(), assignment_id: id(), bin_location_id: id(),
    lot_allocations: [{ lot_id: id(), lot_code: 'L', received_at: new Date(), quantity: 1, unit_cost_vnd: 90_000, unit_cost_source: 'entered' }],
  };
  const service = {
    listLots: () => Promise.resolve([lot, lot]),
    listLotsForAssignment: () => Promise.resolve([lot, lot]),
    listReceipts: () => Promise.resolve([receipt, receipt]),
    getReceipt: () => Promise.resolve(receipt),
    createReceipt: () => Promise.resolve(receipt),
    listMovements: () => Promise.resolve([movement]),
    notifyStockIn: () => undefined,
  };
  const controller = new (WarehouseController as unknown as new (...args: unknown[]) => WarehouseController)(service);

  async function everything(role: UserRole): Promise<string[]> {
    const user = { userId: 'u', role } as never;
    const call = async (name: string, args: unknown[]): Promise<string> =>
      JSON.stringify(await (controller as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name]?.(...args));
    return Promise.all([
      call('listLots', [wh, {}, user]),
      call('listLotsForAssignment', [wh, wh, user]),
      call('listReceipts', [wh, {}, user]),
      call('getReceipt', [wh, wh, user]),
      call('createReceipt', [wh, {}, user]),
      call('listMovements', [wh, wh, user]),
    ]);
  }

  it.each([UserRole.ADMIN, UserRole.STORE_OWNER])('vai trò %s thấy giá ở lô, phiếu nhập và sổ kho', async (role) => {
    const bodies = await everything(role);
    for (const body of bodies) expect(body).toContain('"unitCostVnd":90000');
    expect(bodies.filter((body) => body.includes('"previousUnitCostVnd":81000'))).toHaveLength(3); // danh sách phiếu, chi tiết phiếu, phiếu vừa lưu
  });

  it.each([UserRole.WAREHOUSE_STAFF, UserRole.PACKAGING_STAFF, UserRole.SHIPPING_COORDINATOR])('vai trò %s không thấy giá ở đâu cả', async (role) => {
    for (const body of await everything(role)) {
      expect(body).not.toContain('90000');
      expect(body).not.toContain('81000'); // giá lần nhập trước
      expect(body).not.toMatch(/unit_?cost/i);
    }
  });
});
