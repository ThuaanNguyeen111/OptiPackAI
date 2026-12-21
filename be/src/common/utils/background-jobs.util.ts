import type { Logger } from '@nestjs/common';
import type { SchedulerRegistry } from '@nestjs/schedule';

/**
 * ===================================================================
 * 21/12/2026 (Thuận chốt) — TẮT VIỆC NỀN Ở BE MÁY DEV
 * ===================================================================
 * BE máy dev và BE trên server dùng CHUNG database Atlas (Secret k8s tạo từ be/.env).
 * Cả hai cùng chạy cron (báo website, đẩy tồn, kéo đơn sàn…) nên tranh việc của nhau:
 * VD 21/12 BE máy dev nhặt dòng báo trả hàng của Chợ Phiên rồi gửi tới localhost:4001
 * (không có gì chạy) → lỗi 8 lần, dừng hẳn ("Báo website lỗi" trên web deploy).
 *
 * DISABLE_BACKGROUND_JOBS=true trong be/.env máy dev → dừng MỌI @Cron sau khi app khởi động;
 * API vẫn chạy bình thường. Server: k8s/base/configmap.yaml đặt 'false' (ConfigMap nạp sau
 * Secret nên ghi đè, kể cả khi be/.env có true).
 * ===================================================================
 */
export function isBackgroundJobsDisabled(env: Record<string, string | undefined>): boolean {
  const flag = env.DISABLE_BACKGROUND_JOBS?.trim().toLowerCase();
  return flag === 'true' || flag === '1';
}

/** Dừng mọi cron đã đăng ký; trả số cron đã dừng. */
export function stopBackgroundJobs(registry: Pick<SchedulerRegistry, 'getCronJobs'>, logger: Pick<Logger, 'warn'>): number {
  const jobs = registry.getCronJobs();
  for (const job of jobs.values()) void job.stop();
  logger.warn(
    `DISABLE_BACKGROUND_JOBS=true — đã dừng ${String(jobs.size)} việc nền (cron). Chỉ dùng ở máy dev; server phải để false.`,
  );
  return jobs.size;
}
