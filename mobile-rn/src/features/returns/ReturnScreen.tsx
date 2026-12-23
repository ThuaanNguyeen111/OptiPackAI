import { useCallback, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Printer } from 'lucide-react-native';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/features/auth/auth-store';
import { openWeb } from '@/features/web/web-store';
import { errorMessage } from '@/lib/errors';
import { platformName } from '@/lib/platforms';
import { useTheme } from '@/theme/theme';
import { RETURN_STATUS_LABELS, RETURN_TYPE_LABELS, type ReturnRequest } from '@optipack/ops-core/returns';
import { followReturnTab, returnActions, type ReturnAction } from './returns-model';
import { returns } from './returns-repository';
import { RefundCard } from './RefundCard';

type Decision = 'approve' | 'reject' | 'cancel';

const DECISIONS: Record<Decision, { title: string; button: string; done: string; needsNote: boolean; danger: boolean }> = {
  approve: { title: 'Duyệt phiếu trả', button: 'Duyệt', done: 'Đã duyệt. Phiếu chờ hàng về kho.', needsNote: false, danger: false },
  reject: { title: 'Từ chối phiếu trả', button: 'Từ chối', done: 'Đã từ chối phiếu.', needsNote: true, danger: true },
  cancel: { title: 'Hủy phiếu trả', button: 'Hủy phiếu', done: 'Đã hủy phiếu.', needsNote: true, danger: true },
};

export function ReturnScreen({ id }: { id: string }): React.JSX.Element {
  const { hex } = useTheme();
  const role = useAuth((s) => s.user?.role);
  const [slip, setSlip] = useState<ReturnRequest | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<ReturnAction | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);

  const load = useCallback(async () => {
    try {
      setSlip(await returns.get(id));
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function run(action: ReturnAction, task: () => Promise<ReturnRequest>, done: string) {
    setBusy(action);
    setError('');
    setNotice('');
    try {
      const updated = await task();
      setSlip(updated);
      followReturnTab.set(updated.status);
      setDecision(null);
      setNotice(done);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (!slip) {
    return (
      <View className="flex-1 gap-3 p-4">
        {error ? <Alert tone="danger">{error}</Alert> : <Text className="text-ink-muted">Đang tải phiếu…</Text>}
        {error ? <Button variant="secondary" onPress={() => void load()}>Thử lại</Button> : null}
      </View>
    );
  }

  const actions = role === undefined ? [] : returnActions(slip, role);

  return (
    <ScrollView contentContainerClassName="gap-4 p-4 pb-10" keyboardShouldPersistTaps="handled">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {slip.replacementError ? <Alert tone="danger" title="Tạo đơn thay thế lỗi">{slip.replacementError}</Alert> : null}

      <Card className="gap-2 p-4">
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="font-mono text-lg">{slip.rmaCode || slip.id.slice(-8)}</Text>
          <Badge tone="return">{RETURN_STATUS_LABELS[slip.status]?.vi ?? 'Khác'}</Badge>
        </View>
        <Text className="text-ink-muted">
          {[RETURN_TYPE_LABELS[slip.type]?.vi, slip.platform ? platformName(slip.platform) : '', slip.orderGroupCode].filter(Boolean).join(' · ')}
        </Text>
        {slip.customerNote ? <Text>Khách ghi: {slip.customerNote}</Text> : null}
        {slip.decisionNote ? <Text className="text-ink-muted">Ghi chú duyệt: {slip.decisionNote}</Text> : null}
      </Card>

      <RefundCard slip={slip} />

      <Card className="gap-2 p-4">
        <Text className="text-base font-semibold">Hàng trả</Text>
        {slip.items.map((item, index) => (
          <View key={`${item.sellerSku}-${String(index)}`} className="gap-0.5 border-t border-line pt-2">
            <View className="flex-row justify-between gap-3">
              <View className="min-w-0 flex-1">
                {item.name ? <Text className="font-semibold">{[item.name, item.variation].filter(Boolean).join(' · ')}</Text> : null}
                <Text className={item.name ? 'font-mono text-ink-muted' : 'font-mono'}>{item.sellerSku}</Text>
              </View>
              <Text className="font-medium tabular-nums">×{item.quantity}</Text>
            </View>
            {item.reasonLabel ? <Text className="text-ink-muted">{item.reasonLabel}</Text> : null}
          </View>
        ))}
        {slip.exchangeItems.length > 0 ? (
          <>
            <Text className="pt-2 text-base font-semibold">Đổi sang</Text>
            {slip.exchangeItems.map((item) => (
              <View key={item.sellerSku} className="flex-row justify-between gap-3 border-t border-line pt-2">
                <Text className="min-w-0 flex-1 font-mono">{item.sellerSku}</Text>
                <Text className="font-medium tabular-nums">×{item.quantity}</Text>
              </View>
            ))}
          </>
        ) : null}
      </Card>

      {slip.inspection.length > 0 ? (
        <Card className="gap-2 p-4">
          <Text className="text-base font-semibold">Kết quả kiểm</Text>
          {slip.inspection.map((line, index) => (
            <View key={`${line.sellerSku}-${String(index)}`} className="flex-row justify-between gap-3 border-t border-line pt-2">
              <Text className="min-w-0 flex-1 font-mono">{line.sellerSku} ×{line.quantity}</Text>
              <Text className="text-ink-muted">{INSPECT_LABELS[line.result] ?? line.result}</Text>
            </View>
          ))}
        </Card>
      ) : null}

      <View className="gap-3">
        {actions.includes('approve') ? <Button onPress={() => setDecision('approve')}>Duyệt</Button> : null}
        {actions.includes('reject') ? <Button variant="secondary" onPress={() => setDecision('reject')}>Từ chối</Button> : null}
        {actions.includes('warehouse') ? <Button onPress={() => router.push('/warehouse-returns')}>Xác nhận hoàn hàng ở kho</Button> : null}
        {actions.includes('replacement') ? (
          <Button loading={busy === 'replacement'} onPress={() => void run('replacement', () => returns.createReplacement(slip.id), 'Đã tạo lại đơn thay thế.')}>
            Tạo lại đơn thay thế
          </Button>
        ) : null}
        {actions.includes('cancel') ? <Button variant="ghost" onPress={() => setDecision('cancel')}>Hủy phiếu</Button> : null}
        {/* Web dựng phiếu RMA để in bằng trình duyệt; app chưa in được, mở bản web. */}
        <Button variant="ghost" size="md" icon={<Printer size={18} color={hex['ui-ink-muted']} />} onPress={() => openWeb('/app/returns')}>
          In phiếu RMA: mở bản đầy đủ
        </Button>
      </View>

      {decision ? (
        <DecisionSheet
          kind={decision}
          busy={busy === decision}
          onClose={() => setDecision(null)}
          onSubmit={(note) => void run(decision, () => returns[decision](slip, note), DECISIONS[decision].done)}
        />
      ) : null}
    </ScrollView>
  );
}

const INSPECT_LABELS: Record<string, string> = { restock: 'Nhập lại kho', quarantine: 'Cách ly', discard: 'Loại bỏ' };

function DecisionSheet({ kind, busy, onClose, onSubmit }: { kind: Decision; busy: boolean; onClose: () => void; onSubmit: (note: string) => void }) {
  const [note, setNote] = useState('');
  const spec = DECISIONS[kind];
  const missing = spec.needsNote && !note.trim();
  return (
    <Sheet title={spec.title} onClose={onClose}>
      <Input
        label={spec.needsNote ? 'Lý do (bắt buộc)' : 'Ghi chú'}
        value={note}
        onChangeText={setNote}
        maxLength={500}
        editable={!busy}
        multiline
      />
      <Button variant={spec.danger ? 'danger' : 'primary'} loading={busy} disabled={missing} onPress={() => onSubmit(note)}>{spec.button}</Button>
    </Sheet>
  );
}
