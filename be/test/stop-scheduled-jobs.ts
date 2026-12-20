import type { INestApplication } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';

/**
 * AOFP-659 — e2e dựng cả AppModule nên các cron thật (tự tính kế hoạch 10 giây,
 * backfill nhóm 5 phút…) chạy song song với test và tranh dữ liệu (vd. cron tính
 * kế hoạch trước → test gọi compute() nhận 409 PACKING_PLAN_COMPUTING). Dừng hết
 * ngay sau app.init(); test tự gọi đúng hàm cần kiểm.
 */
export async function stopScheduledJobs(app: INestApplication): Promise<void> {
  const registry = app.get(SchedulerRegistry);
  for (const job of registry.getCronJobs().values()) await job.stop();
  for (const name of registry.getIntervals()) registry.deleteInterval(name);
  for (const name of registry.getTimeouts()) registry.deleteTimeout(name);
}
