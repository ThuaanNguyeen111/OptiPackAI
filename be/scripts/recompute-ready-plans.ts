import { NestFactory } from '@nestjs/core';
import { SchedulerRegistry } from '@nestjs/schedule';
// Bộ điều phối cron không export ở gốc gói; tắt bước bật cron của nó (xem dưới).
import { SchedulerOrchestrator } from '@nestjs/schedule/dist/scheduler.orchestrator';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AppModule } from '../src/app.module';
import { PackingPlanService } from '../src/modules/packing/packing-plan.service';
import { Order, OrderDocument } from '../src/modules/orders/schemas/order.schema';
import { recipientIdentity } from '../src/modules/packing/utils/shared-parcel.util';
import { PackingPlan, PackingPlanDocument } from '../src/modules/packing/schemas/packing-plan.schema';

/**
 * ===================================================================
 * AOFP-347 (27/11/2026) — tính lại kế hoạch `ready` theo danh mục thùng mới
 * ===================================================================
 * Kế hoạch không tự tính lại khi danh mục đổi. Gọi đúng luồng "Tính lại"
 * (PackingPlanService.recompute) rồi CHỜ CP-SAT xong cho mọi kế hoạch đang
 * `ready`. Kế hoạch đã duyệt / đang đóng / đã đóng không đụng tới. In thùng +
 * lấp đầy trước → sau để đối chiếu.
 *
 *   npx ts-node -r dotenv/config scripts/recompute-ready-plans.ts           (chạy thử)
 *   npx ts-node -r dotenv/config scripts/recompute-ready-plans.ts --apply   (ghi thật)
 *   ... --apply --group <orderGroupId>                                      (chỉ 1 nhóm)
 *   ... --mixed-recipients   chỉ kế hoạch có kiện chứa hàng của nhiều người nhận (luật cũ, issue #657)
 * 21/12/2026: be/.env trỏ DB prod — boot AppModule sẽ chạy cron trùng server, nên tắt bước bật cron
 * (SchedulerOrchestrator.onApplicationBootstrap) và dừng nếu còn cron/interval/timeout nào đăng ký.
 * ===================================================================
 */
type Parcels = { parcels: { box: { code: string }; fill_ratio: number }[] } | null;
const describe = (p: Parcels): string =>
  (p?.parcels ?? []).map((q) => `${q.box.code} ${String(Math.round(q.fill_ratio * 100))}%`).join(' + ') || '—';

/** Kiện chứa đơn của nhiều người nhận, hoặc không chắc cùng một người. */
async function mixesRecipients(orderModel: Model<OrderDocument>, parcels: { order_ids?: Types.ObjectId[] | null }[]): Promise<boolean> {
  for (const { order_ids: ids } of parcels) {
    if (!ids || ids.length < 2) continue;
    const orders = await orderModel.find({ _id: { $in: ids } }).select('recipient.full_name recipient.phone').lean();
    const who = new Set(orders.map((o) => recipientIdentity(o.recipient.full_name, o.recipient.phone)));
    if (who.size > 1 || who.has(null)) return true;
  }
  return false;
}

async function run(): Promise<void> {
  const apply = process.argv.includes('--apply');
  SchedulerOrchestrator.prototype.onApplicationBootstrap = (): void => undefined;
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const registry = app.get(SchedulerRegistry);
  const running = registry.getCronJobs().size + registry.getIntervals().length + registry.getTimeouts().length;
  if (running > 0) {
    await app.close();
    throw new Error(`Còn ${String(running)} cron/interval/timeout đang chạy — dừng để không chạy trùng server.`);
  }
  const planModel = app.get<Model<PackingPlanDocument>>(getModelToken(PackingPlan.name));
  const service = app.get(PackingPlanService);

  // --group <id>: chỉ tính lại kế hoạch của 1 nhóm đơn.
  const groupArg = process.argv[process.argv.indexOf('--group') + 1];
  const groupFilter = process.argv.includes('--group') && groupArg ? { order_group_id: new Types.ObjectId(groupArg) } : {};
  let plans = await planModel.find({ is_active: true, status: 'ready', ...groupFilter }).select('order_group_id version parcels.box.code parcels.fill_ratio parcels.order_ids').lean();
  if (process.argv.includes('--mixed-recipients')) {
    const orderModel = app.get<Model<OrderDocument>>(getModelToken(Order.name));
    const mixed: typeof plans = [];
    for (const p of plans) if (await mixesRecipients(orderModel, p.parcels)) mixed.push(p);
    plans = mixed;
  }
  console.log(`${String(plans.length)} kế hoạch ready${apply ? '' : ' (chạy thử — thêm --apply để ghi)'}.`);

  let failed = 0;
  for (const p of plans) {
    const groupId = p.order_group_id.toString();
    const before = describe(p);
    if (!apply) {
      console.log(`  - nhóm ${groupId}: ${before}`);
      continue;
    }
    try {
      const { plan, tasks } = await service.recompute(groupId, { expected_version: p.version });
      await service.runCpSat(tasks);
      const fresh = await planModel.findById(plan._id).select('parcels.box.code parcels.fill_ratio').lean();
      console.log(`  ✓ nhóm ${groupId}: ${before}  →  ${describe(fresh)}`);
    } catch (error: unknown) {
      failed += 1;
      console.log(`  ✗ nhóm ${groupId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  await app.close();
  if (failed > 0) process.exitCode = 1;
}

void run();
