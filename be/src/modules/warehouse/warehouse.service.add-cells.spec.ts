import { Types } from 'mongoose';
import { UserRole } from '../../common/enums/user-role.enum';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { WAREHOUSE_ERROR_CODES } from './warehouse.errors';
import { WarehouseService } from './warehouse.service';

/** 02/01/2027 — khu hết ô: Admin thêm ô vào kệ đã có, nhân viên kho báo Admin. */
describe('WarehouseService — thêm ô vào kệ, báo hết ô', () => {
  const warehouseId = new Types.ObjectId();
  const zoneId = new Types.ObjectId();
  const zone = { _id: zoneId, warehouse_id: warehouseId, zone_code: 'KA', zone_name: 'Áo' };
  const dto = { aisle: 'D1', side: 'P' as const, bay: 2, tier: 1, category_code: 'AOTHUN', cells: [{ size: 'M', color_code: 'DEN' }, {}], capacity_per_cell: 20 };
  const parents: Record<string, string> = { AOTHUN: 'AO', DAM: 'AO', SHORT: 'QUAN' };
  let rack: { level: number; cell: number }[];
  let inZone: string[];
  let insertMany: jest.Mock;
  let notify: jest.Mock;
  let service: WarehouseService;

  beforeEach(() => {
    rack = [{ level: 1, cell: 1 }, { level: 1, cell: 3 }, { level: 2, cell: 1 }];
    inZone = ['DAM'];
    insertMany = jest.fn().mockResolvedValue([]);
    notify = jest.fn().mockResolvedValue(undefined);
    const find = jest.fn().mockImplementation(() => ({
      select: () => ({ lean: () => Promise.resolve(rack) }),
      sort: () => Promise.resolve([]),
    }));
    const binModel = { find, distinct: jest.fn(() => Promise.resolve(inZone)), insertMany };
    const categories = {
      getActiveLevel2: jest.fn((code: string) => Promise.resolve({ code, name: code, size_scale: ['S', 'M', 'L'] })),
      describe: jest.fn((codes: string[]) => Promise.resolve(new Map(codes.map((c) => [c, { name: c, parentCode: parents[c] ?? null }])))),
    };
    const session = { withTransaction: jest.fn(async (fn: () => Promise<void>) => fn()), endSession: jest.fn() };
    service = new WarehouseService(
      { findById: jest.fn().mockResolvedValue({ _id: warehouseId, is_active: true }) } as never, { findById: jest.fn().mockResolvedValue(zone) } as never,
      binModel as never, {} as never, {} as never, {} as never, { startSession: jest.fn().mockResolvedValue(session) } as never, categories as never, {} as never, {} as never,
    );
    Object.assign(service, { notificationsService: { notify } });
  });

  it('nối tiếp sau ô cuối của tầng (ô 1, 3 đã có → ô 4, 5), đúng nhãn và sức chứa', async () => {
    await service.addRackCells(zoneId.toString(), dto);
    const [docs] = insertMany.mock.calls[0] as [Record<string, unknown>[]];
    expect(docs).toHaveLength(2);
    expect(docs[0]).toMatchObject({ bin_code: 'KA-D1-P02-T01-4', cell: 4, capacity: 20, designated: { category_code: 'AOTHUN', size: 'M', color_code: 'DEN' } });
    expect(docs[1]).toMatchObject({ bin_code: 'KA-D1-P02-T01-5', designated: { size: null, color_code: null } });
  });

  it('tầng mới trên kệ đã có bắt đầu từ ô 1', async () => {
    await service.addRackCells(zoneId.toString(), { ...dto, tier: 5 });
    expect((insertMany.mock.calls[0] as [{ bin_code: string }[]])[0][0]?.bin_code).toBe('KA-D1-P02-T05-1');
  });

  it.each([
    ['kệ chưa có', (): void => { rack = []; }, dto, WAREHOUSE_ERROR_CODES.RACK_NOT_FOUND],
    ['tầng không đủ chỗ', (): void => { rack = [{ level: 1, cell: 8 }]; }, dto, WAREHOUSE_ERROR_CODES.TIER_FULL],
    ['size ngoài thang size', (): void => undefined, { ...dto, cells: [{ size: '40' }] }, WAREHOUSE_ERROR_CODES.SIZE_NOT_IN_SCALE],
    ['loại khác nhóm với khu', (): void => undefined, { ...dto, category_code: 'SHORT', cells: [{}] }, WAREHOUSE_ERROR_CODES.BIN_WRONG_CATEGORY],
  ])('%s → từ chối, không tạo ô nào', async (_name, setup, body, errorCode) => {
    setup();
    await expect(service.addRackCells(zoneId.toString(), body)).rejects.toMatchObject({ errorCode });
    expect(insertMany).not.toHaveBeenCalled();
  });

  it('báo Admin đúng khu, bấm lại ngay thì không gửi thêm, loại khác vẫn gửi', async () => {
    const ask = (category_code: string): Promise<{ sent: boolean }> =>
      service.requestRack(warehouseId.toString(), { zone_id: zoneId.toString(), category_code }, 'lan@shop.vn');
    await expect(ask('AOTHUN')).resolves.toEqual({ sent: true });
    await expect(ask('AOTHUN')).resolves.toEqual({ sent: false });
    await expect(ask('DAM')).resolves.toEqual({ sent: true });
    expect(notify).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ recipientRole: UserRole.ADMIN, type: NotificationType.RACK_NEEDED, relatedEntityId: zoneId.toString() }));
  });

  it('gửi thông báo lỗi thì lần sau vẫn bấm lại được', async () => {
    notify.mockRejectedValueOnce(new Error('mất mạng'));
    const ask = (): Promise<{ sent: boolean }> => service.requestRack(warehouseId.toString(), { zone_id: zoneId.toString(), category_code: 'AOTHUN' }, 'lan@shop.vn');
    await expect(ask()).rejects.toThrow('mất mạng');
    await expect(ask()).resolves.toEqual({ sent: true });
  });

  it('khu của kho khác → 404, không gửi', async () => {
    await expect(service.requestRack(new Types.ObjectId().toString(), { zone_id: zoneId.toString(), category_code: 'AOTHUN' }, 'x')).rejects.toMatchObject({
      errorCode: WAREHOUSE_ERROR_CODES.ZONE_NOT_FOUND,
    });
    expect(notify).not.toHaveBeenCalled();
  });
});
