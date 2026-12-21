import { parentPort, workerData } from 'worker_threads';
import { solveBucket, type BucketInput } from './solve-bucket';

// AOFP-681 — chạy trong worker thread (solve-bucket.runner.ts): lỗi ném ra thành sự kiện 'error' bên luồng chính.
parentPort?.postMessage(solveBucket(workerData as BucketInput));
