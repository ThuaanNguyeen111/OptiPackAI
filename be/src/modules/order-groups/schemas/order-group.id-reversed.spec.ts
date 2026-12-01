import mongoose from 'mongoose';
import { OrderGroupSchema } from './order-group.schema';
import { reverseHexId } from '../utils/group-id-search.util';

describe('OrderGroupSchema — id_reversed', () => {
  const Model = mongoose.model('OrderGroupIdReversedSpec', OrderGroupSchema);

  it('nhóm mới tự có id_reversed = mã nhóm viết ngược (hook validate)', async () => {
    const doc = new Model({});
    await doc.validate().catch(() => undefined); // thiếu field bắt buộc cũng không sao, hook chạy trước
    expect(doc.id_reversed).toBe(reverseHexId(doc._id.toHexString()));
  });

  it('có index cho id_reversed', () => {
    expect(OrderGroupSchema.indexes().some(([keys]) => 'id_reversed' in keys)).toBe(true);
  });

  it('sinh mã nghiệp vụ theo ngày Việt Nam và giữ nguyên qua lần kiểm tra sau', async () => {
    const doc = new Model({ created_at: new Date('2026-11-28T18:00:00.000Z') });
    await doc.validate().catch(() => undefined);
    const code = doc.group_code;
    expect(code).toMatch(/^NG-261129-[0-9A-F]{10}$/);
    await doc.validate().catch(() => undefined);
    expect(doc.group_code).toBe(code);
    expect(OrderGroupSchema.indexes()).toContainEqual([
      { group_code: 1 },
      expect.objectContaining({ unique: true, partialFilterExpression: { group_code: { $type: 'string' } } }),
    ]);
  });
});
