import { useCallback, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { ArrowDown, ArrowUp, Lock, Pencil, Plus, Trash2 } from 'lucide-react-native';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Segmented } from '@/components/ui/Segmented';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { UserRole } from '@/features/auth/auth-models';
import { useAuth } from '@/features/auth/auth-store';
import { ApiError } from '@/lib/api/api-error';
import { cn } from '@/lib/cn';
import { errorMessage } from '@/lib/errors';
import { formatWhen } from '@/lib/format';
import { useTheme } from '@/theme/theme';
import {
  FEEDBACK_TOPIC_LABELS,
  PROCEDURE_PRESETS,
  PROCEDURE_REASONS,
  feedbackStatus,
  moveStep,
  procedureBody,
  procedureChanged,
  procedureProblem,
  type MyFeedback,
  type Procedure,
  type ProcedureHistoryEntry,
  type ProcedureKind,
  type ProcedureReason,
  type ProcedureStep,
} from './packing-edit-model';
import { packingEdit, type ProcedureWarehouse } from './packing-edit-repository';

type Editing = { index: number; text: string; tip: string; isNew: boolean } | null;

/**
 * AOFP-772 — quy trình mẫu trên app: các việc chung của một kiện (đặt phiếu, đếm món, dán thùng, dán tem…), 2 bản
 * Thùng / Túi niêm phong, theo từng kho. Mỗi bước một thẻ có nút Sửa, ↑↓, Xoá; "+ Thêm bước ở đây" mở bảng chọn từ
 * dưới lên. Bước bắt buộc không xoá được. Lưu là áp cho các kiện viết hướng dẫn sau đó. Cuối màn có "Đề xuất của tôi".
 */
export function ProcedureScreen({ warehouse }: { warehouse?: string }): React.JSX.Element {
  const { hex } = useTheme();
  const [kind, setKind] = useState<ProcedureKind>('carton');
  const [warehouseId, setWarehouseId] = useState<string | null>(warehouse ?? null);
  const [warehouses, setWarehouses] = useState<ProcedureWarehouse[]>([]);
  const [saved, setSaved] = useState<Record<ProcedureKind, Procedure> | null>(null);
  /** Bản đang sửa, gắn với đúng bản đã lưu (`key`): đổi tab, đổi kho hoặc vừa lưu thì tự về bản đã lưu. */
  const [edited, setEdited] = useState<{ key: string; steps: ProcedureStep[]; reason: ProcedureReason | null; note: string } | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [pickWarehouse, setPickWarehouse] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<MyFeedback[] | null>(null);
  // Lịch sử và hoàn tác chỉ dành cho Admin (BE cũng chặn). Gắn với đúng bản đang xem: lưu hay hoàn tác xong là ẩn, mở lại để xem mới.
  const isAdmin = useAuth((s) => s.user?.role === UserRole.ADMIN);
  const [history, setHistory] = useState<{ key: string; items: ProcedureHistoryEntry[] } | null>(null);

  const load = useCallback(async () => {
    try {
      const all = await packingEdit.procedures(warehouseId);
      setSaved(all.procedures);
      setWarehouses(all.warehouses);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [warehouseId]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  useFocusEffect(useCallback(() => {
    packingEdit.myFeedback().then(setMine).catch(() => setMine([]));
  }, []));

  const base = saved?.[kind] ?? null;
  const baseKey = `${kind}|${warehouseId ?? ''}|${String(base?.version ?? 0)}`;
  const live = edited?.key === baseKey ? edited : null;
  const draft = live?.steps ?? base?.steps ?? [];
  const reason = live?.reason ?? null;
  const note = live?.note ?? '';
  const patch = (change: Partial<{ steps: ProcedureStep[]; reason: ProcedureReason | null; note: string }>): void =>
    setEdited({ key: baseKey, steps: draft, reason, note, ...change });
  const setDraft = (update: (steps: ProcedureStep[]) => ProcedureStep[]): void => patch({ steps: update(draft) });
  const setReason = (next: ProcedureReason | null): void => patch({ reason: next });
  const setNote = (next: string): void => patch({ note: next });

  if (!saved || !base) {
    return (
      <View className="flex-1 gap-3 p-4">
        {error ? <Alert tone="danger">{error}</Alert> : <Text className="text-ink-muted">Đang tải quy trình…</Text>}
        {error ? <Button variant="secondary" onPress={() => void load()}>Thử lại</Button> : null}
      </View>
    );
  }

  const dirty = procedureChanged(base.steps, draft);
  const warehouseLabel = warehouseId ? (warehouses.find((w) => w.id === warehouseId)?.name ?? 'Kho đã chọn') : 'Mọi kho (dùng chung)';

  async function save(): Promise<void> {
    if (!base) return;
    const problem = procedureProblem(draft, reason, note);
    if (problem || reason === null) {
      setError(problem ?? 'Chọn lý do sửa.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const next = await packingEdit.saveProcedure(kind, warehouseId, procedureBody(base.version, draft, reason, note));
      setSaved((all) => (all ? { ...all, [kind]: next } : all));
      setNotice('Đã lưu quy trình. Các kiện viết hướng dẫn từ giờ dùng bản mới.');
    } catch (err) {
      // Người khác vừa lưu trước: BE trả kèm bản mới — nạp vào để sửa tiếp, không ghi đè của họ.
      const latest = err instanceof ApiError && err.status === 409 ? (err.details as { procedure?: Procedure } | null)?.procedure : undefined;
      if (latest) setSaved((all) => (all ? { ...all, [kind]: latest } : all));
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function loadHistory(): Promise<void> {
    try {
      setHistory({ key: baseKey, items: await packingEdit.history(kind, warehouseId) });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function revert(toVersion: number): Promise<void> {
    if (!base) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const next = await packingEdit.revert(kind, warehouseId, toVersion, base.version);
      setSaved((all) => (all ? { ...all, [kind]: next } : all));
      setNotice(`Đã hoàn tác về bản ${String(toVersion)}. Việc này tạo một bản mới; lịch sử vẫn giữ.`);
    } catch (err) {
      setError(errorMessage(err));
      void load();
    } finally {
      setBusy(false);
    }
  }

  function applyEdit(): void {
    if (!editing || editing.text.trim() === '') return;
    const step = { text: editing.text.trim(), tip: editing.tip.trim() || null };
    setDraft((steps) =>
      editing.isNew
        ? [...steps.slice(0, editing.index), { code: null, type: 'custom' as const, locked: false, ...step }, ...steps.slice(editing.index)]
        : steps.map((s, i) => (i === editing.index ? { ...s, ...step } : s)),
    );
    setEditing(null);
  }

  const addHere = (index: number): React.JSX.Element => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Thêm bước ở vị trí ${String(index + 1)}`}
      disabled={busy}
      onPress={() => setEditing({ index, text: '', tip: '', isNew: true })}
      className="min-h-11 flex-row items-center justify-center gap-2 active:opacity-70"
    >
      <Plus size={16} color={hex['ui-ink-muted']} />
      <Text className="text-sm text-ink-muted">Thêm bước ở đây</Text>
    </Pressable>
  );

  return (
    <ScrollView contentContainerClassName="gap-3 p-4 pb-10" keyboardShouldPersistTaps="handled">
      <Text className="text-ink-muted">Các việc chung của mỗi kiện, ngoài phần đặt từng món do hệ thống tính. Lưu là áp cho các kiện viết hướng dẫn sau đó; kiện đang đóng giữ nguyên.</Text>

      <Segmented<ProcedureKind> value={kind} options={[{ value: 'carton', label: 'Thùng' }, { value: 'mailer', label: 'Túi niêm phong' }]} onChange={setKind} disabled={busy || dirty} />
      {warehouses.length > 0 ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Chọn kho áp dụng" disabled={busy || dirty} onPress={() => setPickWarehouse(true)} className={cn('min-h-12 justify-center rounded-lg border border-line-strong px-3 active:opacity-70', dirty && 'opacity-50')}>
          <Text className="text-sm text-ink-subtle">Áp cho kho</Text>
          <Text className="font-medium">{warehouseLabel}</Text>
        </Pressable>
      ) : null}
      {dirty ? <Text className="text-sm text-ink-subtle">Lưu hoặc bỏ thay đổi trước khi đổi loại bao bì hay đổi kho.</Text> : null}

      <Text className="text-sm text-ink-muted">
        {base.inherited
          ? 'Kho này chưa có quy trình riêng, đang dùng bản chung. Lưu ở đây sẽ tạo quy trình riêng cho kho này.'
          : base.version === 0
            ? 'Đang dùng quy trình mặc định, chưa ai sửa.'
            : `Bản ${String(base.version)} · ${base.updatedByName ?? ''} sửa lúc ${base.updatedAt ? formatWhen(base.updatedAt) : ''}`}
      </Text>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      {addHere(0)}
      {draft.map((step, index) => {
        const placements = step.type === 'placements';
        return (
          <View key={`${step.code ?? 'new'}-${String(index)}`} className="gap-1">
            <Card className={cn('gap-2 p-3', placements && 'border-dashed')}>
              <View className="flex-row items-start gap-3">
                <Text className="w-6 text-center font-semibold tabular-nums text-ink-muted">{index + 1}</Text>
                <View className="min-w-0 flex-1 gap-1">
                  {placements ? (
                    <>
                      <Text className="font-semibold">Các bước đặt món · theo bộ giải</Text>
                      <Text className="text-sm text-ink-muted">Hệ thống tính thứ tự và vị trí từng món. Ở đây chỉ chọn khối này đứng trước hay sau việc nào.</Text>
                    </>
                  ) : (
                    <>
                      <Text>{step.text}</Text>
                      {step.tip ? <Text className="text-sm text-ink-muted">Lưu ý: {step.tip}</Text> : null}
                      {step.locked ? (
                        <View className="flex-row items-center gap-1">
                          <Lock size={13} color={hex['ui-ink-subtle']} />
                          <Text className="text-sm text-ink-subtle">Bước bắt buộc: sửa câu được, không xoá được.</Text>
                        </View>
                      ) : null}
                    </>
                  )}
                </View>
              </View>
              <View className="flex-row justify-end gap-1">
                {!placements ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Sửa bước ${String(index + 1)}`} disabled={busy} onPress={() => setEditing({ index, text: step.text, tip: step.tip ?? '', isNew: false })} className="h-11 w-11 items-center justify-center rounded-lg active:opacity-70">
                    <Pencil size={20} color={hex['ui-ink']} />
                  </Pressable>
                ) : null}
                <Pressable accessibilityRole="button" accessibilityLabel={`Đưa bước ${String(index + 1)} lên`} disabled={busy || index === 0} onPress={() => setDraft((steps) => moveStep(steps, index, -1))} className={cn('h-11 w-11 items-center justify-center rounded-lg active:opacity-70', index === 0 && 'opacity-30')}>
                  <ArrowUp size={20} color={hex['ui-ink']} />
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={`Đưa bước ${String(index + 1)} xuống`} disabled={busy || index === draft.length - 1} onPress={() => setDraft((steps) => moveStep(steps, index, 1))} className={cn('h-11 w-11 items-center justify-center rounded-lg active:opacity-70', index === draft.length - 1 && 'opacity-30')}>
                  <ArrowDown size={20} color={hex['ui-ink']} />
                </Pressable>
                {!placements && !step.locked ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Xoá bước ${String(index + 1)}`} disabled={busy} onPress={() => setDraft((steps) => steps.filter((_, i) => i !== index))} className="h-11 w-11 items-center justify-center rounded-lg active:opacity-70">
                    <Trash2 size={20} color={hex['ui-danger']} />
                  </Pressable>
                ) : null}
              </View>
            </Card>
            {addHere(index + 1)}
          </View>
        );
      })}

      {dirty ? (
        <Card className="gap-3 p-4">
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
          <Button loading={busy} onPress={() => void save()}>Lưu quy trình</Button>
          <Button variant="ghost" size="md" disabled={busy} onPress={() => { setEdited(null); setError(''); }}>Bỏ thay đổi</Button>
        </Card>
      ) : null}

      {isAdmin ? (
        <View className="gap-2">
          <Text accessibilityRole="header" className="pt-3 text-base font-semibold">Lịch sử sửa</Text>
          {history?.key !== baseKey ? (
            <Button variant="secondary" size="md" onPress={() => void loadHistory()}>Xem lịch sử</Button>
          ) : history.items.length === 0 ? (
            <Text className="text-ink-muted">Chưa ai sửa quy trình này.</Text>
          ) : (
            history.items.map((entry) => (
              <Card key={entry.version} className="gap-1 p-3">
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  <Text className="font-medium">{`Bản ${String(entry.version)} · ${String(entry.steps.length)} bước`}</Text>
                  {entry.active ? <Badge tone="success">Đang dùng</Badge> : null}
                </View>
                <Text className="text-sm text-ink-subtle">
                  {[
                    entry.updatedByName,
                    entry.updatedAt ? formatWhen(entry.updatedAt) : '',
                    entry.revertedFrom === null ? (PROCEDURE_REASONS.find((r) => r.value === entry.reason)?.label ?? entry.reason) : 'Hoàn tác',
                  ].filter(Boolean).join(' · ')}
                </Text>
                {entry.note ? <Text className="text-ink-muted">{entry.note}</Text> : null}
                {!entry.active ? (
                  <Button variant="secondary" size="md" disabled={busy || dirty} onPress={() => void revert(entry.version)}>Hoàn tác về bản này</Button>
                ) : null}
              </Card>
            ))
          )}
          {dirty && history?.key === baseKey ? <Text className="text-sm text-ink-subtle">Lưu hoặc bỏ thay đổi đang sửa trước khi hoàn tác.</Text> : null}
        </View>
      ) : null}

      <Text accessibilityRole="header" className="pt-3 text-base font-semibold">Đề xuất của tôi</Text>
      {mine === null ? (
        <Text className="text-ink-muted">Đang tải đề xuất…</Text>
      ) : mine.length === 0 ? (
        <Text className="text-ink-muted">Bạn chưa gửi góp ý hay đề xuất nào. Gửi từ thẻ kiện ở màn đóng gói.</Text>
      ) : (
        mine.map((item) => {
          const status = feedbackStatus(item);
          return (
            <Card key={item.id} className="gap-1 p-3">
              <View className="flex-row flex-wrap items-center justify-between gap-2">
                <Text className="font-medium">{FEEDBACK_TOPIC_LABELS[item.topic] ?? item.topic}</Text>
                <Badge tone={status.tone}>{status.label}</Badge>
              </View>
              <Text className="text-sm text-ink-subtle">{[`Kiện ${String(item.parcelNo)}`, item.stepNo ? `bước ${String(item.stepNo)}` : '', item.createdAt ? formatWhen(item.createdAt) : ''].filter(Boolean).join(' · ')}</Text>
              <Text className="text-ink-muted">{item.comment}</Text>
              {status.detail ? <Text className="text-sm">{status.detail}</Text> : null}
            </Card>
          );
        })
      )}

      {editing ? (
        <Sheet title={editing.isNew ? 'Thêm bước' : `Sửa bước ${String(editing.index + 1)}`} onClose={() => setEditing(null)}>
          {editing.isNew && editing.text.trim() === '' ? (
            <View className="gap-2">
              {PROCEDURE_PRESETS.map((preset) => (
                <Button key={preset} variant="secondary" size="md" onPress={() => setEditing({ ...editing, text: preset })}>{preset}</Button>
              ))}
              <Text className="text-sm text-ink-subtle">Hoặc gõ việc khác ở ô bên dưới.</Text>
            </View>
          ) : null}
          <Input label="Câu hướng dẫn" value={editing.text} onChangeText={(text) => setEditing({ ...editing, text })} maxLength={300} multiline />
          <Input label="Lưu ý (không bắt buộc)" value={editing.tip} onChangeText={(tip) => setEditing({ ...editing, tip })} maxLength={300} />
          <Button disabled={editing.text.trim() === ''} onPress={applyEdit}>Xong</Button>
        </Sheet>
      ) : null}

      {pickWarehouse ? (
        <Sheet title="Áp cho kho" onClose={() => setPickWarehouse(false)}>
          <ScrollView style={{ maxHeight: 380 }}>
            {[{ id: null as string | null, label: 'Mọi kho (dùng chung)' }, ...warehouses.map((w) => ({ id: w.id as string | null, label: `${w.code} · ${w.name}` }))].map((option) => (
              <Pressable
                key={option.id ?? 'shared'}
                accessibilityRole="radio"
                accessibilityState={{ checked: warehouseId === option.id }}
                onPress={() => { setSaved(null); setWarehouseId(option.id); setPickWarehouse(false); }}
                className={cn('min-h-12 justify-center border-t border-line px-1', warehouseId === option.id && 'bg-primary-soft')}
              >
                <Text className={warehouseId === option.id ? 'font-semibold' : ''}>{option.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </Sheet>
      ) : null}
    </ScrollView>
  );
}
