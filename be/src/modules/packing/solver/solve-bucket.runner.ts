import { existsSync } from 'fs';
import { join } from 'path';
import { Worker } from 'worker_threads';
import { solveBucket, type BucketInput, type BucketOutput } from './solve-bucket';

const WORKER_FILE = join(__dirname, 'solve-bucket.worker.js');

/**
 * AOFP-681 — giải 1 bài trong worker thread để luồng chính Node vẫn trả lời API. Trước đây đơn 53 món giải
 * đồng bộ 53 s trên server 1 lõi: mọi request khác (cả probe k8s) phải đợi.
 * shortcut: chạy dưới ts-node/jest (chưa có file .js đã build cạnh đây) thì giải ngay trên luồng gọi — chỉ dev/test.
 */
export function runSolveBucket(input: BucketInput): Promise<BucketOutput> {
  if (!existsSync(WORKER_FILE)) return Promise.resolve(solveBucket(input));
  return new Promise<BucketOutput>((resolve, reject) => {
    const worker = new Worker(WORKER_FILE, { workerData: input });
    let done = false;
    worker.once('message', (output: BucketOutput) => {
      done = true;
      resolve(output);
    });
    worker.once('error', (err: Error) => {
      done = true;
      reject(err);
    });
    worker.once('exit', (code: number) => {
      if (!done) reject(new Error(`Worker giải kế hoạch đóng gói dừng bất thường (mã ${String(code)}).`));
    });
  });
}
