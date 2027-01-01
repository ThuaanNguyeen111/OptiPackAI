import mongoose, { type ClientSession, type Collection, type Connection, type Types } from 'mongoose';
import { storeDb } from '../../src/modules/storefront/store-collections';

/** Kho demo mà các lệnh này được phép đụng tới. */
export const WAREHOUSE_ID = new mongoose.Types.ObjectId('6b06f5141c6f4f271563f943');
export const STORES = ['aurelle', 'chophien'] as const;
export type Store = (typeof STORES)[number];

export interface Doc { _id: Types.ObjectId; [key: string]: unknown }
export type Table = (name: string) => Collection<Doc>;

/** Giá Chợ Phiên = 85% giá AURELLE, làm tròn xuống nghìn (cùng cách nạp catalog ngày 03/12). */
export const dealPrice = (price: number): number => Math.max(1000, Math.floor((price * 0.85) / 1000) * 1000);

export const storeTable = (connection: Connection, store: Store): Table => {
  const db = storeDb(connection, store);
  return (name) => db.collection<Doc>(name);
};

export function fail(message: string): never {
  throw new Error(message);
}

/** Shop đang kết nối của sàn (không đoán theo biến môi trường). */
export async function shopIdOf(table: Table, platform: Store): Promise<string> {
  const ids = await table('marketplace_shops').distinct('shop_id', { platform, is_active: true });
  if (ids.length !== 1) fail(`Sàn ${platform} phải có đúng 1 shop đang kết nối, đang thấy ${String(ids.length)}.`);
  return String(ids[0]);
}

/** Cùng hồ sơ đóng gói với SKU mẫu: số đo, loại hàng, túi zip, mô hình 3D. */
const PROFILE_FIELDS = [
  'dimension', 'marketplace_dimension', 'fabric_gsm', 'is_fragile', 'orientation_rule', 'max_stack_load_kg', 'product_category',
  'zip_bag_code', 'zip_bag_folded', 'can_fold_in_half', 'outer_requirement', 'has_brand_box', 'compressible_pct', 'has_sharp_edges', 'model_id',
  'packaging_profile_status', 'profile_confirmed_by', 'profile_confirmed_at',
];
export const profileOf = (source: Doc): Record<string, unknown> =>
  Object.fromEntries(PROFILE_FIELDS.filter((f) => source[f] !== undefined).map((f) => [f, source[f]]));

export async function inTransaction(connection: Connection, work: (session: ClientSession) => Promise<void>): Promise<void> {
  const session = await connection.startSession();
  try {
    await session.withTransaction(() => work(session));
  } finally {
    await session.endSession();
  }
}

/** Chạy lệnh: mặc định chạy thử, `--apply` mới ghi. `flags` = cờ khác được phép. */
export async function runScript(work: (connection: Connection, apply: boolean, args: string[]) => Promise<void>, flags: string[] = []): Promise<void> {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => !['--apply', ...flags].includes(a));
  if (unknown.length > 0) fail(`Tham số không hợp lệ: ${unknown.join(' ')}`);
  const uri = process.env.MONGODB_URI;
  if (!uri) fail('Thiếu MONGODB_URI trong be/.env');
  await mongoose.connect(uri, { autoIndex: false, autoCreate: false });
  try {
    const apply = args.includes('--apply');
    console.log(apply ? '== GHI THẬT ==' : '== CHẠY THỬ, chưa ghi gì (thêm --apply để ghi) ==');
    await work(mongoose.connection, apply, args);
  } finally {
    await mongoose.disconnect();
  }
}

export function start(job: Promise<void>): void {
  job.catch((error: unknown) => {
    console.error(`\nDỪNG: ${error instanceof Error ? error.message.replace(/mongodb\S+/g, '<uri>') : String(error)}`);
    process.exitCode = 1;
  });
}
