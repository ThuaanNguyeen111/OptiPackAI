import {
  approveBody,
  changedSteps,
  feedbackStatus,
  initialParcels,
  itemId,
  learnedMessage,
  learnedText,
  moveItem,
  moveStep,
  procedureChanged,
  procedureProblem,
  proposalProblem,
  reconfigureBody,
  reconfigureProblem,
  reorderItem,
  type ProcedureStep,
  type ReconfigureItem,
  type ReviewItem,
} from '@/features/packing/packing-edit-model';
import { backToPickingItems, planItems, type PackingPlan } from '@/features/packing/packing-model';

/** AOFP-772 — phần thuần của các màn sửa trên app. */
const item = (orderId: string, itemKey: string, parcelNo: number | null, shareGroup: string | null = null): ReconfigureItem => ({
  orderId, platformOrderId: orderId.toUpperCase(), itemKey, sku: itemKey.split('#')[0] ?? itemKey, parcelNo, shareGroup,
});
const items = [item('o1', 'TEE#1', 1), item('o1', 'TEE#2', 1), item('o2', 'CAP#1', 2)];
const boxOf = (parcelNo: number): string => (parcelNo === 1 ? 'CTN-005' : 'CTN-001');

describe('cấu hình lại kế hoạch', () => {
  it('mặc định giữ đúng các kiện của kế hoạch; hai đơn cùng mã món không lẫn nhau', () => {
    expect(initialParcels(items, boxOf)).toEqual([
      { id: 1, scope: 'o1', boxCode: 'CTN-005', items: ['o1|TEE#1', 'o1|TEE#2'], ordered: false },
      { id: 2, scope: 'o2', boxCode: 'CTN-001', items: ['o2|CAP#1'], ordered: false },
    ]);
    const twins = initialParcels([item('o1', 'TEE#1', 1), item('o2', 'TEE#1', 2)], boxOf);
    expect(twins.map((p) => p.items)).toEqual([['o1|TEE#1'], ['o2|TEE#1']]);
  });

  it('kế hoạch tính lỗi (món chưa có kiện): mỗi đơn một kiện chờ chọn thùng; kiện gộp giữ nguyên một kiện', () => {
    const failed = initialParcels(items.map((i) => ({ ...i, parcelNo: null })), boxOf);
    expect(failed.map((p) => [p.scope, p.boxCode, p.items.length])).toEqual([['o1', '', 2], ['o2', '', 1]]);
    expect(reconfigureProblem(failed, 'BOX_TOO_TIGHT', '')).toBe('Kiện 1 chưa chọn thùng.');
    const shared = initialParcels([item('o1', 'A/TEE#1', 1, 's1'), item('o2', 'B/TEE#1', 1, 's1')], boxOf);
    expect(shared).toHaveLength(1);
    expect(shared[0]?.scope).toBe('s1');
  });

  it('chuyển món sang kiện mới rồi chuyển về: kiện hết món thì bỏ; không chuyển sang kiện của đơn khác', () => {
    const start = initialParcels(items, boxOf);
    const split = moveItem(start, 'o1|TEE#2', null);
    expect(split.map((p) => [p.id, p.boxCode, p.items])).toEqual([[1, 'CTN-005', ['o1|TEE#1']], [2, 'CTN-001', ['o2|CAP#1']], [3, '', ['o1|TEE#2']]]);
    expect(moveItem(split, 'o1|TEE#2', 1).map((p) => p.id)).toEqual([1, 2]);
    // Kiện 2 thuộc đơn khác: không chuyển, mọi kiện giữ nguyên (món không rơi mất).
    expect(moveItem(start, 'o1|TEE#2', 2)).toBe(start);
  });

  it('đổi chỗ món bằng ↑↓ thì gửi kèm cờ ordered; thiếu lý do thì báo', () => {
    const ordered = reorderItem(initialParcels(items, boxOf), 1, 1, -1);
    expect(ordered[0]).toMatchObject({ items: ['o1|TEE#2', 'o1|TEE#1'], ordered: true });
    expect(reconfigureProblem(ordered, '', '')).toBe('Chọn lý do cấu hình lại.');
    expect(reconfigureProblem(ordered, 'OTHER', 'x')).toMatch(/phải ghi rõ/);
    expect(reconfigureBody(4, ordered, items, 'BOX_TOO_TIGHT', ' ')).toEqual({
      expected_version: 4,
      reason: 'BOX_TOO_TIGHT',
      parcels: [
        { box_code: 'CTN-005', items: [{ order_id: 'o1', item_key: 'TEE#2' }, { order_id: 'o1', item_key: 'TEE#1' }], ordered: true },
        { box_code: 'CTN-001', items: [{ order_id: 'o2', item_key: 'CAP#1' }] },
      ],
    });
    expect(itemId(items[0] as ReconfigureItem)).toBe('o1|TEE#1');
  });

  it('câu báo sau khi lưu: đã thành luật, đã có N lần, có người sửa ngược, chỉ chuyển món thì không báo', () => {
    const base = { kind: 'box', count: 1, status: 'pending', contested: false, canBecomeRule: true };
    expect(learnedMessage([{ ...base, status: 'active' }])).toMatch(/đã thành luật/);
    expect(learnedMessage([{ ...base, count: 12 }])).toBe('Đã có 12 lần sửa giống bạn. Đủ nhiều thì hệ thống tự áp cho các kiện sau.');
    expect(learnedMessage([{ ...base, contested: true }])).toMatch(/sửa ngược lại/);
    expect(learnedMessage([{ ...base, kind: 'move', canBecomeRule: false }])).toBe('');
  });
});

describe('quy trình mẫu', () => {
  const step = (code: string, text: string, extra: Partial<ProcedureStep> = {}): ProcedureStep => ({ code, text, tip: null, type: 'builtin', locked: false, ...extra });
  const saved = [step('placements', '', { type: 'placements' }), step('slip', 'Đặt phiếu.', { locked: true }), step('close', 'Gập nắp.')];

  it('đổi chỗ bằng ↑↓; ở đầu / cuối thì giữ nguyên', () => {
    expect(moveStep(saved, 2, -1).map((s) => s.code)).toEqual(['placements', 'close', 'slip']);
    expect(moveStep(saved, 0, -1)).toBe(saved);
  });

  it('chỉ coi là đã sửa khi câu, mẹo hoặc thứ tự đổi; bước thiếu câu, thiếu lý do thì chưa lưu được', () => {
    expect(procedureChanged(saved, saved.map((s) => ({ ...s, text: `${s.text} ` })))).toBe(false);
    expect(procedureChanged(saved, moveStep(saved, 2, -1))).toBe(true);
    const withEmpty = [...saved, step('', '', { code: null, type: 'custom' })];
    expect(procedureProblem(withEmpty, 'faster', '')).toBe('Còn bước chưa có câu hướng dẫn.');
    expect(procedureProblem(saved, null, '')).toBe('Chọn lý do sửa.');
    expect(procedureProblem(saved, 'other', ' ')).toMatch(/phải ghi rõ/);
    expect(procedureProblem(saved, 'faster', '')).toBeNull();
  });
});

describe('đề xuất sửa bước đặt món', () => {
  const steps = [{ step: 1, instruction: 'Đặt KINH-001 sát đáy.', tip: null }, { step: 2, instruction: 'Đặt AO-A lên trên.', tip: 'Nhẹ tay.' }];
  const skuOf = (n: number): string => (n === 1 ? 'KINH-001' : 'AO-A');

  it('chỉ gửi bước đã đổi; câu mất mã SKU thì báo; không đổi gì thì báo', () => {
    const edits = changedSteps(steps, { 1: { instruction: ' Bọc xốp hơi KINH-001 rồi đặt. ', tip: '' }, 2: { instruction: 'Đặt AO-A lên trên.', tip: 'Nhẹ tay.' } });
    expect(edits).toEqual([{ step: 1, instruction: 'Bọc xốp hơi KINH-001 rồi đặt.', tip: null }]);
    expect(proposalProblem(edits, false, skuOf, 'safer', '')).toBeNull();
    expect(proposalProblem([{ step: 1, instruction: 'Bọc hộp kính.' }], false, skuOf, 'safer', '')).toBe('Bước 1: câu phải giữ nguyên mã KINH-001.');
    expect(proposalProblem([], false, skuOf, 'safer', '')).toBe('Chưa có thay đổi nào để gửi.');
    expect(proposalProblem([], true, skuOf, null, '')).toBe('Chọn lý do sửa.');
  });

  it('trạng thái đề xuất của tôi: chờ duyệt, phần được duyệt, bị từ chối kèm lý do', () => {
    const base = { id: 'a', topic: 'step_edit', comment: 'x', parcelNo: 1, createdAt: null };
    expect(feedbackStatus({ ...base, decision: null })).toMatchObject({ label: 'Chờ duyệt', tone: 'warning' });
    expect(feedbackStatus({ ...base, decision: 'approved', approvedSteps: [2], orderApproved: true })).toMatchObject({ label: 'Đã duyệt', detail: 'Được duyệt: câu bước 2; thứ tự đặt.' });
    expect(feedbackStatus({ ...base, decision: 'rejected', decisionNote: 'Câu dài hơn bản cũ' })).toMatchObject({ label: 'Bị từ chối', detail: 'Lý do: Câu dài hơn bản cũ' });
  });
});

describe('trả về lấy hàng', () => {
  const parcel = (parcelNo: number, status: string, skus: string[]): PackingPlan['parcels'][number] => ({
    parcelNo, status, box: { code: 'CTN-005', name: 'Thùng' }, estimatedWeightG: 0, actualWeightKg: null, materials: [],
    placements: skus.map((sku, i) => ({ itemKey: `${sku}#${String(i + 1)}`, sku })),
  });
  const plan = { id: 'p', version: 3, status: 'ready', failureReason: null, orders: [], totals: { parcels: 2, estimatedWeightG: 0 },
    parcels: [parcel(1, 'pending', ['TEE', 'TEE', 'CAP']), parcel(2, 'pending', ['TEE']), parcel(3, 'voided', ['HAT'])] } satisfies PackingPlan;

  it('gộp số lượng theo SKU qua các kiện còn hiệu lực; kiện đã tháo không tính', () => {
    expect(planItems(plan)).toEqual([{ sku: 'TEE', quantity: 3 }, { sku: 'CAP', quantity: 1 }]);
  });

  it('món lấy nhầm gửi restock, món hỏng không gửi (BE ghi huỷ)', () => {
    expect(backToPickingItems({ TEE: { quantity: 2, restock: true }, CAP: { quantity: 1, restock: false } })).toEqual([
      { sku: 'TEE', quantity: 2, restock: true },
      { sku: 'CAP', quantity: 1 },
    ]);
  });
});

describe('duyệt đề xuất (Admin)', () => {
  const edit = (step: number) => ({ step, sku: 'TEE', before: { instruction: 'cũ', tip: null }, after: { instruction: 'mới', tip: null } });
  const base: ReviewItem = { id: 'f', topic: 'step_edit', comment: '', parcelNo: 1, createdAt: null, decision: null, stepEdits: [edit(2), edit(3)], orderItemKeys: ['TEE#1', 'CAP#1'] };

  it('đề xuất sửa bước: chỉ gửi các câu và thứ tự đã tick; không tick gì thì không duyệt được', () => {
    expect(approveBody(base, { steps: [3, 9], order: false })).toEqual({ decision: 'approved', approve_steps: [3], approve_order: false });
    expect(approveBody(base, { steps: [], order: true })).toEqual({ decision: 'approved', approve_steps: [], approve_order: true });
    expect(approveBody(base, { steps: [], order: false })).toBeNull();
    // Đề xuất không đổi thứ tự thì ô thứ tự không có tác dụng.
    expect(approveBody({ ...base, orderItemKeys: [] }, { steps: [], order: true })).toBeNull();
  });

  it('góp ý thường duyệt cả câu', () => {
    expect(approveBody({ ...base, topic: 'unclear', stepEdits: [], orderItemKeys: [] }, { steps: [], order: false })).toEqual({ decision: 'approved' });
  });

  it('mô tả cách sửa từ cấu hình lại', () => {
    const p = { id: 'r', typeKey: 'accessory+t_shirt', kind: 'box', from: 'CTN-005', to: 'CTN-006', count: 4, userCount: 2, reverseCount: 1, contested: true, status: 'pending', autoEnabled: false, canBecomeRule: true };
    expect(learnedText(p)).toBe('Kiện gồm accessory + t_shirt: đổi thùng CTN-005 → CTN-006 · 4 lần · 2 người · 1 lần sửa ngược');
    expect(learnedText({ ...p, kind: 'order', to: 'shoes>t_shirt', reverseCount: 0 })).toBe('Kiện gồm accessory + t_shirt: thứ tự đặt shoes → t_shirt · 4 lần · 2 người');
  });
});

