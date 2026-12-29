/**
 * AOFP-772 — phần thuần của các màn sửa trên app: cấu hình lại kế hoạch, quy trình mẫu, đề xuất sửa bước.
 * Cùng luật với web (fe/src/components/packing/reconfigure-draft.ts); BE luôn kiểm lại.
 */

// ---------------------------------------------------------------- cấu hình lại kế hoạch

export type ReconfigureItem = { orderId: string; platformOrderId: string | null; itemKey: string; sku: string; parcelNo: number | null; shareGroup: string | null };
export type ReconfigureBox = { code: string; name: string; kind: 'box' | 'mailer'; sizeCm: number[]; available: number };
export type ReconfigureOptions = { items: ReconfigureItem[]; boxes: ReconfigureBox[] };

/**
 * Một kiện đang sửa. `scope` = phạm vi được đóng chung kiện (một đơn, hoặc nhóm đơn cùng người nhận).
 * `items` = khoá món theo thứ tự hiển thị; `ordered` = người đóng tự chọn thứ tự đặt (gửi kèm cho BE kiểm).
 */
export type ParcelDraft = { id: number; scope: string; boxCode: string; items: string[]; ordered: boolean };

export const scopeOf = (item: ReconfigureItem): string => item.shareGroup ?? item.orderId;
/** Mã món chỉ duy nhất trong 1 đơn nên khoá của món phải kèm đơn. */
export const itemId = (item: ReconfigureItem): string => `${item.orderId}|${item.itemKey}`;

/** Mặc định giữ đúng các kiện của kế hoạch; món chưa có kiện (kế hoạch tính lỗi) vào một kiện chờ chọn thùng. */
export function initialParcels(items: ReconfigureItem[], boxOfParcel: (parcelNo: number) => string): ParcelDraft[] {
  const parcels: ParcelDraft[] = [];
  for (const item of items) {
    const scope = scopeOf(item);
    let target = item.parcelNo === null ? parcels.find((p) => p.scope === scope && p.boxCode === '') : parcels.find((p) => p.id === item.parcelNo);
    if (!target) {
      target =
        item.parcelNo === null
          ? { id: Math.max(0, ...parcels.map((p) => p.id), ...items.map((i) => i.parcelNo ?? 0)) + 1, scope, boxCode: '', items: [], ordered: false }
          : { id: item.parcelNo, scope, boxCode: boxOfParcel(item.parcelNo), items: [], ordered: false };
      parcels.push(target);
    }
    target.items.push(itemId(item));
  }
  return parcels.sort((a, b) => a.id - b.id);
}

/** Chuyển một món sang kiện khác cùng phạm vi; `to: null` = tách ra kiện mới chờ chọn thùng. Kiện hết món thì bỏ. */
export function moveItem(parcels: ParcelDraft[], id: string, to: number | null): ParcelDraft[] {
  const from = parcels.find((p) => p.items.includes(id));
  if (!from || from.id === to) return parcels;
  // Kiện đích phải cùng phạm vi (cùng đơn hoặc cùng nhóm gộp): sai thì giữ nguyên, không để món rơi mất.
  if (to !== null && parcels.find((p) => p.id === to)?.scope !== from.scope) return parcels;
  const fresh: ParcelDraft | null = to === null ? { id: Math.max(0, ...parcels.map((p) => p.id)) + 1, scope: from.scope, boxCode: '', items: [id], ordered: false } : null;
  const next = parcels
    .map((p) => {
      if (p.id === from.id) return { ...p, items: p.items.filter((x) => x !== id) };
      if (p.id === to && p.scope === from.scope) return { ...p, items: [...p.items, id] };
      return p;
    })
    .filter((p) => p.items.length > 0);
  return fresh ? [...next, fresh] : next;
}

/** Đổi chỗ món trong kiện (nút ↑↓): từ đó thứ tự là do người đóng chọn. */
export function reorderItem(parcels: ParcelDraft[], parcelId: number, index: number, by: -1 | 1): ParcelDraft[] {
  return parcels.map((p) => {
    const [a, b] = [p.items[index], p.items[index + by]];
    if (p.id !== parcelId || a === undefined || b === undefined) return p;
    const items = [...p.items];
    items[index] = b;
    items[index + by] = a;
    return { ...p, items, ordered: true };
  });
}

/** Lỗi nhập trước khi gửi: kiện chưa chọn thùng, thiếu lý do. */
export function reconfigureProblem(parcels: ParcelDraft[], reason: string, note: string): string | null {
  const noBox = parcels.findIndex((p) => p.boxCode === '');
  if (noBox >= 0) return `Kiện ${String(noBox + 1)} chưa chọn thùng.`;
  if (reason === '') return 'Chọn lý do cấu hình lại.';
  if (reason === 'OTHER' && note.trim().length < 3) return 'Lý do "Khác" phải ghi rõ (ít nhất 3 ký tự).';
  return null;
}

export type ReconfigureBody = {
  expected_version: number;
  parcels: { box_code: string; items: { order_id: string; item_key: string }[]; ordered?: true }[];
  reason: string;
  note?: string;
};

export function reconfigureBody(version: number, parcels: ParcelDraft[], items: ReconfigureItem[], reason: string, note: string): ReconfigureBody {
  const byId = new Map(items.map((item) => [itemId(item), item]));
  return {
    expected_version: version,
    parcels: parcels.map((p) => ({
      box_code: p.boxCode,
      items: p.items.flatMap((id) => {
        const item = byId.get(id);
        return item ? [{ order_id: item.orderId, item_key: item.itemKey }] : [];
      }),
      ...(p.ordered ? { ordered: true as const } : {}),
    })),
    reason,
    ...(note.trim() ? { note: note.trim() } : {}),
  };
}

export type LearnedChange = { kind: string; count: number; status: string; contested: boolean; canBecomeRule: boolean };

/** Báo người vừa lưu: cách sửa của họ đã lặp bao nhiêu lần và đã thành luật chưa. Không có gì đáng báo → ''. */
export function learnedMessage(learned: readonly LearnedChange[]): string {
  const rules = learned.filter((item) => item.canBecomeRule);
  if (rules.some((item) => item.status === 'active')) return 'Cách sửa này đã thành luật: các kiện cùng loại hàng sau này sẽ được tính sẵn như vậy.';
  const most = [...rules].sort((a, b) => b.count - a.count)[0];
  if (!most) return '';
  if (most.contested) return 'Có người sửa ngược lại cách này, nên quản trị viên sẽ quyết.';
  return most.count > 1
    ? `Đã có ${String(most.count)} lần sửa giống bạn. Đủ nhiều thì hệ thống tự áp cho các kiện sau.`
    : 'Hệ thống đã ghi lại cách sửa này để học. Bạn không cần góp ý thêm.';
}

// ---------------------------------------------------------------- quy trình mẫu

export type ProcedureKind = 'carton' | 'mailer';
export type ProcedureStep = { code: string | null; text: string; tip: string | null; type: 'placements' | 'builtin' | 'custom'; locked: boolean };
export type Procedure = { kind: ProcedureKind; warehouseId?: string | null; inherited?: boolean; version: number; steps: ProcedureStep[]; updatedByName: string | null; updatedAt: string | null };

/** Một bản trong lịch sử sửa (Admin xem và hoàn tác). `revertedFrom` có giá trị = bản này sinh ra do hoàn tác. */
export type ProcedureHistoryEntry = Procedure & { reason: string; note: string | null; revertedFrom: number | null; active: boolean };

export const PROCEDURE_REASONS = [
  { value: 'faster', label: 'Nhanh hơn' },
  { value: 'safer', label: 'An toàn hơn' },
  { value: 'missing_step', label: 'Thiếu bước' },
  { value: 'wrong_in_practice', label: 'Sai thực tế' },
  { value: 'other', label: 'Khác' },
] as const;
export type ProcedureReason = (typeof PROCEDURE_REASONS)[number]['value'];

/** Việc hay thêm: chọn là điền sẵn câu, sửa tiếp được. */
export const PROCEDURE_PRESETS = [
  'Chèn giấy vào hai bên cho hàng không xê dịch.',
  'Bọc xốp hơi quanh món dễ móp trước khi đặt.',
  'Dán băng keo chữ H ở đáy và nắp thùng.',
  'Kiểm tra lại tên người nhận trên phiếu trước khi đóng.',
];

export function moveStep<T>(steps: T[], index: number, by: -1 | 1): T[] {
  const [a, b] = [steps[index], steps[index + by]];
  if (a === undefined || b === undefined) return steps;
  const next = [...steps];
  next[index] = b;
  next[index + by] = a;
  return next;
}

const sentSteps = (steps: ProcedureStep[]): { code: string | null; text: string; tip: string | null }[] =>
  steps.map((s) => ({ code: s.code, text: s.text.trim(), tip: s.tip?.trim() ? s.tip.trim() : null }));

export const procedureChanged = (saved: ProcedureStep[], draft: ProcedureStep[]): boolean => JSON.stringify(sentSteps(saved)) !== JSON.stringify(sentSteps(draft));

/** Lỗi nhập trước khi lưu quy trình; null = lưu được. */
export function procedureProblem(draft: ProcedureStep[], reason: ProcedureReason | null, note: string): string | null {
  if (draft.some((s) => s.type !== 'placements' && s.text.trim() === '')) return 'Còn bước chưa có câu hướng dẫn.';
  if (reason === null) return 'Chọn lý do sửa.';
  if (reason === 'other' && note.trim() === '') return 'Lý do "Khác" phải ghi rõ.';
  return null;
}

export const procedureBody = (version: number, draft: ProcedureStep[], reason: ProcedureReason, note: string) => ({
  expected_version: version,
  steps: sentSteps(draft),
  reason,
  note: note.trim() || null,
});

// ---------------------------------------------------------------- đề xuất sửa bước đặt món

export type GuideStep = { step: number; instruction: string; tip: string | null };
export type StepDraft = { instruction: string; tip: string };

/** Các bước có câu / mẹo đã đổi so với hướng dẫn hiện tại. */
export function changedSteps(steps: GuideStep[], drafts: Record<number, StepDraft>): { step: number; instruction: string; tip: string | null }[] {
  return steps.flatMap((s) => {
    const draft = drafts[s.step];
    if (!draft) return [];
    const instruction = draft.instruction.trim();
    const tip = draft.tip.trim();
    return instruction === s.instruction && tip === (s.tip ?? '') ? [] : [{ step: s.step, instruction, tip: tip || null }];
  });
}

/** Lỗi nhập trước khi gửi đề xuất; null = gửi được. `skuOfStep`: mã SKU của món ở bước đó (câu phải giữ nguyên mã). */
export function proposalProblem(
  edits: { step: number; instruction: string }[],
  orderChanged: boolean,
  skuOfStep: (step: number) => string,
  reason: ProcedureReason | null,
  note: string,
): string | null {
  if (edits.length === 0 && !orderChanged) return 'Chưa có thay đổi nào để gửi.';
  const lost = edits.find((e) => !e.instruction.includes(skuOfStep(e.step)));
  if (lost) return `Bước ${String(lost.step)}: câu phải giữ nguyên mã ${skuOfStep(lost.step)}.`;
  if (reason === null) return 'Chọn lý do sửa.';
  if (reason === 'other' && note.trim() === '') return 'Lý do "Khác" phải ghi rõ.';
  return null;
}

export type MyFeedback = {
  id: string;
  topic: string;
  comment: string;
  parcelNo: number;
  stepNo?: number | null;
  createdAt: string | null;
  decision: 'approved' | 'rejected' | null;
  approvedSteps?: number[];
  orderApproved?: boolean;
  decisionNote?: string | null;
  supportCount?: number;
  supportedByMe?: boolean;
};

/** Một câu bước đặt món người đóng muốn sửa (đề xuất `step_edit`). */
export type StepEdit = { step: number; sku: string; before: { instruction: string; tip: string | null }; after: { instruction: string; tip: string | null } };

/** Góp ý / đề xuất trong màn duyệt của Admin. */
export type ReviewItem = MyFeedback & {
  submittedByEmail?: string;
  boxCode?: string | null;
  suggestedBoxCode?: string | null;
  stepEdits?: StepEdit[];
  /** Thứ tự đặt món mới (mã món); rỗng = không đổi thứ tự. */
  orderItemKeys?: string[];
};

/**
 * Thân `POST /packing/guide-feedback/:id/review` khi DUYỆT. Đề xuất sửa bước duyệt từng phần: chỉ các câu và thứ tự
 * đã tick; không tick gì → null (không có gì để duyệt, phải từ chối kèm lý do). Góp ý thường duyệt cả câu.
 */
export function approveBody(item: ReviewItem, picked: { steps: number[]; order: boolean }): Record<string, unknown> | null {
  if (item.topic !== 'step_edit') return { decision: 'approved' };
  const steps = (item.stepEdits ?? []).map((e) => e.step).filter((step) => picked.steps.includes(step));
  const order = picked.order && (item.orderItemKeys ?? []).length > 0;
  if (steps.length === 0 && !order) return null;
  return { decision: 'approved', approve_steps: steps, approve_order: order };
}

/** Cách sửa gom từ các lần cấu hình lại (BE `ReconfigureProposalView`). */
export type LearnedProposal = LearnedChange & { id: string; typeKey: string; from: string; to: string; userCount: number; reverseCount: number; autoEnabled: boolean };

/** "Kiện gồm accessory + t_shirt: đổi thùng CTN-005 → CTN-006 · 4 lần · 2 người". */
export function learnedText(p: LearnedProposal): string {
  const what =
    p.kind === 'box' ? `đổi thùng ${p.from} → ${p.to}`
    : p.kind === 'order' ? `thứ tự đặt ${p.to.replace(/>/g, ' → ')}`
    : p.kind === 'move' ? 'chuyển món sang kiện khác'
    : `số kiện ${p.from} → ${p.to}`;
  const reverse = p.reverseCount > 0 ? ` · ${String(p.reverseCount)} lần sửa ngược` : '';
  return `Kiện gồm ${p.typeKey.replace(/\+/g, ' + ')}: ${what} · ${String(p.count)} lần · ${String(p.userCount)} người${reverse}`;
}

export const FEEDBACK_TOPIC_LABELS: Record<string, string> = {
  wrong_step: 'Sai bước / sai thứ tự',
  unclear: 'Khó hiểu',
  missing_step: 'Thiếu bước',
  too_long: 'Quá dài dòng',
  box_choice: 'Có thùng hợp hơn',
  other: 'Khác',
  step_edit: 'Đề xuất sửa bước đặt món',
};
/** Chủ đề chọn được khi góp ý (không còn chủ đề thùng: muốn đổi thùng thì Cấu hình lại). */
export const STAFF_FEEDBACK_TOPICS = ['wrong_step', 'unclear', 'missing_step', 'too_long', 'other'] as const;

/** Trạng thái một đề xuất của tôi, kèm phần nào được duyệt và lý do từ chối. */
export function feedbackStatus(item: MyFeedback): { label: string; tone: 'success' | 'danger' | 'warning'; detail: string } {
  if (item.decision === 'rejected') return { label: 'Bị từ chối', tone: 'danger', detail: item.decisionNote ? `Lý do: ${item.decisionNote}` : '' };
  if (item.decision === 'approved') {
    const parts = [
      ...((item.approvedSteps ?? []).length > 0 ? [`câu bước ${(item.approvedSteps ?? []).join(', ')}`] : []),
      ...(item.orderApproved ? ['thứ tự đặt'] : []),
    ];
    return { label: 'Đã duyệt', tone: 'success', detail: parts.length > 0 ? `Được duyệt: ${parts.join('; ')}.` : '' };
  }
  return { label: 'Chờ duyệt', tone: 'warning', detail: '' };
}
