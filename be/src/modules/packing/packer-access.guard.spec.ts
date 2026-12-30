import 'reflect-metadata';
import type { ExecutionContext } from '@nestjs/common';
import { Types } from 'mongoose';
import { UserRole } from '../../common/enums/user-role.enum';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-request.interface';
import { DocumentsController } from '../documents/documents.controller';
import { OrderGroupsController } from '../order-groups/order-groups.controller';
import { OrderGroupsService } from '../order-groups/order-groups.service';
import { ShipmentsController } from '../shipments/shipments.controller';
import { ShippingController } from '../shipping/shipping.controller';
import { PackerAccessGuard } from './packer-access.guard';
import { PackingPlanController, PackingPlansController } from './packing-plan.controller';

const ME = new Types.ObjectId();
const OTHER = new Types.ObjectId();
const GROUP = new Types.ObjectId();
const id = GROUP.toString();
const NOT_MINE = { errorCode: 'ORD_GROUP_NOT_ASSIGNED_TO_YOU' };
const user = (role: UserRole): AuthenticatedUser => ({ userId: ME.toString(), email: 'x@y.vn', role, mustChangePassword: false });
const packer = user(UserRole.PACKAGING_STAFF);

/** OrderGroupsService thật, chỉ thay model kế hoạch: nhóm đang giao cho `assigned` (null = chưa có người đóng). */
function core(assigned: Types.ObjectId | null): OrderGroupsService {
  const plans = assigned ? [{ order_group_id: GROUP, assigned_packer_id: assigned, assigned_packer_name: 'Lan' }] : [];
  const planModel = { find: () => ({ select: () => ({ lean: () => Promise.resolve(plans) }) }) };
  const deps = Array.from({ length: 14 }, (_, i) => (i === 6 ? planModel : {}));
  return new (OrderGroupsService as unknown as new (...args: unknown[]) => OrderGroupsService)(...deps);
}

const pass = (assigned: Types.ObjectId | null, role: UserRole, method: string): Promise<boolean> =>
  new PackerAccessGuard(core(assigned)).canActivate({
    switchToHttp: () => ({ getRequest: () => ({ user: user(role), method, params: { groupId: id } }) }),
  } as unknown as ExecutionContext);

describe('Đóng gói: nhóm giao cho ai thì chỉ người đó và Admin làm được', () => {
  it('guard gắn ở cả controller kế hoạch đóng gói', () => {
    expect(Reflect.getMetadata('__guards__', PackingPlanController)).toContain(PackerAccessGuard);
  });

  it.each(['GET', 'POST'])('%s: người được giao, Admin và nhóm chưa có người đóng thì qua; người đóng khác bị chặn', async (method) => {
    await expect(pass(ME, UserRole.PACKAGING_STAFF, method)).resolves.toBe(true);
    await expect(pass(null, UserRole.PACKAGING_STAFF, method)).resolves.toBe(true);
    await expect(pass(OTHER, UserRole.ADMIN, method)).resolves.toBe(true);
    await expect(pass(OTHER, UserRole.PACKAGING_STAFF, method)).rejects.toMatchObject(NOT_MINE);
  });

  it('nhân viên kho vẫn đọc được kế hoạch (kiểm hàng trả) nhưng không đóng nhóm đang giao cho người khác', async () => {
    await expect(pass(OTHER, UserRole.WAREHOUSE_STAFF, 'GET')).resolves.toBe(true);
    await expect(pass(OTHER, UserRole.WAREHOUSE_STAFF, 'POST')).rejects.toMatchObject(NOT_MINE);
  });

  it('chi tiết nhóm, quyết định thiếu hàng, phiếu, tem, nhãn, vận đơn của nhóm người khác đều bị chặn', async () => {
    const groups = core(OTHER);
    jest.spyOn(groups, 'findOrderGroupById').mockResolvedValue({ _id: GROUP } as never);
    const picking = { decidePartial: jest.fn() };
    const orderGroups = new (OrderGroupsController as unknown as new (...a: unknown[]) => OrderGroupsController)(groups, {}, picking);
    const print = new DocumentsController({} as never, groups);
    const shipments = new (ShipmentsController as unknown as new (...a: unknown[]) => ShipmentsController)(
      { getShipment: jest.fn().mockResolvedValue({ order_group_id: GROUP }) }, {}, groups, {},
    );
    const shipping = new ShippingController({} as never, groups);
    const res = {} as never;
    const calls: (() => Promise<unknown>)[] = [
      () => orderGroups.findOne(id, {}, packer),
      () => orderGroups.linked(id, packer),
      () => orderGroups.decidePartial(id, { approve: true, expected_version: 1 }, packer),
      () => print.packingSlip(id, {}, packer, res),
      () => print.shippingLabelCodes(id, packer),
      () => print.shippingLabel(id, packer, res),
      () => print.shippingLabels({ group_ids: id }, packer, res),
      () => print.groupLabel(id, {}, packer, res),
      () => shipments.byGroup(id, packer),
      () => shipments.carrierLabel('s', packer),
      () => shipping.packagingOptions(id, {} as never, packer),
    ];
    for (const call of calls) await expect(call()).rejects.toMatchObject(NOT_MINE);
    expect(picking.decidePartial).not.toHaveBeenCalled();
  });

  it('tóm tắt hàng đợi bỏ nhóm giao cho người đóng khác', async () => {
    const plan = { order_group_id: GROUP, assigned_packer_id: OTHER };
    const controller = new PackingPlansController(
      { listActiveByGroupIds: jest.fn().mockResolvedValue([plan]) } as never,
      { describeGroups: jest.fn().mockResolvedValue([{ orderGroupId: id }]) } as never,
    );
    await expect(controller.summary(packer, id)).resolves.toEqual({ groups: [], summaries: [] });
  });
});
