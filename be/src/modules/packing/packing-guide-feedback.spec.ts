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

  describe('AOFP-772 — đề xuất bước đặt món, luật thứ tự, +1', () => {
    const id = new Types.ObjectId().toString();
    const admin = new Types.ObjectId().toString();
    const staff = new Types.ObjectId();
    const edits = [
      { step: 1, sku: 'KINH-001', before: { instruction: 'Đặt KINH-001 vào thùng.', tip: null }, after: { instruction: 'Bọc xốp hơi KINH-001 rồi đặt sát đáy.', tip: 'Dễ vỡ.' } },
      { step: 2, sku: 'ATHUN-021', before: { instruction: 'Đặt ATHUN-021.', tip: null }, after: { instruction: 'Gập đôi ATHUN-021, đặt lên trên.', tip: null } },
    ];
    const proposal = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
      _id: new Types.ObjectId(id),
      plan_id: ids.planId,
      order_group_id: ids.groupId,
      parcel_no: 2,
      topic: 'step_edit',
      comment: 'Sửa câu bước 1, 2; Đổi thứ tự đặt',
      decision: null,
      box_code: 'CTN-005',
      guide_summary: 'Dùng thùng CTN-005 cho 2 món.',
      steps_snapshot: JSON.stringify([
        { step: 1, instruction: 'Đặt KINH-001 vào thùng.', tip: null },
        { step: 2, instruction: 'Đặt ATHUN-021.', tip: null },
      ]),
      step_edits: JSON.stringify(edits),
      order_item_keys: ['ATHUN-021#1', 'KINH-001#1'],
      order_types: ['tshirt', 'accessory'],
      product_types: ['tshirt', 'accessory'],
      facts_payload: '{"steps":[]}',
      submitted_by: staff,
      ...extra,
    });
    // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- kiểu mock suy ra
    function withExamples(row: unknown) {
      const built = build([], row);
      const exampleUpdate = jest.fn().mockResolvedValue({});
      const notify = jest.fn().mockResolvedValue({});
      const service = new PackingGuideMemoryService(
        {} as never,
        { updateOne: exampleUpdate } as never,
        { create: built.create, updateOne: built.updateOne, find: built.find, findOne: built.findOne, findById: jest.fn(() => ({ lean: () => Promise.resolve(row) })) } as never,
        { notify } as never,
      );
      built.updateOne.mockResolvedValue({ matchedCount: 1 });
      return { ...built, service, exampleUpdate, notify };
    }
    const setOf = (updateOne: jest.Mock): Record<string, unknown> => (updateOne.mock.calls[0] as [unknown, { $set: Record<string, unknown> }])[1].$set;

    it('lưu đề xuất: chủ đề step_edit, bản trước / sau từng bước dạng chuỗi JSON, khoá theo tập loại sản phẩm', async () => {
      const { service, create } = build();
      await service.addStepProposal({
        ...ids,
        parcelNo: 2,
        comment: 'Sửa câu bước 1',
        reasonCode: 'safer',
        guideSource: 'ai',
        aiModel: 'm',
        summary: 'tóm tắt',
        steps: [{ step: 1, instruction: 'a', tip: null }],
        boxCode: 'CTN-005',
        userId: staff.toString(),
        email: 'nv@x.vn',
        productTypes: ['tshirt', 'accessory', 'tshirt'],
        stepEdits: edits,
        orderItemKeys: ['B#1', 'A#1'],
        orderTypes: ['tshirt', 'accessory'],
        factsPayload: '{}',
      });
      const saved = (create.mock.calls[0] as [Record<string, unknown>])[0];
      expect(saved).toMatchObject({ topic: 'step_edit', type_key: 'accessory+tshirt', reason_code: 'safer', order_types: ['tshirt', 'accessory'] });
      expect(typeof saved.step_edits).toBe('string');
      expect(JSON.parse(saved.step_edits as string)).toHaveLength(2);
    });

    it('duyệt từng phần: chỉ câu bước 2 thành ví dụ mẫu, thứ tự không duyệt thì không thành luật; người gửi được báo', async () => {
      const { service, updateOne, exampleUpdate, notify } = withExamples(proposal());
      expect(await service.decideFeedback(id, { decision: 'approved', approveSteps: [2], approveOrder: false }, admin)).toBe('ok');
      expect(setOf(updateOne)).toMatchObject({ decision: 'approved', approved_steps: [2], order_approved: false, rule_active: false, ai_note: null });
      const example = (exampleUpdate.mock.calls[0] as [unknown, { $set: { steps: { step: number; instruction: string }[]; user_payload: string } }])[1].$set;
      expect(example.steps.map((s) => s.instruction)).toEqual(['Đặt KINH-001 vào thùng.', 'Gập đôi ATHUN-021, đặt lên trên.']);
      expect(example.user_payload).toBe('{"steps":[]}');
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ recipientUserId: staff.toString(), title: 'Đề xuất sửa bước đặt món đã được duyệt' }));
    });

    it('duyệt cả đề xuất: thứ tự thành luật đang bật; Admin sửa lại câu trước khi duyệt thì dùng câu của Admin', async () => {
      const { service, updateOne, exampleUpdate } = withExamples(proposal());
      await service.decideFeedback(id, { decision: 'approved', editedSteps: [{ step: 1, instruction: 'Bọc KINH-001 hai lớp xốp hơi.', tip: null }] }, admin);
      expect(setOf(updateOne)).toMatchObject({ approved_steps: [1, 2], order_approved: true, rule_active: true });
      const example = (exampleUpdate.mock.calls[0] as [unknown, { $set: { steps: { instruction: string; tip: string }[] } }])[1].$set;
      expect(example.steps[0]).toMatchObject({ instruction: 'Bọc KINH-001 hai lớp xốp hơi.', tip: '' });
    });

    it('thứ tự không viết được theo loại sản phẩm (có món chưa phân loại) thì duyệt cũng không thành luật', async () => {
      const { service, updateOne } = withExamples(proposal({ order_types: [] }));
      await service.decideFeedback(id, { decision: 'approved', approveSteps: [] }, admin);
      expect(setOf(updateOne)).toMatchObject({ order_approved: true, rule_active: false });
    });

    it('từ chối không có lý do → reason_required; có lý do → không sinh ví dụ mẫu, không sinh luật, báo người gửi kèm lý do', async () => {
      const a = withExamples(proposal());
      expect(await a.service.decideFeedback(id, { decision: 'rejected', note: '  ' }, admin)).toBe('reason_required');
      expect(a.updateOne).not.toHaveBeenCalled();
      const b = withExamples(proposal());
      expect(await b.service.decideFeedback(id, { decision: 'rejected', note: 'Câu dài hơn bản cũ' }, admin)).toBe('ok');
      expect(setOf(b.updateOne)).toMatchObject({ decision: 'rejected', approved_steps: [], order_approved: false, rule_active: false, decision_note: 'Câu dài hơn bản cũ' });
      expect(b.exampleUpdate).not.toHaveBeenCalled();
      expect(b.notify).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Câu dài hơn bản cũ') as string }));
    });

    it('duyệt mà không tick thay đổi nào → nothing_approved', async () => {
      const { service, updateOne } = withExamples(proposal());
      expect(await service.decideFeedback(id, { decision: 'approved', approveSteps: [], approveOrder: false }, admin)).toBe('nothing_approved');
      expect(updateOne).not.toHaveBeenCalled();
    });

    it('luật thứ tự: tra theo tập loại sản phẩm, chỉ luật đang bật; tắt / bật lại được', async () => {
      const { service, findOne, updateOne } = build([], { _id: new Types.ObjectId(id), order_types: ['tshirt', 'accessory'] });
      expect(await service.orderRuleFor(['tshirt', 'accessory', 'tshirt'])).toEqual({ feedbackId: id, typeOrder: ['tshirt', 'accessory'] });
      expect(findOne).toHaveBeenCalledWith({ type_key: 'accessory+tshirt', topic: 'step_edit', rule_active: true });
      expect(await service.orderRuleFor([])).toBeNull();
      updateOne.mockResolvedValue({ matchedCount: 1 });
      expect(await service.setRuleActive(id, false)).toBe(true);
      expect((updateOne.mock.calls[0] as [Record<string, unknown>])[0]).toMatchObject({ decision: 'approved', $or: [{ topic: 'box_choice' }, { topic: 'step_edit', order_approved: true }] });
    });

    it('+1: dùng $addToSet nên một người bấm hai lần vẫn tính một; góp ý đúng bước + cùng loại hàng xếp theo số người +1', async () => {
      const me = new Types.ObjectId();
      const findOneAndUpdate = jest.fn().mockResolvedValue({ supporters: [me] });
      const rows = [
        { _id: new Types.ObjectId(), plan_id: ids.planId, order_group_id: ids.groupId, parcel_no: 1, topic: 'unclear', comment: 'ít người', steps_snapshot: '[]', supporters: [] },
        { _id: new Types.ObjectId(), plan_id: ids.planId, order_group_id: ids.groupId, parcel_no: 1, topic: 'unclear', comment: 'nhiều người', steps_snapshot: '[]', supporters: [me, new Types.ObjectId()] },
      ];
      const chain = { sort: () => chain, limit: () => chain, lean: () => Promise.resolve(rows) };
      const find = jest.fn(() => chain);
      const service = new PackingGuideMemoryService({} as never, {} as never, { findOneAndUpdate, find } as never);
      expect(await service.support(id, me.toString())).toBe(1);
      const [filter, update] = findOneAndUpdate.mock.calls[0] as [Record<string, unknown>, { $addToSet: { supporters: Types.ObjectId } }];
      expect(String(update.$addToSet.supporters)).toBe(me.toString());
      expect(filter).toHaveProperty('submitted_by');
      const similar = await service.similarFeedback(['tshirt'], 3, me.toString());
      expect(find).toHaveBeenCalledWith({ type_key: 'tshirt', step_no: 3, topic: { $nin: ['box_choice', 'step_edit'] }, decision: { $ne: 'rejected' } });
      expect(similar.map((f) => [f.comment, f.supportCount, f.supportedByMe])).toEqual([['nhiều người', 2, true], ['ít người', 0, false]]);
    });
  });
});
