import { Types } from 'mongoose';
import { OrderGroupsService } from './order-groups.service';

/** Sự cố CHƯA giải quyết: thiếu hàng chờ quyết định + hàng hỏng chưa lấy xong món thay. */
describe('OrderGroupsService.getOpenIncidents', () => {
  const idA = new Types.ObjectId();
  const idB = new Types.ObjectId();
  const idC = new Types.ObjectId();
  const T = (min: number): Date => new Date(Date.now() - min * 60_000);

  function build(opts: { missing: number; reports: { _id: Types.ObjectId; at: Date }[]; picking: Types.ObjectId[]; picked: { _id: Types.ObjectId; at: Date }[] }): OrderGroupsService {
    const service = Object.create(OrderGroupsService.prototype) as Record<string, unknown>;
    service.orderGroupModel = {
      countDocuments: () => ({ exec: () => Promise.resolve(opts.missing) }),
      find: () => ({ select: () => ({ lean: () => ({ exec: () => Promise.resolve(opts.picking.map((_id) => ({ _id }))) }) }) }),
    };
    let call = 0;
    service.activityLogModel = {
      aggregate: () => ({ exec: () => Promise.resolve(call++ === 0 ? opts.reports : opts.picked) }),
    };
    return service as unknown as OrderGroupsService;
  }

  it('cộng thiếu hàng chờ quyết định với hàng hỏng chưa lấy xong món thay', async () => {
    const svc = build({
      missing: 2,
      reports: [{ _id: idA, at: T(30) }, { _id: idB, at: T(30) }, { _id: idC, at: T(30) }],
      picking: [idA, idB], // C đã sang bước khác
      picked: [{ _id: idB, at: T(10) }], // B đã lấy xong món thay sau lần báo
    });
    const out = await svc.getOpenIncidents();
    expect(out).toMatchObject({ count: 3, openMissing: 2, openDamaged: 1, openDamagedGroupIds: [String(idA)] });
  });

  it('nhóm lấy xong từ trước lần báo hỏng (quay lại lấy hàng) vẫn tính là chưa giải quyết', async () => {
    const svc = build({ missing: 0, reports: [{ _id: idA, at: T(5) }], picking: [idA], picked: [{ _id: idA, at: T(60) }] });
    expect((await svc.getOpenIncidents()).openDamagedGroupIds).toEqual([String(idA)]);
  });

  it('không có báo hỏng thì chỉ đếm thiếu hàng', async () => {
    const svc = build({ missing: 1, reports: [], picking: [], picked: [] });
    expect(await svc.getOpenIncidents()).toEqual({ count: 1, openMissing: 1, openDamaged: 0, openDamagedGroupIds: [] });
  });
});
