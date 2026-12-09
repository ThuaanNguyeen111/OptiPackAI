import { Types } from 'mongoose';
import { PackingGuideMemoryService } from './packing-guide-memory.service';

function build(rows: unknown[] = []) {
  const create = jest.fn();
  const updateOne = jest.fn();
  const exists = jest.fn();
  const chain = { sort: () => chain, limit: () => chain, lean: () => Promise.resolve(rows) };
  const find = jest.fn(() => chain);
  const countDocuments = jest.fn().mockResolvedValue(rows.length);
  const model = { create, updateOne, exists, find, countDocuments };
  const service = new PackingGuideMemoryService({} as never, {} as never, model as never);
  return { service, create, updateOne, exists, find };
}

describe('PackingGuideMemoryService — góp ý hướng dẫn AI (AOFP-489)', () => {
  const ids = { planId: new Types.ObjectId(), groupId: new Types.ObjectId() };

  it('lưu góp ý kèm bản chụp hướng dẫn', async () => {
    const { service, create } = build();
    await service.addFeedback({
      ...ids,
      parcelNo: 1,
      topic: 'wrong_step',
      comment: 'Bước 3 sai thứ tự',
      guideSource: 'ai',
      aiModel: 'm',
      summary: 'tóm tắt',
      steps: [{ step: 1, instruction: 'a', tip: null }],
      boxCode: 'CTN-1',
      userId: new Types.ObjectId().toString(),
      email: 'nv@x.vn',
    });
    const saved = (create.mock.calls[0] as [Record<string, unknown>])[0];
    expect(saved.topic).toBe('wrong_step');
    expect(saved.step_count).toBe(1);
    expect(JSON.parse(saved.steps_snapshot as string)).toHaveLength(1);
  });

  it('liệt kê và trả số chưa xem; chỉ chưa xem khi unreviewed', async () => {
    const row = { _id: new Types.ObjectId(), plan_id: ids.planId, order_group_id: ids.groupId, parcel_no: 1, topic: 'other', comment: 'x', guide_source: 'template', ai_model: null, guide_summary: '', step_count: 0, box_code: null, steps_snapshot: 'hỏng', submitted_by_email: 'a', created_at: new Date(), reviewed_at: null };
    const { service, find } = build([row]);
    const res = await service.listFeedback({ unreviewed: true, limit: 10 });
    expect(find).toHaveBeenCalledWith({ reviewed_at: null });
    expect(res.unreviewed).toBe(1);
    expect(res.items[0]?.steps).toEqual([]);
  });

  it('đánh dấu đã xem: có góp ý thì true, không có thì false', async () => {
    const id = new Types.ObjectId().toString();
    const a = build();
    a.updateOne.mockResolvedValue({ matchedCount: 1 });
    expect(await a.service.markFeedbackReviewed(id, id)).toBe(true);
    const b = build();
    b.updateOne.mockResolvedValue({ matchedCount: 0 });
    b.exists.mockResolvedValue(null);
    expect(await b.service.markFeedbackReviewed(id, id)).toBe(false);
  });
});
