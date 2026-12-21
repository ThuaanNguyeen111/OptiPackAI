import mongoose, { Types } from 'mongoose';
import { storeCollectionName } from '../src/modules/storefront/store-collections';

/**
 * ===================================================================
 * BỎ QUA DÒNG "BÁO WEBSITE LỖI" KHÔNG THỂ GỬI ĐƯỢC NỮA (21/12/2026)
 * ===================================================================
 * Dòng báo trạng thái lên website (`marketplace_status_outbox`) lỗi 8 lần thì dừng ở `failed` và
 * hiện ở Kết nối sàn → "Báo website lỗi" + ô "Ghi ngược sàn lỗi" trên Tổng quan. Nếu website không còn
 * đối tượng để nhận (VD phiếu trả hàng phía website đã bị xoá → website trả 404) thì bấm "Gửi lại"
 * cũng lỗi tiếp. Script này đánh dấu các dòng đó `skipped` (giống lúc hệ thống tự bỏ qua) kèm ghi chú.
 *
 *   cd be
 *   npx ts-node -r dotenv/config scripts/skip-failed-writebacks.ts                       # chạy thử: liệt kê mọi dòng failed
 *   npx ts-node -r dotenv/config scripts/skip-failed-writebacks.ts --group=NG-261221-549C751FBA
 *   ... thêm --apply để ghi thật
 *
 * Với dòng trả hàng (`return_status`), script in thêm: phiếu trả hàng phía website (theo external_ref)
 * CÒN hay KHÔNG CÒN — còn thì nên bật website rồi bấm "Gửi lại" thay vì bỏ qua.
 * Chỉ đổi state/last_error/sent_at của dòng outbox; không đụng đơn, nhóm, phiếu trả hàng hay website.
 * ===================================================================
 */
interface Args { codes: string[]; apply: boolean }

function argsOf(): Args {
  const codes: string[] = [];
  let apply = false;
  for (const arg of process.argv.slice(2)) {
    if (arg === '--apply') apply = true;
    else if (arg.startsWith('--group=')) codes.push(arg.slice('--group='.length).trim().toUpperCase());
    else throw new Error(`Cờ không biết: ${arg}. Dùng --group=<mã nhóm> (nhiều lần, tuỳ chọn), --apply.`);
  }
  return { codes, apply };
}

const NOTE = 'Bỏ qua bằng script skip-failed-writebacks (21/12/2026): website không còn đối tượng nhận.';

async function main(): Promise<void> {
  const { codes, apply } = argsOf();
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI (chạy với -r dotenv/config trong thư mục be/).');
  await mongoose.connect(uri);
  const db = mongoose.connection.db;
  if (!db) throw new Error('Không mở được database.');

  const groups = db.collection('order_groups');
  const filter: Record<string, unknown> = { state: 'failed' };
  if (codes.length > 0) {
    const found = await groups.find({ group_code: { $in: codes } }).project({ _id: 1, group_code: 1 }).toArray();
    const missing = codes.filter((c) => !found.some((g) => g.group_code === c));
    if (missing.length > 0) throw new Error(`Không thấy nhóm: ${missing.join(', ')}`);
    filter.order_group_id = { $in: found.map((g) => g._id as Types.ObjectId) };
  }

  const rows = await db.collection('marketplace_status_outbox').find(filter).sort({ event_time: 1 }).toArray();
  console.log(`${apply ? 'GHI THẬT' : 'CHẠY THỬ'} — ${String(rows.length)} dòng failed.`);
  for (const row of rows) {
    const group = await groups.findOne({ _id: row.order_group_id as Types.ObjectId }, { projection: { group_code: 1 } });
    let website = '';
    if (row.kind === 'return_status' && row.return_request_id) {
      const rma = await db.collection('return_requests').findOne(
        { _id: row.return_request_id as Types.ObjectId },
        { projection: { platform: 1, external_ref: 1, rma_code: 1, source: 1 } },
      );
      const ref = typeof rma?.external_ref === 'string' ? rma.external_ref : null;
      const platform = typeof rma?.platform === 'string' ? rma.platform : '';
      if (!rma) website = ' · phiếu trả hàng OptiPack: KHÔNG CÒN';
      else if (!ref || !Types.ObjectId.isValid(ref) || !['aurelle', 'chophien'].includes(platform)) website = ` · phiếu ${String(rma.rma_code ?? '')} (${platform}) — không tra được phía website`;
      else {
        const store = platform === 'chophien' ? 'chophien' : 'aurelle';
        const onWeb = await db.collection(storeCollectionName(store, 'storefront_return_requests')).countDocuments({ _id: new Types.ObjectId(ref) });
        website = ` · phiếu ${String(rma.rma_code ?? '')} (${platform}) phía website: ${onWeb > 0 ? 'CÒN → nên bật website rồi bấm Gửi lại' : 'KHÔNG CÒN → bỏ qua được'}`;
      }
    }
    console.log(`- ${String(row.kind ?? 'order_status')}/${String(row.status)} · nhóm ${String(group?.group_code ?? row.order_group_id)} · ${String(row.attempts)} lần · ${String(row.last_error ?? '')}${website}`);
  }

  if (apply && rows.length > 0) {
    const res = await db.collection('marketplace_status_outbox').updateMany(
      { _id: { $in: rows.map((r) => r._id) }, state: 'failed' },
      { $set: { state: 'skipped', sent_at: new Date(), last_error: NOTE } },
    );
    console.log(`Đã đánh dấu bỏ qua ${String(res.modifiedCount)} dòng.`);
  } else if (!apply) {
    console.log('Chưa ghi gì. Thêm --apply để đánh dấu bỏ qua.');
  }
  await mongoose.disconnect();
}

main().catch(async (error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
