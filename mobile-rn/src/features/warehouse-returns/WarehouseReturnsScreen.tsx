import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { ChevronDown, ChevronRight, ScanLine, Undo2 } from 'lucide-react-native';
import { ScanCamera } from '@/components/ScanCamera';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Segmented } from '@/components/ui/Segmented';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/features/auth/auth-store';
import type { LocalEntry } from '@/features/picking/pick-outbox';
import { findShipment } from '@/features/shipping/shipping-model';
import { shipping } from '@/features/shipping/shipping-repository';
import { ApiError } from '@/lib/api/api-error';
import { errorMessage } from '@/lib/errors';
import { useTheme } from '@/theme/theme';
import { RETURN_TYPE_LABELS, type QuarantineLine, type ReturnRequest } from '@optipack/ops-core/returns';
import type { Shipment } from '@optipack/ops-core/shipments';
import { otherBinMessage, preferredReturnBin, type BinPick, type ReceiveWrite } from './warehouse-returns-model';
import { warehouseReturns, warehouseReturnsOwner } from './warehouse-returns-repository';
import { ReturnBinPicker, ReturnWarehousePicker, useReturnStock } from './ReturnStockPicker';
import { SealPhotos } from './SealPhotos';

type Mode = 'awaiting' | 'received' | 'quarantine';
const MODES: { value: Mode; label: string }[] = [
  { value: 'awaiting', label: 'Chờ nhận' },
  { value: 'received', label: 'Chờ kiểm' },
  { value: 'quarantine', label: 'Cách ly' },
];
const EMPTY: Record<Mode, string> = {
  awaiting: 'Không có kiện hoặc phiếu chờ nhận.',
  received: 'Không có phiếu nào chờ kiểm.',
  quarantine: 'Không có hàng nào đang cách ly.',
};

type Data = {
  returning: Shipment[];
  awaiting: ReturnRequest[];
  received: ReturnRequest[];
  quarantine: QuarantineLine[];
};

export function WarehouseReturnsScreen(): React.JSX.Element {
  const owner = useAuth(warehouseReturnsOwner);
  if (!owner) return <Alert tone="danger" className="m-4">Nhận và kiểm hàng hoàn là việc của nhân viên kho.</Alert>;
  return <WarehouseReturns key={owner} owner={owner} />;
}

function WarehouseReturns({ owner }: { owner: string }): React.JSX.Element {
  const { hex } = useTheme();
  const [mode, setMode] = useState<Mode>('awaiting');
  const [data, setData] = useState<Data | null>(null);
  const [entries, setEntries] = useState<LocalEntry<ReceiveWrite>[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [scanning, setScanning] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState<string | null>(null);
  const [resolving, setResolving] = useState<QuarantineLine | null>(null);
  const loadId = useRef(0);
  const receiving = useRef(false);

  const load = useCallback(async () => {
    const request = ++loadId.current;
    setLoading(true);
    setError('');
    try {
      // Gửi trước những lượt nhận đã xếp hàng, để danh sách tải về đã phản ánh chúng.
      await warehouseReturns.sync(owner).catch(() => undefined);
      const saved = await warehouseReturns.entries(owner);
      if (request !== loadId.current) return;
      setEntries(saved);
      const [returning, awaiting, received, quarantine] = await Promise.all([
        warehouseReturns.returning().catch(() => []),
        warehouseReturns.slips('awaiting_receipt'),
        warehouseReturns.slips('received'),
        warehouseReturns.quarantine(),
      ]);
      if (request !== loadId.current) return;
      setData({ returning, awaiting, received, quarantine });
      setSelectedReceipt((current) => awaiting.some((slip) => slip.id === current) ? current : awaiting[0]?.id ?? null);
    } catch (err) {
      if (request === loadId.current) setError(errorMessage(err));
    } finally {
      if (request === loadId.current) setLoading(false);
    }
  }, [owner]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { loadId.current++; };
  }, [load]));

  /** Nhận hàng: gửi ngay; mất mạng thì xếp hàng và tự gửi lần tải sau. */
  async function receive(write: ReceiveWrite) {
    if (receiving.current) return;
    receiving.current = true;
    setError('');
    setNotice('');
    setSyncing(true);
    try {
      await warehouseReturns.enqueue(owner, write);
      await warehouseReturns.sync(owner);
      const saved = await warehouseReturns.entries(owner);
      setEntries(saved);
      const failed = saved.find((entry) => entry.groupId === write.groupId && entry.error);
      if (failed) setError(failed.error ?? '');
      else if (saved.some((entry) => entry.groupId === write.groupId)) setNotice(`Mất mạng: đã ghi nhận ${write.label}, sẽ tự gửi khi có mạng.`);
      else {
        setNotice(`Đã nhận ${write.label}.`);
        setMode('received');
        void load();
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      receiving.current = false;
      setSyncing(false);
    }
  }

  async function lookUp(code: string) {
    const rows = data?.returning ?? [];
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
  const rows = data ? (mode === 'awaiting' ? [...data.returning, ...data.awaiting] : data[mode]) : [];
  const counts: Record<Mode, number> = {
    awaiting: (data?.awaiting.length ?? 0) + (data?.returning.length ?? 0),
    received: data?.received.length ?? 0,
    quarantine: data?.quarantine.length ?? 0,
  };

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
        <Segmented value={mode} options={MODES.map((tab) => ({ ...tab, label: `${tab.label} (${String(counts[tab.value])})` }))} onChange={setMode} />
        {mode === 'awaiting' ? (
          <Button variant="secondary" size="md" icon={<ScanLine size={20} color={hex['ui-ink']} />} loading={syncing} onPress={() => setScanning(true)}>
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
        data={rows}
        keyExtractor={(item) => ('lineIndex' in item ? `${item.returnId}:${String(item.lineIndex)}` : 'shipmentCode' in item ? `shipment:${item.id}` : `return:${item.id}`)}
        refreshing={loading && data !== null}
        onRefresh={() => void load()}
        ListHeaderComponent={header}
        ListEmptyComponent={loading ? <ActivityIndicator className="py-14" color={hex['ui-ink-muted']} /> : (
          <View className="items-center gap-3 px-8 py-14">
            <Undo2 size={40} color={hex['ui-ink-tertiary']} strokeWidth={1.75} />
            <Text className="text-center text-base text-ink-muted">{error ? 'Kéo xuống để tải lại.' : EMPTY[mode]}</Text>
          </View>
        )}
        renderItem={({ item }) => {
          if ('lineIndex' in item) return <QuarantineRow line={item} onResolve={() => setResolving(item)} />;
          if ('shipmentCode' in item) {
            return (
              <ShipmentRow
                shipment={item}
                queued={queued.has(item.id)}
                busy={syncing}
                onReceive={() => void receive({ groupId: item.id, kind: 'shipment', version: item.version, label: item.trackingCode ?? item.shipmentCode })}
              />
            );
          }
          return (
            <SlipRow
              slip={item}
              queued={queued.has(item.id)}
              busy={syncing}
              expanded={selectedReceipt === item.id}
              onSelect={() => setSelectedReceipt((current) => current === item.id ? null : item.id)}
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

function ShipmentRow({ shipment, queued, busy, onReceive }: { shipment: Shipment; queued: boolean; busy: boolean; onReceive: () => void }): React.JSX.Element {
  return (
    <Card className="gap-3 p-4">
      <View className="gap-1">
        <Text className="font-mono text-base">{shipment.trackingCode ?? shipment.shipmentCode}</Text>
        <Text>Kiện giao thất bại hoàn về kho</Text>
        <Text className="text-ink-muted">{[shipment.orderGroupCode, shipment.carrierName, shipment.lastFailureReason].filter(Boolean).join(' · ')}</Text>
      </View>
      {queued ? <Badge tone="warning">Chờ gửi</Badge> : <Button size="md" disabled={busy} onPress={onReceive}>Nhận hàng hoàn</Button>}
    </Card>
  );
}

function SlipRow({ slip, queued, busy, expanded, onSelect, onReceive }: {
  slip: ReturnRequest; queued: boolean; busy: boolean; expanded: boolean; onSelect: () => void; onReceive?: () => void;
}): React.JSX.Element {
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
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }} accessibilityLabel={`Xem phiếu ${slip.rmaCode}`} onPress={onSelect} className="min-h-12 flex-row items-center gap-3">
        <View className="min-w-0 flex-1">{body}</View>
        {expanded ? <ChevronDown size={20} color={hex['ui-ink-subtle']} /> : <ChevronRight size={20} color={hex['ui-ink-subtle']} />}
      </Pressable>
      {expanded ? (
        <>
          <SealPhotos groupId={slip.orderGroupId} />
          {slip.items.map((item, index) => (
            <View key={`${item.sellerSku}:${String(index)}`} className="gap-0.5 border-t border-line pt-2">
              <View className="flex-row justify-between gap-2">
                <Text className="min-w-0 flex-1 font-mono">{item.sellerSku}</Text>
                <Text className="font-medium">×{item.quantity}</Text>
              </View>
              {item.reasonLabel ? <Text className="text-ink-muted">{item.reasonLabel}</Text> : null}
            </View>
          ))}
          {queued ? null : <Button size="md" disabled={busy} onPress={onReceive}>Đã nhận hàng về kho</Button>}
        </>
      ) : null}
      {queued ? <Badge tone="warning">Chờ gửi</Badge> : null}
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
  const selection = useReturnStock();
  const [override, setOverride] = useState<BinPick | null>(null);
  const bin = override?.warehouseId === selection.stock?.warehouse.id ? override : preferredReturnBin(line.sellerSku, selection.stock);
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

  return (
    <Sheet title={`Xử lý ${line.sellerSku} ×${String(line.quantity)}`} onClose={onClose}>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {confirm ? (
        <>
          <Alert tone="warning">{confirm}</Alert>
          <Button loading={busy === 'restock'} onPress={() => void submit('restock', true)}>Vẫn nhập vào ô {bin?.code}</Button>
          <Button variant="secondary" onPress={() => setConfirm(null)}>Chọn ô khác</Button>
        </>
      ) : (
        <>
          <ReturnWarehousePicker selection={selection} disabled={busy !== null} />
          <ReturnBinPicker stock={selection.stock} sku={line.sellerSku} value={bin} onChange={setOverride} disabled={busy !== null} />
          <Button loading={busy === 'restock'} disabled={!bin || busy !== null} onPress={() => void submit('restock', false)}>Nhập lại ô</Button>
          <Button variant="danger" loading={busy === 'discard'} disabled={busy !== null} onPress={() => void submit('discard', false)}>Loại bỏ</Button>
        </>
      )}
    </Sheet>
  );
}
