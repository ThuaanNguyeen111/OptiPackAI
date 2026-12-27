import { useCallback, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { ArrowDown, ArrowUp, MessageSquarePlus, Pencil, ThumbsUp } from 'lucide-react-native';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { cn } from '@/lib/cn';
import { errorMessage } from '@/lib/errors';
import { useTheme } from '@/theme/theme';
import {
  FEEDBACK_TOPIC_LABELS,
  PROCEDURE_REASONS,
  STAFF_FEEDBACK_TOPICS,
  changedSteps,
  moveStep,
  proposalProblem,
  type GuideStep,
  type MyFeedback,
  type ProcedureReason,
  type StepDraft,
} from './packing-edit-model';
import { packingEdit } from './packing-edit-repository';
import { packing } from './packing-repository';
import type { PlanParcel } from './packing-model';

type Feedback = { step: number; topic: string; comment: string; similar: MyFeedback[] | null } | null;

/**
 * AOFP-772 — đề xuất sửa các bước đặt món của một kiện trên app: sửa câu, mẹo từng bước và đổi thứ tự đặt bằng ↑↓
 * (vị trí giữ theo hệ thống tính; món đỡ bên dưới phải đặt trước, sai thì máy chủ báo bước nào). Kiện đang đóng không
 * đổi: Admin duyệt thì AI mới áp. Mỗi bước có nút Góp ý: thấy góp ý đã có cho đúng bước đó thì bấm "+1", không phải viết lại.
 */
export function StepProposalScreen({ id, parcelNo }: { id: string; parcelNo: number }): React.JSX.Element {
  const { hex } = useTheme();
  const [parcel, setParcel] = useState<PlanParcel | null>(null);
  const [drafts, setDrafts] = useState<Record<number, StepDraft>>({});
  const [editing, setEditing] = useState<number | null>(null);
  const [order, setOrder] = useState<string[]>([]);
  const [reason, setReason] = useState<ProcedureReason | null>(null);
  const [note, setNote] = useState('');
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const load = useCallback(async () => {
    try {
      const plan = await packing.plan(id);
      const found = plan?.parcels.find((p) => p.parcelNo === parcelNo) ?? null;
      setParcel(found);
      setOrder([...(found?.placements ?? [])].sort((a, b) => (a.step ?? 0) - (b.step ?? 0)).map((p) => p.itemKey));
      setError(found ? '' : 'Không tìm thấy kiện này trong kế hoạch.');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id, parcelNo]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const steps: GuideStep[] = parcel?.guide?.steps ?? [];
  if (sent) {
    return (
      <View className="flex-1 gap-3 p-4">
        <Alert tone="success" title="Đã gửi đề xuất">Quản trị viên duyệt thì AI áp cho các kiện cùng loại hàng. Xem kết quả ở mục Đề xuất của tôi, màn Quy trình đóng gói.</Alert>
        <Button onPress={() => router.back()}>Về nhóm đơn</Button>
      </View>
    );
  }
  if (!parcel || steps.length === 0) {
    return (
      <View className="flex-1 gap-3 p-4">
        {error ? <Alert tone="danger">{error}</Alert> : <Text className="text-ink-muted">{parcel ? 'Kiện này chưa có hướng dẫn. Mở Hướng dẫn của kiện trước rồi quay lại.' : 'Đang tải kiện…'}</Text>}
        <Button variant="secondary" onPress={() => void load()}>Tải lại</Button>
      </View>
    );
  }

  // Bước i của hướng dẫn = món thứ i theo thứ tự đặt hiện tại.
  const current = [...(parcel.placements ?? [])].sort((a, b) => (a.step ?? 0) - (b.step ?? 0));
  const skuOfStep = (step: number): string => current[step - 1]?.sku ?? '';
  const skuOfKey = (key: string): string => current.find((p) => p.itemKey === key)?.sku ?? key;
  const orderChanged = order.some((key, index) => key !== current[index]?.itemKey);
  const edits = changedSteps(steps, drafts);
  const textOf = (step: GuideStep): StepDraft => drafts[step.step] ?? { instruction: step.instruction, tip: step.tip ?? '' };

  async function send(): Promise<void> {
    const problem = proposalProblem(edits, orderChanged, skuOfStep, reason, note);
    if (problem || reason === null) {
      setError(problem ?? 'Chọn lý do sửa.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await packingEdit.stepProposal(id, parcelNo, {
        ...(edits.length > 0 ? { steps: edits } : {}),
        ...(orderChanged ? { order } : {}),
        reason,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      setSent(true);
    } catch (err) {
      // VD "Bước 2: áo thun ATHUN-021 nằm trên phụ kiện KINH-001, phải đặt phụ kiện KINH-001 trước."
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function openFeedback(step: number): Promise<void> {
    setFeedback({ step, topic: 'unclear', comment: '', similar: null });
    try {
      const similar = await packingEdit.similarFeedback(id, parcelNo, step);
      setFeedback((cur) => (cur?.step === step ? { ...cur, similar } : cur));
    } catch {
      setFeedback((cur) => (cur?.step === step ? { ...cur, similar: [] } : cur));
    }
  }

  async function plusOne(item: MyFeedback): Promise<void> {
    setBusy(true);
    try {
      const supportCount = await packingEdit.support(item.id);
      setFeedback((cur) => (cur ? { ...cur, similar: (cur.similar ?? []).map((x) => (x.id === item.id ? { ...x, supportCount, supportedByMe: true } : x)) } : cur));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function sendFeedback(): Promise<void> {
    if (!feedback || feedback.comment.trim().length < 5) return;
    setBusy(true);
    try {
      await packingEdit.feedback(id, parcelNo, { topic: feedback.topic, comment: feedback.comment.trim(), step_no: feedback.step });
      setFeedback(null);
      setNotice('Đã gửi góp ý cho quản trị viên.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerClassName="gap-4 p-4 pb-10" keyboardShouldPersistTaps="handled">
      <Text className="text-ink-muted">Kiện {parcelNo} đang đóng giữ nguyên. Quản trị viên duyệt thì AI áp cho các kiện cùng loại hàng sau này.</Text>
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      <Text accessibilityRole="header" className="text-base font-semibold">Câu của từng bước</Text>
      {steps.map((step) => {
        const draft = textOf(step);
        return (
          <Card key={step.step} className="gap-2 p-3">
            <Text className="text-sm text-ink-subtle">Bước đặt món {step.step} · <Text className="font-mono text-sm">{skuOfStep(step.step)}</Text></Text>
            <Text>{draft.instruction}</Text>
            {draft.tip ? <Text className="text-sm text-ink-muted">Lưu ý: {draft.tip}</Text> : null}
            <View className="flex-row gap-2">
              <Button variant="secondary" size="md" icon={<Pencil size={16} color={hex['ui-ink']} />} disabled={busy} onPress={() => setEditing(step.step)}>Sửa câu</Button>
              <Button variant="ghost" size="md" icon={<MessageSquarePlus size={16} color={hex['ui-ink']} />} disabled={busy} onPress={() => void openFeedback(step.step)}>Góp ý</Button>
            </View>
          </Card>
        );
      })}

      {order.length > 1 ? (
        <>
          <Text accessibilityRole="header" className="text-base font-semibold">Thứ tự đặt món</Text>
          <Text className="text-sm text-ink-muted">Dùng ↑↓ để đổi thứ tự đặt. Vị trí từng món không đổi; món đỡ bên dưới phải đặt trước món nằm trên nó.</Text>
          <Card className="p-3">
            {order.map((key, index) => (
              <View key={key} className={cn('flex-row items-center gap-2', index > 0 && 'border-t border-line pt-2')}>
                <Text className="w-5 text-right tabular-nums text-ink-subtle">{index + 1}</Text>
                <Text className="min-w-0 flex-1 font-mono">{skuOfKey(key)}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`Đưa ${key} lên`} disabled={busy || index === 0} onPress={() => setOrder((keys) => moveStep(keys, index, -1))} className={cn('h-11 w-11 items-center justify-center rounded-lg active:opacity-70', index === 0 && 'opacity-30')}>
                  <ArrowUp size={20} color={hex['ui-ink']} />
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={`Đưa ${key} xuống`} disabled={busy || index === order.length - 1} onPress={() => setOrder((keys) => moveStep(keys, index, 1))} className={cn('h-11 w-11 items-center justify-center rounded-lg active:opacity-70', index === order.length - 1 && 'opacity-30')}>
                  <ArrowDown size={20} color={hex['ui-ink']} />
                </Pressable>
              </View>
            ))}
          </Card>
          {orderChanged ? <Button variant="ghost" size="md" disabled={busy} onPress={() => setOrder(current.map((p) => p.itemKey))}>Về thứ tự hệ thống tính</Button> : null}
        </>
      ) : null}

      <Text className="font-medium">Vì sao sửa?</Text>
      <View className="flex-row flex-wrap gap-2">
        {PROCEDURE_REASONS.map((r) => (
          <Pressable
            key={r.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: reason === r.value }}
            onPress={() => setReason(r.value)}
            className={cn('min-h-11 justify-center rounded-full border border-line-strong px-4', reason === r.value && 'border-primary bg-primary-soft')}
          >
            <Text className={reason === r.value ? 'font-semibold' : ''}>{r.label}</Text>
          </Pressable>
        ))}
      </View>
      <Input label={reason === 'other' ? 'Ghi rõ lý do' : 'Ghi chú thêm (không bắt buộc)'} value={note} onChangeText={setNote} maxLength={500} editable={!busy} />

      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button loading={busy} disabled={edits.length === 0 && !orderChanged} onPress={() => void send()}>Gửi đề xuất</Button>

      {editing !== null ? (
        <Sheet title={`Sửa câu bước ${String(editing)}`} onClose={() => setEditing(null)}>
          {(() => {
            const step = steps.find((s) => s.step === editing);
            if (!step) return null;
            const draft = textOf(step);
            const sku = skuOfStep(editing);
            return (
              <>
                <Input
                  label="Câu hướng dẫn"
                  value={draft.instruction}
                  onChangeText={(instruction) => setDrafts((all) => ({ ...all, [editing]: { ...draft, instruction } }))}
                  maxLength={400}
                  multiline
                  error={draft.instruction.includes(sku) ? undefined : `Câu phải giữ nguyên mã ${sku} để người đóng dò đúng hàng.`}
                />
                <Input label="Lưu ý (không bắt buộc)" value={draft.tip} onChangeText={(tip) => setDrafts((all) => ({ ...all, [editing]: { ...draft, tip } }))} maxLength={300} />
                <Button onPress={() => setEditing(null)}>Xong</Button>
              </>
            );
          })()}
        </Sheet>
      ) : null}

      {feedback ? (
        <Sheet title={`Góp ý cho bước ${String(feedback.step)}`} onClose={() => setFeedback(null)}>
          <ScrollView style={{ maxHeight: 420 }} keyboardShouldPersistTaps="handled" contentContainerClassName="gap-3">
            {feedback.similar === null ? <Text className="text-ink-muted">Đang xem góp ý đã có…</Text> : null}
            {feedback.similar && feedback.similar.length > 0 ? (
              <>
                <Text className="font-medium">Đã có người góp ý bước này. Giống ý bạn thì bấm +1:</Text>
                {feedback.similar.map((item) => (
                  <View key={item.id} className="gap-2 rounded-lg border border-line p-3">
                    <Text>{item.comment}</Text>
                    <Text className="text-sm text-ink-subtle">{item.supportCount ?? 0} người +1 · {item.decision === 'approved' ? 'AI đang dùng' : 'chờ duyệt'}</Text>
                    <Button variant="secondary" size="md" icon={<ThumbsUp size={16} color={hex['ui-ink']} />} disabled={busy || item.supportedByMe === true} onPress={() => void plusOne(item)}>
                      {item.supportedByMe ? 'Đã +1' : '+1 Tôi cũng thấy vậy'}
                    </Button>
                  </View>
                ))}
              </>
            ) : null}
            <Text className="font-medium">Vấn đề gặp phải</Text>
            <View className="flex-row flex-wrap gap-2">
              {STAFF_FEEDBACK_TOPICS.map((topic) => (
                <Pressable
                  key={topic}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: feedback.topic === topic }}
                  onPress={() => setFeedback({ ...feedback, topic })}
                  className={cn('min-h-11 justify-center rounded-full border border-line-strong px-4', feedback.topic === topic && 'border-primary bg-primary-soft')}
                >
                  <Text className={feedback.topic === topic ? 'font-semibold' : ''}>{FEEDBACK_TOPIC_LABELS[topic]}</Text>
                </Pressable>
              ))}
            </View>
            <Input label="Nội dung góp ý" hint="Ít nhất 5 ký tự. Muốn đổi thùng hay chuyển món thì dùng Cấu hình lại." value={feedback.comment} onChangeText={(comment) => setFeedback({ ...feedback, comment })} maxLength={500} multiline />
            <Button loading={busy} disabled={feedback.comment.trim().length < 5} onPress={() => void sendFeedback()}>Gửi góp ý</Button>
          </ScrollView>
        </Sheet>
      ) : null}
    </ScrollView>
  );
}
