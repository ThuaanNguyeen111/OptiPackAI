import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Box, Check, ListOrdered, Printer, Tag } from 'lucide-react-native';
import { PhotoCapture } from '@/components/PhotoCapture';
import { Alert } from '@/components/ui/Alert';
import { Badge, ExpressBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { orderGroups } from '@/features/order-groups/order-groups-repository';
import { uploadProofPhotos } from '@/features/proof-photos/proof-photos';
import { openDocument } from '@/features/web/web-documents';
import { openWeb } from '@/features/web/web-store';
import { cn } from '@/lib/cn';
import { errorMessage } from '@/lib/errors';
import { useTheme } from '@/theme/theme';
import { GROUP_FULFILLMENT_STATUS_LABELS, type OrderGroup } from '@optipack/ops-core/order-groups';
import {
  PACKING_REASON_LABELS,
  PARCEL_STATUS_LABELS,
  PLAN_STATUS_LABELS,
  REJECT_REASONS,
  isLiveParcel,
  parseSealWeight,
  weightPrefillValue,
  type RejectReason,
} from '@optipack/ops-core/packing';
import {
  canApprove,
  canDecidePartial,
  canFinish,
  isSealing,
  needsGuide,
  needsOverrideReason,
  nextParcel,
  parcelItems,
  sealBlocker,
  type PackingPlan,
  type PlanParcel,
} from './packing-model';
import { groupLabelPath, packing, slipPath } from './packing-repository';

type Dialog = 'approve' | 'reject' | null;

export function PackingGroupScreen({ id }: { id: string }): React.JSX.Element {
  const [group, setGroup] = useState<OrderGroup | null>(null);
  const [plan, setPlan] = useState<PackingPlan | null>(null);
  const [requirePhoto, setRequirePhoto] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);

  const load = useCallback(async () => {
    try {
      const [nextGroup, nextPlan, photo] = await Promise.all([orderGroups.get(id), packing.plan(id), packing.requireSealPhoto()]);
      setGroup(nextGroup);
      setPlan(nextPlan);
      setRequirePhoto(photo);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  /** Chạy một thao tác; trả về kế hoạch mới thì thay luôn, lỗi (409 phiên bản cũ…) thì tải lại. */
  async function run(key: string, task: () => Promise<PackingPlan | void>, done?: string): Promise<boolean> {
    setBusy(key);
    setError('');
    setNotice('');
    try {
      const next = await task();
      if (next) setPlan(next);
      if (done) setNotice(done);
      return true;
    } catch (err) {
      setError(errorMessage(err));
      void load();
      return false;
    } finally {
      setBusy(null);
    }
  }

  if (!group) {
    return (
      <View className="flex-1 gap-3 p-4">
        {error ? <Alert tone="danger">{error}</Alert> : <Text className="text-ink-muted">Đang tải nhóm…</Text>}
        {error ? <Button variant="secondary" onPress={() => void load()}>Thử lại</Button> : null}
      </View>
    );
  }

  const current = plan && isSealing(plan) ? nextParcel(plan) : null;
  const live = plan?.parcels.filter(isLiveParcel) ?? [];

  return (
    <ScrollView contentContainerClassName="gap-4 p-4 pb-10" keyboardShouldPersistTaps="handled">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      <Card className="gap-2 p-4">
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="font-mono text-lg">{group.groupCode || group.id.slice(-8)}</Text>
          {group.orderPriority === 'express' ? <ExpressBadge /> : null}
        </View>
        <View className="flex-row flex-wrap gap-2">
          <Badge tone="pack">{GROUP_FULFILLMENT_STATUS_LABELS[group.fulfillmentStatus]?.vi ?? group.fulfillmentStatus}</Badge>
          {plan ? <Badge>{`Kế hoạch: ${PLAN_STATUS_LABELS[plan.status]?.vi ?? plan.status}`}</Badge> : null}
        </View>
        <Text className="text-ink-muted">{[`${group.activeOrderCount || group.orderCount} đơn`, plan ? `${live.length} kiện` : '', group.recipientNames.join(', ')].filter(Boolean).join(' · ')}</Text>
      </Card>

      {group.fulfillmentStatus === 'partial_needs_review' ? <PartialCard group={group} busy={busy} onDecide={(approve) => void run(approve ? 'partial-yes' : 'partial-no', async () => { await packing.decidePartial(group, approve); await load(); }, approve ? 'Đã chọn giao phần có sẵn.' : 'Đã trả hàng về lấy lại.')} /> : null}

      {!plan && group.fulfillmentStatus !== 'partial_needs_review' ? (
        <Card className="gap-3 p-4">
          <Text className="text-ink-muted">Nhóm chưa có kế hoạch đóng gói. Kế hoạch tự tính sau khi lấy hàng xong.</Text>
          <Button variant="secondary" onPress={() => void load()}>Tải lại</Button>
        </Card>
      ) : null}
      {plan?.status === 'computing' ? (
        <Card className="gap-3 p-4">
          <Text className="text-ink-muted">Đang tính kế hoạch đóng gói…</Text>
          <Button variant="secondary" onPress={() => void load()}>Tải lại</Button>
        </Card>
      ) : null}
      {plan && (plan.status === 'rejected' || plan.status === 'failed') ? (
        <Alert tone="warning" title={plan.status === 'rejected' ? 'Kế hoạch bị từ chối' : 'Không tính được kế hoạch'}>
          {[plan.rejectionReason, plan.failureReason, 'Tính lại, xếp tay hoặc trả về lấy hàng ở bản đầy đủ.'].filter(Boolean).join(' ')}
        </Alert>
      ) : null}

      {plan && canApprove(plan, group) ? (
        <View className="gap-3">
          <Button loading={busy === 'approve'} onPress={() => (needsOverrideReason(plan) ? setDialog('approve') : void run('approve', () => packing.approve(id, plan, ''), 'Đã chấp nhận. Bắt đầu đóng từng kiện.'))}>
            Bắt đầu đóng gói
          </Button>
          <Button variant="secondary" onPress={() => setDialog('reject')}>Từ chối kế hoạch</Button>
        </View>
      ) : null}

      {plan && current ? (
        <SealPanel
          key={`${current.parcelNo}-${plan.version}`}
          groupId={id}
          plan={plan}
          parcel={current}
          total={live.length}
          requirePhoto={requirePhoto}
          busy={busy}
          run={run}
        />
      ) : null}

      {plan && canFinish(plan) ? (
        <Button loading={busy === 'finish'} onPress={() => void run('finish', () => packing.finish(id, plan), 'Đã hoàn tất đóng gói nhóm này.')}>Hoàn tất đóng gói</Button>
      ) : null}
      {plan?.status === 'packed' ? (
        <Alert tone="success" title="Đã đóng gói xong">Các kiện chờ tạo vận đơn. Tem mã nhóm in lại ở từng kiện bên dưới.</Alert>
      ) : null}

      {plan && plan.status !== 'computing' ? live.map((parcel) => (
        <ParcelCard key={parcel.parcelNo} groupId={id} plan={plan} parcel={parcel} total={live.length} active={parcel.parcelNo === current?.parcelNo} run={run} />
      )) : null}

      <Button variant="ghost" size="md" onPress={() => openWeb('/app/packing')}>Đổi thùng, chuyển món, xem lại kiện lệch cân: mở bản đầy đủ</Button>

      {dialog === 'approve' && plan ? (
        <ReasonSheet
          title="Vượt số kiện cho phép"
          hint="Có đơn cần nhiều kiện hơn giới hạn. Ghi lý do để vẫn đóng theo kế hoạch."
          button="Bắt đầu đóng gói"
          busy={busy === 'approve'}
          onClose={() => setDialog(null)}
          onSubmit={(reason) => void run('approve', () => packing.approve(id, plan, reason), 'Đã chấp nhận. Bắt đầu đóng từng kiện.').then((ok) => ok && setDialog(null))}
        />
      ) : null}
      {dialog === 'reject' && plan ? (
        <RejectSheet
          busy={busy === 'reject'}
          onClose={() => setDialog(null)}
          onSubmit={(reason, note) => void run('reject', () => packing.reject(id, plan, reason, note), 'Đã từ chối kế hoạch.').then((ok) => ok && setDialog(null))}
        />
      ) : null}
    </ScrollView>
  );
}

function PartialCard({ group, busy, onDecide }: { group: OrderGroup; busy: string | null; onDecide: (approve: boolean) => void }): React.JSX.Element {
  return (
    <Card className="gap-3 p-4">
      <Text className="text-base font-semibold">Thiếu hàng</Text>
      {group.stockShortageItems.map((item) => (
        <Text key={item.sku} className="font-mono">{item.sku} · thiếu {item.shortage}</Text>
      ))}
      {canDecidePartial(group) ? (
        <>
          <Button loading={busy === 'partial-yes'} disabled={busy !== null} onPress={() => onDecide(true)}>Giao phần có sẵn</Button>
          <Button variant="secondary" loading={busy === 'partial-no'} disabled={busy !== null} onPress={() => onDecide(false)}>Lấy lại (trả hàng đã lấy về kệ)</Button>
        </>
      ) : (
        <Alert tone="info">Đang chờ khách trả lời có nhận giao thiếu không.</Alert>
      )}
    </Card>
  );
}

type Run = (key: string, task: () => Promise<PackingPlan | void>, done?: string) => Promise<boolean>;

/** Ba bước trước khi niêm phong 1 kiện: in phiếu → cân → ảnh. In tem mã nhóm không bắt buộc. */
function SealPanel({ groupId, plan, parcel, total, requirePhoto, busy, run }: {
  groupId: string; plan: PackingPlan; parcel: PlanParcel; total: number; requirePhoto: boolean; busy: string | null; run: Run;
}): React.JSX.Element {
  const { hex } = useTheme();
  const [weight, setWeight] = useState(() => weightPrefillValue(parcel));
  const [photos, setPhotos] = useState<string[]>([]);
  const [labelPrinted, setLabelPrinted] = useState(false);
  // Ảnh đã tải lên giữ lại: niêm phong lỗi rồi bấm lại không tải lần nữa.
  const uploaded = useRef<{ uris: string[]; urls: string[] } | null>(null);
  const slipPrinted = Boolean(parcel.slipPrintedAt);
  const blocker = sealBlocker({ weight, slipPrinted, photos: photos.length, requirePhoto });

  async function printSlip() {
    await run('slip', async () => {
      await openDocument(slipPath(groupId, parcel.parcelNo));
      return slipPrinted ? undefined : packing.slipsPrinted(groupId, plan, parcel.parcelNo);
    });
  }

  async function seal() {
    const kg = parseSealWeight(weight);
    if (kg === null) return;
    await run('seal', async () => {
      let urls: string[] = [];
      if (photos.length > 0) {
        if (uploaded.current?.uris.join('|') !== photos.join('|')) uploaded.current = { uris: photos, urls: await uploadProofPhotos(photos) };
        urls = uploaded.current.urls;
      }
      return packing.seal(groupId, plan, parcel.parcelNo, kg, urls);
    }, `Đã niêm phong kiện ${parcel.parcelNo}.`);
  }

  return (
    <Card className="gap-4 border-2 border-primary p-4">
      <Text className="text-lg font-semibold">Đóng kiện {parcel.parcelNo}/{total} · {parcel.box.name || parcel.box.code}</Text>
      <Step done={slipPrinted} label="1. In phiếu đơn hàng (bỏ vào kiện)">
        <Button variant={slipPrinted ? 'secondary' : 'primary'} size="md" loading={busy === 'slip'} disabled={busy !== null} icon={<Printer size={18} color={slipPrinted ? hex['ui-ink'] : hex['ui-on-primary']} />} onPress={() => void printSlip()}>
          {slipPrinted ? 'In lại phiếu' : 'In phiếu đơn hàng'}
        </Button>
      </Step>
      <Step done={labelPrinted} label="2. In tem mã nhóm (dán ngoài kiện)">
        <Button variant="secondary" size="md" disabled={busy !== null} icon={<Tag size={18} color={hex['ui-ink']} />} onPress={() => void openDocument(groupLabelPath(groupId, parcel.parcelNo)).then(() => setLabelPrinted(true), () => undefined)}>
          In tem mã nhóm
        </Button>
      </Step>
      <Step done={parseSealWeight(weight) !== null} label="3. Cân kiện">
        <Input value={weight} onChangeText={setWeight} keyboardType="decimal-pad" suffix={<Text className="text-ink-muted">kg</Text>} accessibilityLabel={`Cân kiện ${parcel.parcelNo} (kg)`} maxLength={8} />
      </Step>
      <Step done={photos.length > 0} label={requirePhoto ? '4. Chụp ảnh kiện (bắt buộc)' : '4. Chụp ảnh kiện (nên có)'}>
        <PhotoCapture label="Ảnh kiện đã đóng" photos={photos} onChange={setPhotos} disabled={busy !== null} />
      </Step>
      {blocker ? <Text className="text-ink-muted">{blocker}</Text> : null}
      <Button loading={busy === 'seal'} disabled={blocker !== null || busy !== null} onPress={() => void seal()}>Xác nhận niêm phong kiện {parcel.parcelNo}</Button>
    </Card>
  );
}

function Step({ done, label, children }: { done: boolean; label: string; children: React.ReactNode }): React.JSX.Element {
  const { hex } = useTheme();
  return (
    <View className="gap-2">
      <View className="flex-row items-center gap-2">
        <View className={cn('h-5 w-5 items-center justify-center rounded-full', done ? 'bg-success' : 'border border-line-strong')}>
          {done ? <Check size={14} color={hex['ui-on-primary']} /> : null}
        </View>
        <Text className="font-medium">{label}</Text>
      </View>
      {children}
    </View>
  );
}

function ParcelCard({ groupId, plan, parcel, total, active, run }: {
  groupId: string; plan: PackingPlan; parcel: PlanParcel; total: number; active: boolean; run: Run;
}): React.JSX.Element {
  const { hex } = useTheme();
  const tone = parcel.status === 'sealed' ? 'success' : parcel.status === 'held' ? 'warning' : 'default';

  async function view(mode: '3d' | 'guide') {
    if (mode === 'guide' && needsGuide(plan, parcel)) {
      const ok = await run(`guide-${parcel.parcelNo}`, () => packing.writeGuide(groupId, parcel.parcelNo));
      if (!ok) return;
    }
    router.push({ pathname: '/packing-view/[id]', params: { id: groupId, parcel: String(parcel.parcelNo), mode } });
  }

  return (
    <Card className={cn('gap-2 p-4', active && 'border-primary')}>
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Text className="text-base font-semibold">Kiện {parcel.parcelNo}/{total}</Text>
        <Badge tone={tone}>{PARCEL_STATUS_LABELS[parcel.status]?.vi ?? parcel.status}</Badge>
      </View>
      <Text className="text-ink-muted">{[parcel.box.name || parcel.box.code, parcel.recipientName].filter(Boolean).join(' · ')}</Text>
      {parcel.status === 'held' ? <Alert tone="warning">Cân lệch so với ước tính: người khác xem lại ở bản đầy đủ.</Alert> : null}
      {parcelItems(parcel).map((item) => (
        <View key={item.sku} className="flex-row justify-between gap-3 border-t border-line pt-2">
          <Text className="min-w-0 flex-1 font-mono">{item.sku}</Text>
          <Text className="font-medium tabular-nums">×{item.quantity}</Text>
        </View>
      ))}
      {parcel.materials.length > 0 ? (
        <Text className="text-sm text-ink-subtle">Vật tư: {parcel.materials.map((m) => `${m.name} ×${m.quantity}`).join(', ')}</Text>
      ) : null}
      <View className="flex-row gap-2 pt-1">
        <Pressable accessibilityRole="button" onPress={() => void view('3d')} className="min-h-12 flex-1 flex-row items-center justify-center gap-2 rounded-lg border border-line-strong active:opacity-70">
          <Box size={18} color={hex['ui-ink']} />
          <Text className="font-medium">Xem 3D</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => void view('guide')} className="min-h-12 flex-1 flex-row items-center justify-center gap-2 rounded-lg border border-line-strong active:opacity-70">
          <ListOrdered size={18} color={hex['ui-ink']} />
          <Text className="font-medium">Hướng dẫn</Text>
        </Pressable>
      </View>
      {parcel.status === 'sealed' ? (
        <Button variant="ghost" size="sm" onPress={() => void openDocument(groupLabelPath(groupId, parcel.parcelNo)).catch(() => undefined)}>In lại tem mã nhóm</Button>
      ) : null}
    </Card>
  );
}

function ReasonSheet({ title, hint, button, busy, onClose, onSubmit }: {
  title: string; hint: string; button: string; busy: boolean; onClose: () => void; onSubmit: (reason: string) => void;
}): React.JSX.Element {
  const [reason, setReason] = useState('');
  return (
    <Sheet title={title} onClose={onClose}>
      <Text className="text-ink-muted">{hint}</Text>
      <Input label="Lý do (ít nhất 3 ký tự)" value={reason} onChangeText={setReason} maxLength={300} editable={!busy} multiline />
      <Button loading={busy} disabled={reason.trim().length < 3} onPress={() => onSubmit(reason)}>{button}</Button>
    </Sheet>
  );
}

function RejectSheet({ busy, onClose, onSubmit }: { busy: boolean; onClose: () => void; onSubmit: (reason: RejectReason, note: string) => void }): React.JSX.Element {
  const [reason, setReason] = useState<RejectReason | null>(null);
  const [note, setNote] = useState('');
  const missingNote = reason === 'OTHER' && note.trim().length < 3;
  return (
    <Sheet title="Từ chối kế hoạch" onClose={onClose}>
      <ScrollView style={{ maxHeight: 320 }}>
        {REJECT_REASONS.map((code) => (
          <Pressable
            key={code}
            accessibilityRole="radio"
            accessibilityState={{ checked: reason === code }}
            onPress={() => setReason(code)}
            className={cn('min-h-12 justify-center border-t border-line px-1', reason === code && 'bg-primary-soft')}
          >
            <Text className={reason === code ? 'font-semibold' : ''}>{PACKING_REASON_LABELS[code].vi}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <Input label={reason === 'OTHER' ? 'Ghi chú (bắt buộc)' : 'Ghi chú'} value={note} onChangeText={setNote} maxLength={300} editable={!busy} multiline />
      <Button variant="danger" loading={busy} disabled={reason === null || missingNote} onPress={() => reason && onSubmit(reason, note)}>Gửi từ chối</Button>
    </Sheet>
  );
}
