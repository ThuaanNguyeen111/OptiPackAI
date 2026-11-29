import mongoose, { type Types } from 'mongoose';
import { generateGroupCode } from '../src/modules/order-groups/utils/group-code.util';

async function run(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI');
  const conn = await mongoose.createConnection(uri).asPromise();
  try {
    const db = conn.db;
    if (!db) throw new Error('Không mở được database');
    const groups = db.collection<{ _id: Types.ObjectId; created_at?: Date; group_code?: string | null }>('order_groups');
    const missing = { group_code: null };
    const total = await groups.countDocuments(missing);
    console.log(`${String(total)} nhóm đơn chưa có mã nghiệp vụ.`);
    if (!process.argv.includes('--apply')) return;

    await groups.createIndex(
      { group_code: 1 },
      { unique: true, partialFilterExpression: { group_code: { $type: 'string' } } },
    );
    let updated = 0;
    for (;;) {
      const batch = await groups.find(missing, { projection: { created_at: 1 } }).limit(500).toArray();
      if (batch.length === 0) break;
      const result = await groups.bulkWrite(batch.map((group) => ({
        updateOne: {
          filter: { _id: group._id, ...missing },
          update: { $set: { group_code: generateGroupCode(group.created_at ?? group._id.getTimestamp()) } },
        },
      })));
      updated += result.modifiedCount;
    }
    console.log(`Đã bổ sung mã cho ${String(updated)} nhóm đơn.`);
  } finally {
    await conn.close();
  }
}

void run().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
