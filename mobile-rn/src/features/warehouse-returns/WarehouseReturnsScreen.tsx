import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { ChevronRight, ExternalLink, ScanLine, Undo2 } from 'lucide-react-native';
import { ScanCamera } from '@/components/ScanCamera';
import { Alert } from '@/components/ui/Alert';
import { Badge, LocationBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Segmented } from '@/components/ui/Segmented';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/features/auth/auth-store';
import type { LocalEntry } from '@/features/picking/pick-outbox';
import { findShipment } from '@/features/shipping/shipping-model';
import { shipping } from '@/features/shipping/shipping-repository';
import { openWeb } from '@/features/web/web-store';
import { ApiError } from '@/lib/api/api-error';
import { errorMessage } from '@/lib/errors';
import { useTheme } from '@/theme/theme';
import { RETURN_TYPE_LABELS, type QuarantineLine, type ReturnRequest } from '@optipack/ops-core/returns';
import type { Shipment } from '@optipack/ops-core/shipments';
import { otherBinMessage, type BinPick, type ReceiveWrite } from './warehouse-returns-model';
import { warehouseReturns, warehouseReturnsOwner } from './warehouse-returns-repository';

type Mode = 'returning' | 'awaiting' | 'received' | 'quarantine';
const MODES: { value: Mode; label: string }[] = [
  { value: 'returning', label: 'Đang về' },
  { value: 'awaiting', label: 'Chờ nhận' },
  { value: 'received', label: 'Chờ kiểm' },
  { value: 'quarantine', label: 'Cách ly' },
];
const EMPTY: Record<Mode, string> = {
  returning: 'Không có kiện nào đang hoàn về kho.',
  awaiting: 'Không có phiếu trả nào chờ nhận hàng.',
  received: 'Không có phiếu nào chờ kiểm.',
  quarantine: 'Không có hàng nào đang cách ly.',
};

type Data =
  | { mode: 'returning'; rows: Shipment[] }
  | { mode: 'awaiting' | 'received'; rows: ReturnRequest[] }
  | { mode: 'quarantine'; rows: QuarantineLine[] };

export function WarehouseReturnsScreen(): React.JSX.Element {
  const owner = useAuth(warehouseReturnsOwner);
  if (!owner) return <Alert tone="danger" className="m-4">Nhận và kiểm hàng hoàn là việc của nhân viên kho.</Alert>;
  return <WarehouseReturns key={owner} owner={owner} />;
}

function WarehouseReturns({ owner }: { owner: string }): React.JSX.Element {
  const { hex } = useTheme();
  const [mode, setMode] = useState<Mode>('returning');
  const [data, setData] = useState<Data | null>(null);
  const [entries, setEntries] = useState<LocalEntry<ReceiveWrite>[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [scanning, setScanning] = useState(false);
  const [resolving, setResolving] = useState<QuarantineLine | null>(null);
  const loadId = useRef(0);

  const load = useCallback(async () => {
    const request = ++loadId.current;
    setLoading(true);
    setError('');
    try {
      // Gửi trước những lượt nhận đã xếp hàng, để danh sách tải về đã phản ánh chúng.
      await warehouseReturns.sync(owner).catch(() => undefined);
      const [saved, next] = await Promise.all([
        warehouseReturns.entries(owner),
        mode === 'returning' ? warehouseReturns.returning().then((rows): Data => ({ mode, rows }))
          : mode === 'quarantine' ? warehouseReturns.quarantine().then((rows): Data => ({ mode, rows }))
            : warehouseReturns.slips(mode === 'awaiting' ? 'awaiting_receipt' : 'received').then((rows): Data => ({ mode, rows })),
      ]);
      if (request !== loadId.current) return;
      setEntries(saved);
      setData(next);
    } catch (err) {
      if (request === loadId.current) setError(errorMessage(err));
    } finally {
      if (request === loadId.current) setLoading(false);
    }
  }, [owner, mode]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { loadId.current++; };
  }, [load]));

  /** Nhận hàng: gửi ngay; mất mạng thì xếp hàng và tự gửi lần tải sau. */
  async function receive(write: ReceiveWrite) {
    setError('');
    setNotice('');
    await warehouseReturns.enqueue(owner, write);
    setSyncing(true);
    try {
      const result = await warehouseReturns.sync(owner);
      const saved = await warehouseReturns.entries(owner);
      setEntries(saved);
      const failed = saved.find((entry) => entry.groupId === write.groupId && entry.error);
      if (failed) setError(failed.error ?? '');
      else if (result.waiting) setNotice(`Mất mạng: đã ghi nhận ${write.label}, sẽ tự gửi khi có mạng.`);
      else {
        setNotice(`Đã nhận ${write.label}.`);
        void load();
      }
    } finally {
      setSyncing(false);
    }
  }

  async function lookUp(code: string) {
    const rows = data?.mode === 'returning' ? data.rows : [];
    let hit = findShipment(rows, code);
    if (!hit) {
      try {
        hit = await shipping.byParcelCode(code);
      } catch (err) {
        setError(err instanceof ApiError && err.status === 404 ? `Không thấy vận đơn nào có mã ${code}.` : errorMessage(err));
        return;
      }
    }
    if (hit.status !== 'returning_to_warehouse') {
      setError(`${hit.trackingCode ?? hit.shipmentCode} không ở trạng thái đang hoàn về.`);
      return;
    }
    await receive({ groupId: hit.id, kind: 'shipment', version: hit.version, label: hit.trackingCode ?? hit.shipmentCode });
  }

  const queued = new Set(entries.filter((entry) => !entry.error).map((entry) => entry.groupId));
  const failed = entries.filter((entry) => entry.error);

  const header = (
    <View className="gap-3">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {queued.size > 0 ? (
        <View className="flex-row items-center gap-3">
          <Text className="min-w-0 flex-1 text-base font-medium">{queued.size} lượt nhận chờ gửi</Text>
          <Button size="md" variant="secondary" loading={syncing} onPress={() => void load()}>Gửi ngay</Button>
        </View>
      ) : null}
      {failed.map((entry) => (
        <Alert key={`${entry.kind}:${entry.groupId}:${String(entry.version)}`} tone="danger" title={`Không nhận được ${entry.label}`}>
          <View className="gap-2">
            <Text>{entry.error}</Text>
            <Button size="md" variant="secondary" onPress={() => void warehouseReturns.dismiss(owner, entry).then(load)}>Đã xem, bỏ qua</Button>
          </View>
        </Alert>
      ))}
    </View>
  );

  return (
    <View className="flex-1">
      <View className="gap-3 px-4 pb-1 pt-4">
        <Segmented value={mode} options={MODES} onChange={(value) => { setMode(value); setData(null); }} />
        {mode === 'returning' ? (
          <Button icon={<ScanLine size={20} color={hex['ui-on-primary']} />} loading={syncing} onPress={() => setScanning(true)}>
            Quét nhãn kiện hoàn để nhận
          </Button>
        ) : null}
      </View>
      {scanning ? (
        <ScanCamera
          title="Nhận hàng hoàn"
          hint="Đưa mã trên nhãn kiện hoàn vào khung."
          onClose={() => setScanning(false)}
          onScan={(code) => { setScanning(false); void lookUp(code); }}
        />
      ) : null}
      <FlatList<Shipment | ReturnRequest | QuarantineLine>
        contentContainerClassName="gap-3 px-4 pb-6 pt-3"
        data={data?.rows ?? []}
        keyExtractor={(item) => ('lineIndex' in item ? `${item.returnId}:${String(item.lineIndex)}` : item.id)}
        refreshing={loading && data !== null}
        onRefresh={() => void load()}
        ListHeaderComponent={header}
        ListEmptyComponent={loading ? <ActivityIndicator className="py-14" color={hex['ui-ink-muted']} /> : (
          <View className="items-center gap-3 px-8 py-14">
            <Undo2 size={40} color={hex['ui-ink-tertiary']} strokeWidth={1.75} />
            <Text className="text-center text-base text-ink-muted">{error ? 'Kéo xuống để tải lại.' : EMPTY[mode]}</Text>
          </View>
        )}
        ListFooterComponent={(
          <Button variant="ghost" size="md" icon={<ExternalLink size={18} color={hex['ui-ink-muted']} />} onPress={() => openWeb('/app/warehouse?tab=returns')}>
            Ghi bao bì trả về: mở bản đầy đủ
          </Button>
        )}
        renderItem={({ item }) => {
          if ('lineIndex' in item) return <QuarantineRow line={item} onResolve={() => setResolving(item)} />;
          if ('shipmentCode' in item) {
            return (
              <ShipmentRow
                shipment={item}
                queued={queued.has(item.id)}
                onReceive={() => void receive({ groupId: item.id, kind: 'shipment', version: item.version, label: item.trackingCode ?? item.shipmentCode })}
              />
            );
          }
          return (
            <SlipRow
              slip={item}
              queued={queued.has(item.id)}
              onReceive={item.status === 'awaiting_receipt'
                ? () => void receive({ groupId: item.id, kind: 'return', version: item.version, label: item.rmaCode })
                : undefined}
            />
          );
        }}
      />
      {resolving ? (
        <ResolveSheet
          line={resolving}
          onClose={() => setResolving(null)}
          onDone={(text) => { setResolving(null); setNotice(text); void load(); }}
        />
      ) : null}
    </View>
  );
}

function ShipmentRow({ shipment, queued, onReceive }: { shipment: Shipment; queued: boolean; onReceive: () => void }): React.JSX.Element {
  return (
    <Card className="gap-3 p-4">
      <View className="gap-1">
        <Text className="font-mono text-base">{shipment.trackingCode ?? shipment.shipmentCode}</Text>
        <Text className="text-ink-muted">{[shipment.orderGroupCode, shipment.carrierName, shipment.lastFailureReason].filter(Boolean).join(' · ')}</Text>
      </View>
      {queued ? <Badge tone="warning">Chờ gửi</Badge> : <Button size="md" onPress={onReceive}>Nhận hàng hoàn</Button>}
    </Card>
  );
}

function SlipRow({ slip, queued, onReceive }: { slip: ReturnRequest; queued: boolean; onReceive?: () => void }): React.JSX.Element {
  const { hex } = useTheme();
  const units = slip.items.reduce((total, item) => total + item.quantity, 0);
  const body = (
    <View className="gap-1">
      <Text className="font-mono text-base">{slip.rmaCode}</Text>
      <Text className="text-ink-muted">{[RETURN_TYPE_LABELS[slip.type]?.vi, slip.orderGroupCode, `${units} món`].filter(Boolean).join(' · ')}</Text>
    </View>
  );
  if (!onReceive) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={`Kiểm ${slip.rmaCode}`} onPress={() => router.push({ pathname: '/return-inspect/[id]', params: { id: slip.id } })} className="active:opacity-70">
        <Card className="flex-row items-center gap-3 p-4">
          <View className="min-w-0 flex-1">{body}</View>
          <Text className="font-medium text-primary">Kiểm hàng</Text>
          <ChevronRight size={20} color={hex['ui-ink-subtle']} />
        </Card>
      </Pressable>
    );
  }
  return (
    <Card className="gap-3 p-4">
      {body}
      {queued ? <Badge tone="warning">Chờ gửi</Badge> : <Button size="md" onPress={onReceive}>Đã nhận hàng về kho</Button>}
    </Card>
  );
}

function QuarantineRow({ line, onResolve }: { line: QuarantineLine; onResolve: () => void }): React.JSX.Element {
  return (
    <Card className="gap-3 p-4">
      <View className="gap-1">
        <View className="flex-row justify-between gap-3">
          <Text className="min-w-0 flex-1 font-mono text-base">{line.sellerSku}</Text>
          <Text className="font-medium tabular-nums">×{line.quantity}</Text>
        </View>
        <Text className="text-ink-muted">{[line.rmaCode, line.note].filter(Boolean).join(' · ')}</Text>
      </View>
      <Button size="md" variant="secondary" onPress={onResolve}>Xử lý</Button>
    </Card>
  );
}

/** Cách ly → nhập lại ô (quét mã ô) hoặc loại bỏ. SKU đã ở ô khác thì hỏi lại trước khi gửi xác nhận. */
function ResolveSheet({ line, onClose, onDone }: { line: QuarantineLine; onClose: () => void; onDone: (text: string) => void }) {
  const [bin, setBin] = useState<BinPick | null>(null);
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState<'restock' | 'discard' | null>(null);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);

  async function submit(action: 'restock' | 'discard', confirmOtherBin: boolean) {
    setBusy(action);
    setError('');
    try {
      await warehouseReturns.resolveQuarantine(line, action, bin, confirmOtherBin);
      onDone(action === 'restock' ? `Đã nhập ${line.sellerSku} vào ô ${bin?.code ?? ''}.` : `Đã loại bỏ ${line.sellerSku}.`);
    } catch (err) {
      const ask = otherBinMessage(err);
      if (ask) setConfirm(ask);
      else setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function pickBin(code: string) {
    setError('');
    try {
      setBin(await warehouseReturns.binByCode(code));
    } catch (err) {
      setError(err instanceof ApiError && err.status === 404 ? `Không thấy ô ${code} trong kho.` : errorMessage(err));
    }
  }

  return (
    <Sheet title={`Xử lý ${line.sellerSku} ×${String(line.quantity)}`} onClose={onClose}>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {confirm ? (
        <>
          <Alert tone="warning">{confirm}</Alert>
          <Button loading={busy === 'restock'} onPress={() => void submit('restock', true)}>Vẫn nhập vào ô {bin?.code}</Button>
          <Button variant="secondary" onPress={() => { setConfirm(null); setBin(null); }}>Chọn ô khác</Button>
        </>
      ) : (
        <>
          <View className="flex-row items-center gap-3">
            {bin ? <LocationBadge bin={bin.code} large /> : <Text className="min-w-0 flex-1 text-ink-muted">Chưa chọn ô nhập lại.</Text>}
            <Button size="md" variant="secondary" onPress={() => setScanning(true)}>{bin ? 'Quét ô khác' : 'Quét mã ô'}</Button>
          </View>
          <Button loading={busy === 'restock'} disabled={!bin || busy !== null} onPress={() => void submit('restock', false)}>Nhập lại ô</Button>
          <Button variant="danger" loading={busy === 'discard'} disabled={busy !== null} onPress={() => void submit('discard', false)}>Loại bỏ</Button>
        </>
      )}
      {scanning ? (
        <ScanCamera title="Quét mã ô" hint="Đưa mã trên nhãn ô kệ vào khung." onClose={() => setScanning(false)} onScan={(code) => { setScanning(false); void pickBin(code); }} />
      ) : null}
    </Sheet>
  );
}
