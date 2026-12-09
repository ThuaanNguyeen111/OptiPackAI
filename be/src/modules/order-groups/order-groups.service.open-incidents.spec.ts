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

describe('OrderGroupsService.listOpenIncidents', () => {
  const missingId = new Types.ObjectId();
  const damagedId = new Types.ObjectId();
  const staffId = new Types.ObjectId();
  const actorId = new Types.ObjectId();
  const url = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/hong.jpg';

  /** Chuỗi truy vấn giả: mọi bước trả chính nó, exec trả dữ liệu chọn theo bộ lọc. */
  const chain = (rows: unknown[]) => {
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'sort', 'limit', 'lean']) q[m] = () => q;
    q.exec = () => Promise.resolve(rows);
    return q;
  };

  function build(damageRows?: unknown[]): OrderGroupsService {
    const service = Object.create(OrderGroupsService.prototype) as Record<string, unknown>;
    service.orderGroupModel = {
      find: (filter: { fulfillment_status?: string; _id?: { $in: Types.ObjectId[] } }) => {
        if (filter.fulfillment_status === 'partial_needs_review') {
          return chain([
            { _id: missingId, group_code: 'NG-1', fulfillment_status: 'partial_needs_review', assigned_staff_id: staffId, missing_report: { sku: 'QUAN-M', quantity: 1, still_needed: 2, note: 'Hết hàng', reporter_name: 'Kho A', at: new Date('2026-12-09T08:00:00Z') } },
          ]);
        }
        // nhóm có báo hỏng: lần đầu lọc "đang lấy hàng", lần sau lấy thông tin nhóm
        return chain([{ _id: damagedId, group_code: 'NG-2', fulfillment_status: 'picking', assigned_staff_id: staffId }]);
      },
    };
    let call = 0;
    service.activityLogModel = {
      aggregate: () => ({
        exec: () =>
          Promise.resolve(
            call++ === 0
              ? (damageRows ?? [{ _id: damagedId, at: new Date('2026-12-09T09:00:00Z'), summary: 'Báo hỏng AO-M ×1', actor: String(actorId), photos: [url] }])
              : [],
          ),
      }),
    };
    service.userModel = {
      find: () => chain([{ _id: staffId, name: 'Nhân viên kho' }, { _id: actorId, name: 'Người báo' }]),
    };
    return service as unknown as OrderGroupsService;
  }

  it('mỗi sự cố ghi rõ bước, người đang thực hiện, người báo và ảnh', async () => {
    const items = await build().listOpenIncidents();
    const missing = items.find((i) => i.kind === 'missing');
    const damaged = items.find((i) => i.kind === 'damaged');
    expect(missing).toMatchObject({ groupId: String(missingId), step: 'partial_needs_review', assigneeName: 'Nhân viên kho', waitingOn: 'packaging_or_admin', detail: 'Thiếu 1/2 QUAN-M', reporterName: 'Kho A', photoUrls: [] });
    expect(damaged).toMatchObject({ groupId: String(damagedId), step: 'picking', stepLabel: 'Đang lấy hàng', assigneeName: 'Nhân viên kho', waitingOn: 'picker', reporterName: 'Người báo', photoUrls: [url] });
  });

  it('báo hỏng thêm món trong nhóm đã báo hỏng vẫn là MỘT sự cố, gồm mọi lần báo và ảnh của từng lần', async () => {
    const url2 = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/hong2.jpg';
    const items = [
      { at: new Date('2026-12-09T08:00:00Z'), summary: 'Báo hỏng AO-M ×1 — Người báo (Rách)', actor: String(actorId), photos: [url] },
      { at: new Date('2026-12-09T09:00:00Z'), summary: 'Báo hỏng AO-M ×1 — Người báo (Ẩm mốc)', actor: String(actorId), photos: [url2] },
    ];
    const out = await build([{ _id: damagedId, at: items[1]?.at, items }]).listOpenIncidents();
    const damaged = out.filter((i) => i.kind === 'damaged');
    expect(damaged).toHaveLength(1);
    expect(damaged[0]).toMatchObject({ detail: expect.stringContaining('Báo hỏng 2 lần') as string, photoUrls: [url, url2], startedAt: items[0]?.at });
    expect(damaged[0]?.reports).toHaveLength(2);
  });
});
