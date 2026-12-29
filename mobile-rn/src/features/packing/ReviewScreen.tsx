import { useCallback, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { errorMessage } from '@/lib/errors';
import { formatWhen } from '@/lib/format';
import { FEEDBACK_TOPIC_LABELS, approveBody, learnedText, type LearnedProposal, type ReviewItem } from './packing-edit-model';
import { packingEdit } from './packing-edit-repository';

type Picked = { steps: number[]; order: boolean };

/**
 * AOFP-846 — Admin duyệt trên app: góp ý và đề xuất sửa bước đang chờ (đề xuất sửa bước duyệt từng phần bằng ô tick),
 * và các cách sửa gom từ cấu hình lại (duyệt thành luật, bỏ, tắt luật đang bật). Sửa câu trước khi duyệt làm trên web.
 */
export function ReviewScreen(): React.JSX.Element {
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [pending, setPending] = useState<LearnedProposal[]>([]);
  const [rules, setRules] = useState<LearnedProposal[]>([]);
  const [picked, setPicked] = useState<Record<string, Picked>>({});
  const [rejecting, setRejecting] = useState<ReviewItem | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [feedback, waiting, active] = await Promise.all([packingEdit.pendingFeedback(), packingEdit.learned('pending'), packingEdit.learned('rules')]);
      setItems(feedback);
      setPending(waiting);
      setRules(active);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  /** Chạy một quyết định rồi tải lại danh sách; lỗi thì giữ nguyên để người duyệt đọc. */
  async function run(key: string, task: () => Promise<void>, done: string): Promise<boolean> {
    setBusy(key);
    setError('');
    setNotice('');
    try {
      await task();
      setNotice(done);
      await load();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(null);
    }
  }

  if (items === null) {
    return (
      <View className="flex-1 gap-3 p-4">
        {error ? <Alert tone="danger">{error}</Alert> : <Text className="text-ink-muted">Đang tải đề xuất…</Text>}
        {error ? <Button variant="secondary" onPress={() => void load()}>Thử lại</Button> : null}
      </View>
    );
  }

  // Mặc định tick hết: người duyệt bỏ tick phần không đồng ý.
  const pickOf = (item: ReviewItem): Picked => picked[item.id] ?? { steps: (item.stepEdits ?? []).map((e) => e.step), order: (item.orderItemKeys ?? []).length > 0 };
  const setPick = (item: ReviewItem, next: Picked): void => setPicked((all) => ({ ...all, [item.id]: next }));

  return (
    <ScrollView contentContainerClassName="gap-3 p-4 pb-10" keyboardShouldPersistTaps="handled">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      <Text accessibilityRole="header" className="text-base font-semibold">Góp ý và đề xuất chờ duyệt</Text>
      {items.length === 0 ? <Text className="text-ink-muted">Không có góp ý nào đang chờ.</Text> : null}
      {items.map((item) => {
        const pick = pickOf(item);
        const body = approveBody(item, pick);
        return (
          <Card key={item.id} className="gap-2 p-3">
            <View className="flex-row flex-wrap items-center justify-between gap-2">
              <Text className="font-medium">{FEEDBACK_TOPIC_LABELS[item.topic] ?? item.topic}</Text>
              {(item.supportCount ?? 0) > 0 ? <Badge>{`+${String(item.supportCount)} đồng ý`}</Badge> : null}
            </View>
            <Text className="text-sm text-ink-subtle">
              {[`Kiện ${String(item.parcelNo)}`, item.stepNo ? `bước ${String(item.stepNo)}` : '', item.submittedByEmail ?? '', item.createdAt ? formatWhen(item.createdAt) : ''].filter(Boolean).join(' · ')}
            </Text>
            {item.comment ? <Text className="text-ink-muted">{item.comment}</Text> : null}
            {item.topic === 'box_choice' && item.suggestedBoxCode ? (
              <Text className="text-sm">{`Đề nghị thùng ${item.suggestedBoxCode}${item.boxCode ? ` thay ${item.boxCode}` : ''}. Duyệt là thành luật ưu tiên thùng cho kiện cùng loại hàng.`}</Text>
            ) : null}
            {(item.stepEdits ?? []).map((edit) => (
              <View key={edit.step} className="gap-1 border-t border-line pt-2">
                <Checkbox
                  checked={pick.steps.includes(edit.step)}
                  label={`Duyệt câu bước ${String(edit.step)} (${edit.sku})`}
                  onChange={(on) => setPick(item, { ...pick, steps: on ? [...pick.steps, edit.step] : pick.steps.filter((s) => s !== edit.step) })}
                />
                <Text className="text-sm text-ink-subtle">{`Cũ: ${edit.before.instruction}`}</Text>
                <Text>{`Mới: ${edit.after.instruction}`}</Text>
                {edit.after.tip ? <Text className="text-sm text-ink-muted">{`Lưu ý: ${edit.after.tip}`}</Text> : null}
              </View>
            ))}
            {(item.orderItemKeys ?? []).length > 0 ? (
              <View className="gap-1 border-t border-line pt-2">
                <Checkbox checked={pick.order} label="Duyệt thứ tự đặt món mới" onChange={(order) => setPick(item, { ...pick, order })} />
                <Text className="text-sm text-ink-muted">{(item.orderItemKeys ?? []).join(' → ')}</Text>
              </View>
            ) : null}
            {body === null ? <Text className="text-sm text-ink-subtle">Chưa tick phần nào. Không đồng ý cả đề xuất thì bấm Từ chối.</Text> : null}
            <View className="flex-row gap-2">
              <View className="flex-1">
                <Button size="md" loading={busy === item.id} disabled={busy !== null || body === null} onPress={() => body && void run(item.id, () => packingEdit.review(item.id, body), 'Đã duyệt. Người gửi nhận được thông báo.')}>Duyệt</Button>
              </View>
              <View className="flex-1">
                <Button size="md" variant="secondary" disabled={busy !== null} onPress={() => { setReason(''); setRejecting(item); }}>Từ chối</Button>
              </View>
            </View>
          </Card>
        );
      })}

      <Text accessibilityRole="header" className="pt-3 text-base font-semibold">Cách sửa từ cấu hình lại · chờ quyết</Text>
      <Text className="text-sm text-ink-muted">Đủ số lần, đủ số người và không ai sửa ngược thì hệ thống tự bật thành luật. Ở đây là các ca chưa đủ hoặc chưa thống nhất.</Text>
      {pending.length === 0 ? <Text className="text-ink-muted">Không có cách sửa nào chờ quyết.</Text> : null}
      {pending.map((p) => (
        <Card key={p.id} className="gap-2 p-3">
          <Text>{learnedText(p)}</Text>
          {p.contested ? <Badge tone="warning">Chưa thống nhất</Badge> : null}
          <View className="flex-row gap-2">
            {p.canBecomeRule ? (
              <View className="flex-1">
                <Button size="md" loading={busy === p.id} disabled={busy !== null} onPress={() => void run(p.id, () => packingEdit.decideLearned(p.id, 'approve'), 'Đã bật thành luật cho các kiện cùng loại hàng.')}>Thành luật</Button>
              </View>
            ) : null}
            <View className="flex-1">
              <Button size="md" variant="secondary" disabled={busy !== null} onPress={() => void run(p.id, () => packingEdit.decideLearned(p.id, 'reject'), 'Đã bỏ cách sửa này.')}>Bỏ</Button>
            </View>
          </View>
        </Card>
      ))}

      <Text accessibilityRole="header" className="pt-3 text-base font-semibold">Luật đang bật</Text>
      {rules.length === 0 ? <Text className="text-ink-muted">Chưa có luật nào từ cấu hình lại.</Text> : null}
      {rules.map((p) => (
        <Card key={p.id} className="gap-2 p-3">
          <Text>{learnedText(p)}</Text>
          <Badge tone="success">{p.autoEnabled ? 'Tự bật' : 'Admin duyệt'}</Badge>
          <Button size="md" variant="secondary" loading={busy === p.id} disabled={busy !== null} onPress={() => void run(p.id, () => packingEdit.decideLearned(p.id, 'disable'), 'Đã tắt luật. Nó về danh sách chờ quyết.')}>Tắt luật</Button>
        </Card>
      ))}

      {rejecting ? (
        <Sheet title="Từ chối đề xuất" error={error} onClose={() => setRejecting(null)}>
          <Text className="text-ink-muted">Người gửi sẽ đọc lý do này ở mục Đề xuất của tôi.</Text>
          <Input label="Lý do (ít nhất 3 ký tự)" value={reason} onChangeText={setReason} maxLength={500} editable={busy === null} multiline />
          <Button
            loading={busy === rejecting.id}
            disabled={reason.trim().length < 3}
            onPress={() => void run(rejecting.id, () => packingEdit.review(rejecting.id, { decision: 'rejected', note: reason.trim() }), 'Đã từ chối. Người gửi nhận được thông báo.').then((ok) => ok && setRejecting(null))}
          >
            Từ chối
          </Button>
        </Sheet>
      ) : null}
    </ScrollView>
  );
}
