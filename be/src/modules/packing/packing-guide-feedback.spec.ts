import { Types } from 'mongoose';
import { PackingGuideMemoryService } from './packing-guide-memory.service';

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- kiểu mock suy ra
function build(rows: unknown[] = [], one: unknown = null) {
  const create = jest.fn();
  const updateOne = jest.fn();
  const exists = jest.fn();
  const chain = { sort: () => chain, limit: () => chain, select: () => chain, lean: () => Promise.resolve(rows) };
  const single = { sort: () => single, select: () => single, lean: () => Promise.resolve(one) };
  const find = jest.fn(() => chain);
  const findOne = jest.fn(() => single);
  const findById = jest.fn(() => single);
  const countDocuments = jest.fn().mockResolvedValue(rows.length);
  const model = { create, updateOne, exists, find, findOne, findById, countDocuments };
  const service = new PackingGuideMemoryService({} as never, {} as never, model as never);
  return { service, create, updateOne, exists, find, findOne };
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
      productTypes: ['trousers', 't_shirt', 't_shirt'],
      suggestedBoxCode: null,
    });
    const saved = (create.mock.calls[0] as [Record<string, unknown>])[0];
    expect(saved.topic).toBe('wrong_step');
    expect(saved.type_key).toBe('t_shirt+trousers');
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

  describe('AOFP-490 — Admin duyệt rồi AI mới dùng', () => {
    const id = new Types.ObjectId().toString();

    it('duyệt góp ý chọn thùng thì bật luật, không thành lưu ý prompt', async () => {
      const { service, updateOne } = build([], { topic: 'box_choice', comment: 'nên dùng CTN-002', decision: null, suggested_box_code: 'CTN-002' });
      updateOne.mockResolvedValue({ matchedCount: 1 });
      expect(await service.decideFeedback(id, { decision: 'approved' }, id)).toBe('ok');
      const set = (updateOne.mock.calls[0] as [unknown, { $set: Record<string, unknown> }])[1].$set;
      expect(set).toMatchObject({ decision: 'approved', rule_active: true, ai_note: null });
    });

    it('duyệt góp ý hướng dẫn thì lưu ý = câu Admin sửa (hoặc nội dung góp ý)', async () => {
      const a = build([], { topic: 'unclear', comment: 'Nói rõ gập theo chiều dài', decision: null, suggested_box_code: null });
      a.updateOne.mockResolvedValue({ matchedCount: 1 });
      await a.service.decideFeedback(id, { decision: 'approved', note: '  ' }, id);
      expect((a.updateOne.mock.calls[0] as [unknown, { $set: Record<string, unknown> }])[1].$set).toMatchObject({
        ai_note: 'Nói rõ gập theo chiều dài',
        rule_active: false,
      });
      const b = build([], { topic: 'unclear', comment: 'x', decision: null, suggested_box_code: null });
      b.updateOne.mockResolvedValue({ matchedCount: 1 });
      await b.service.decideFeedback(id, { decision: 'approved', note: 'Gập áo theo chiều dài' }, id);
      expect((b.updateOne.mock.calls[0] as [unknown, { $set: Record<string, unknown> }])[1].$set.ai_note).toBe('Gập áo theo chiều dài');
    });

    it('từ chối thì AI không dùng gì', async () => {
      const { service, updateOne } = build([], { topic: 'box_choice', comment: 'x', decision: null, suggested_box_code: 'CTN-002' });
      updateOne.mockResolvedValue({ matchedCount: 1 });
      await service.decideFeedback(id, { decision: 'rejected' }, id);
      expect((updateOne.mock.calls[0] as [unknown, { $set: Record<string, unknown> }])[1].$set).toMatchObject({
        decision: 'rejected',
        rule_active: false,
        ai_note: null,
      });
    });

    it('không có góp ý → missing; đã quyết định → decided, không ghi đè', async () => {
      expect(await build([], null).service.decideFeedback(id, { decision: 'approved' }, id)).toBe('missing');
      const done = build([], { topic: 'other', comment: 'x', decision: 'approved', suggested_box_code: null });
      expect(await done.service.decideFeedback(id, { decision: 'rejected' }, id)).toBe('decided');
      expect(done.updateOne).not.toHaveBeenCalled();
    });

    it('luật thùng tìm theo đúng tập loại sản phẩm, chỉ luật đang bật', async () => {
      const rule = { _id: new Types.ObjectId(), suggested_box_code: 'CTN-002', product_types: ['t_shirt', 'trousers'] };
      const { service, findOne } = build([], rule);
      expect(await service.boxPreferenceFor(['trousers', 't_shirt'])).toMatchObject({ boxCode: 'CTN-002' });
      expect(findOne).toHaveBeenCalledWith({ type_key: 't_shirt+trousers', topic: 'box_choice', rule_active: true });
      expect(await service.boxPreferenceFor([])).toBeNull();
    });

    it('lưu ý cho prompt: cùng loại trước, góp ý chung được, loại khác bị bỏ, tối đa 3', async () => {
      const rows = [
        { ai_note: 'chung', product_types: [] },
        { ai_note: 'giày', product_types: ['shoes'] },
        { ai_note: 'áo', product_types: ['t_shirt'] },
        { ai_note: 'áo + quần', product_types: ['t_shirt', 'trousers'] },
        { ai_note: 'áo 2', product_types: ['t_shirt'] },
      ];
      const { service, find } = build(rows);
      expect(await service.pickGuideNotes(['t_shirt', 'trousers'])).toEqual(['áo + quần', 'áo', 'áo 2']);
      expect(find).toHaveBeenCalledWith({ decision: 'approved', topic: { $ne: 'box_choice' }, ai_note: { $ne: null } });
    });
  });
});
